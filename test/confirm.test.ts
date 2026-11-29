// Confirmação de cada achado heurístico no código em volta: um caso que confirma e um que descarta por regra.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { blockEnd, confirmDrafts, enclosingLoop } from '../src/confirm.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { findingLevel, type FindingDraft } from '../src/findings.ts';
import { TestRepo } from './helpers.ts';

let repo: TestRepo;
afterEach(() => repo?.destroy());

const draft = (category: string, rule: string, file: string, line: number, over: Partial<FindingDraft> = {}): FindingDraft => ({
  category, rule, title: rule, message: 'm', severity: 'medium', confidence: 'low', file, line, evidence: 'x', source: 'safemerge', ...over,
});
function run(files: Record<string, string>, drafts: FindingDraft[]) {
  repo = new TestRepo();
  repo.commit('base', files);
  return confirmDrafts(drafts, { cwd: repo.dir, headRef: 'HEAD', cfg: DEFAULT_CONFIG });
}

describe('estrutura do bloco (sem parser)', () => {
  it('fim do bloco por chaves (JS) e por indentação (Python)', () => {
    assert.equal(blockEnd(['for (const x of xs) {', '  a();', '}', 'b();'], 1, false), 3);
    assert.equal(blockEnd(['for x in xs:', '    a()', '    b()', 'c()'], 1, true), 3);
    assert.deepEqual(enclosingLoop(['for x in xs:', '    a()', 'q()'], 3, true), { inside: null, nearestEndedAt: { loop: 1, end: 2 } });
  });
});

describe('N+1: consulta dentro do laço', () => {
  it('confirma quando a consulta está no corpo do laço (e sobe a confiança)', () => {
    const r = run({ 'svc.js': 'async function f(ids) {\n  for (const id of ids) {\n    await prisma.user.findUnique({ where: { id } });\n  }\n}\n' }, [draft('risk', 'query-in-loop', 'svc.js', 3)]);
    assert.equal(r.kept[0]!.verificacao!.status, 'confirmado');
    assert.equal(r.kept[0]!.confidence, 'medium');
  });
  it('descarta quando o laço termina antes da consulta', () => {
    const r = run({ 'svc.js': 'async function f(ids) {\n  for (const id of ids) {\n    log(id);\n  }\n  await prisma.user.findMany({ where: { id: { in: ids } } });\n}\n' }, [draft('risk', 'query-in-loop', 'svc.js', 5)]);
    assert.equal(r.discarded.length, 1);
    assert.match(r.discarded[0]!.verificacao!.motivo, /termina na linha 4, antes da consulta/);
  });
});

describe('HTTP sem timeout', () => {
  it('confirma sem timeout na chamada nem padrão no arquivo', () => {
    const r = run({ 'api.py': 'import requests\n\ndef f(u):\n    return requests.get(u)\n' }, [draft('risk', 'http-without-timeout', 'api.py', 4)]);
    assert.equal(r.kept[0]!.verificacao!.status, 'confirmado');
  });
  it('descarta com timeout padrão configurado no arquivo', () => {
    const r = run({ 'api.ts': "const http = axios.create({ baseURL: '/api', timeout: 5000 })\nexport const f = () => axios.get('/x')\n" }, [draft('risk', 'http-without-timeout', 'api.ts', 2)]);
    assert.match(r.discarded[0]!.verificacao!.motivo, /timeout padrão configurado no arquivo \(linha 1\)/);
  });
});

describe('exceção descartada', () => {
  it('confirma bloco vazio', () => {
    const r = run({ 'a.py': 'try:\n    f()\nexcept Exception:\n    pass\n' }, [draft('risk', 'swallowed-exception', 'a.py', 3)]);
    assert.equal(r.kept[0]!.verificacao!.status, 'confirmado');
  });
  it('descarta quando o bloco trata o erro', () => {
    const r = run({ 'a.js': 'try {\n  f()\n} catch (e) {\n  logger.error(e)\n}\n' }, [draft('risk', 'swallowed-exception', 'a.js', 3)]);
    assert.match(r.discarded[0]!.verificacao!.motivo, /trata o erro: logger\.error/);
  });
});

describe('rota sem autenticação', () => {
  it('confirma quando nada registra autenticação no caminho', () => {
    const r = run({ 'routes/pix.js': "const router = require('express').Router()\nrouter.post('/pix', criar)\nmodule.exports = router\n", 'app.js': "app.use('/api', require('./routes/pix'))\n" }, [draft('auth', 'route-without-auth', 'routes/pix.js', 2)]);
    assert.equal(r.kept[0]!.verificacao!.status, 'confirmado');
    assert.equal(r.kept[0]!.confidence, 'medium');
  });
  it('descarta quando o roteador é montado com autenticação em outro arquivo', () => {
    const r = run({ 'routes/pix.js': "const router = require('express').Router()\nrouter.post('/pix', criar)\nmodule.exports = router\n", 'app.js': "const pix = require('./routes/pix')\napp.use('/api', requireAuth, pix)\n" }, [draft('auth', 'route-without-auth', 'routes/pix.js', 2)]);
    assert.match(r.discarded[0]!.verificacao!.motivo, /montado com autenticação em app\.js:2/);
  });
  it('descarta com autenticação global antes de montar as rotas', () => {
    const r = run({ 'routes/pix.js': "router.post('/pix', criar)\n", 'server.js': "app.use(passport.authenticate('jwt'))\napp.use('/api', require('./routes/pix'))\n" }, [draft('auth', 'route-without-auth', 'routes/pix.js', 1)]);
    assert.match(r.discarded[0]!.verificacao!.motivo, /montado com autenticação|autenticação global/);
  });
});

describe('código sem teste com o nome', () => {
  it('descarta quando um teste importa o módulo (o caso test_stickers_and_replies.py)', () => {
    const r = run({ 'apps/leads/views.py': 'x = 1\n', 'apps/leads/tests/test_stickers_and_replies.py': 'from apps.leads.views import LeadViewSet\n' }, [draft('coverage-gap', 'no-named-test', 'apps/leads/views.py', 1, { severity: 'low' })]);
    assert.match(r.discarded[0]!.verificacao!.motivo, /teste que importa o módulo: apps\/leads\/tests\/test_stickers_and_replies\.py/);
  });
  it('confirma quando nenhum teste importa (e continua observação)', () => {
    const r = run({ 'src/pix.ts': 'export const a = 1\n', 'test/outro.test.ts': "import { b } from '../src/outro'\n" }, [draft('coverage-gap', 'no-named-test', 'src/pix.ts', 1, { severity: 'low' })]);
    assert.equal(r.kept[0]!.verificacao!.status, 'confirmado');
    assert.equal(findingLevel(r.kept[0]!, DEFAULT_CONFIG.security), 'info');
  });
});

describe('segurança: JWT, senha fixa e HTML', () => {
  it('JWT: desligado explicitamente confirma; decode sem algoritmos fica observação', () => {
    const r = run({ 'a.py': 'x\n' }, [
      draft('sast', 'jwt-no-verify', 'a.py', 1, { evidence: 'jwt.decode(t, options={"verify_signature": False})', severity: 'high' }),
      draft('sast', 'jwt-no-verify', 'a.py', 1, { evidence: 'jwt.decode(t, chave)', severity: 'high' }),
    ]);
    assert.equal(r.kept[0]!.verificacao!.status, 'confirmado');
    assert.equal(r.kept[1]!.verificacao!.status, 'não confirmado');
    assert.equal(findingLevel(r.kept[1]!, DEFAULT_CONFIG.security), 'info', 'não confirmado vira observação');
  });
  it('senha fixa em pasta de exemplo é descartada; em produção é confirmada', () => {
    const r = run({ 'examples/db.py': 'PASSWORD = "x"\n', 'app/db.py': 'PASSWORD = "x"\n' }, [draft('sast', 'hardcoded-password', 'examples/db.py', 1), draft('sast', 'hardcoded-password', 'app/db.py', 1)]);
    assert.equal(r.discarded.length, 1);
    assert.equal(r.kept[0]!.verificacao!.status, 'confirmado');
  });
  it('HTML sanitizado perto dali é descartado', () => {
    const r = run({ 'v.tsx': 'const limpo = DOMPurify.sanitize(html)\nreturn <div dangerouslySetInnerHTML={{ __html: limpo }} />\n' }, [draft('sast', 'xss-raw-html', 'v.tsx', 2)]);
    assert.match(r.discarded[0]!.verificacao!.motivo, /sanitizado/);
  });
});

describe('o que não passa pela confirmação', () => {
  it('ferramenta externa e categorias não heurísticas passam sem mudança', () => {
    const r = run({ 'a.py': 'x\n' }, [draft('sast', 'x', 'a.py', 1, { source: 'semgrep' }), draft('secret', 'aws', 'a.py', 1)]);
    assert.deepEqual(r.kept.map((k) => k.verificacao), [undefined, undefined]);
  });
});
