// Correções vindas do uso real (comparação com o PR Master e teste com falhas plantadas):
// vulnerabilidades que passavam, segurança do projeto, migrações Django/Alembic que partem da mesma,
// branch duplicada (mesmo commit), PR já mergeado e Docker sem a imagem.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { analyze } from '../src/analyze.ts';
import { migrationParents, migrationsCheck } from '../src/checks/migrations.ts';
import { postureCheck } from '../src/checks/posture.ts';
import type { CheckContext } from '../src/checks/types.ts';
import { vulnFindings } from '../src/checks/vulns.ts';
import { DEFAULT_CONFIG, mergeConfig } from '../src/config.ts';
import { finalizeFindings, urgencyOf } from '../src/findings.ts';
import { resolveIsolation } from '../src/semantic.ts';
import type { ToolRunner } from '../src/tools.ts';
import { TestRepo } from './helpers.ts';

let repo: TestRepo;
afterEach(() => repo?.destroy());

function ctx(over: Partial<CheckContext> = {}): CheckContext {
  return {
    cwd: repo.dir,
    headRef: 'HEAD',
    headSha: repo.git('rev-parse', 'HEAD'),
    target: { name: 'main', ref: 'refs/heads/main' },
    mergeBase: repo.git('merge-base', 'HEAD', 'main'),
    others: [],
    cfg: DEFAULT_CONFIG,
    tools: () => ({ missing: true, code: null, stdout: '', stderr: '', timedOut: false }),
    ...over,
  } as CheckContext;
}

describe('segurança: as falhas plantadas que passavam', () => {
  const add = (file: string, text: string) => ({ file, line: 1, text });
  const rules = (lines: Array<{ file: string; line: number; text: string }>) => vulnFindings(lines).map((f) => f.rule);

  it('pega senha fixa, shell=True, os.system, pickle, yaml.load, eval, MD5 em senha', () => {
    const found = rules([
      add('app/db.py', 'PASSWORD = "Sup3rS3nha!"'),
      add('app/run.py', 'subprocess.run(f"convert {nome}", shell=True)'),
      add('app/run2.py', 'os.system("rm -rf " + pasta)'),
      add('app/cache.py', 'dados = pickle.loads(request.body)'),
      add('app/conf.py', 'cfg = yaml.load(texto)'),
      add('app/calc.py', 'resultado = eval(expressao)'),
      add('app/auth.py', 'hash = hashlib.md5(password.encode()).hexdigest()'),
    ]);
    assert.deepEqual(found, ['hardcoded-password', 'command-injection-shell', 'command-injection-os', 'insecure-deserialization', 'yaml-unsafe-load', 'code-eval', 'weak-password-hash']);
  });

  it('e também JWT sem verificar, DEBUG/SECRET_KEY/ALLOWED_HOSTS, CORS aberto, Math.random em token, innerHTML', () => {
    const found = rules([
      add('api/auth.py', 'payload = jwt.decode(token, options={"verify_signature": False})'),
      add('proj/settings.py', 'DEBUG = True'),
      add('proj/settings/base.py', 'SECRET_KEY = "django-insecure-abc123xyz"'),
      add('proj/settings/prod.py', "ALLOWED_HOSTS = ['*']"),
      add('src/server.ts', "app.use(cors({ origin: '*' }))"),
      add('src/otp.ts', 'const codigo = Math.floor(Math.random() * 999999) // token de verificação'),
      add('src/view.tsx', '<div dangerouslySetInnerHTML={{ __html: comentario }} />'),
    ]);
    assert.deepEqual(found, ['jwt-no-verify', 'django-debug-true', 'django-secret-key-literal', 'allowed-hosts-star', 'cors-any-origin', 'insecure-random-token', 'xss-raw-html']);
  });

  it('formas seguras e lugares certos não acusam', () => {
    const found = rules([
      add('app/run.py', 'subprocess.run(["convert", nome], check=True)'),
      add('app/conf.py', 'cfg = yaml.safe_load(texto)'),
      add('app/conf2.py', 'cfg = yaml.load(texto, Loader=yaml.SafeLoader)'),
      add('app/calc.py', 'valor = ast.literal_eval(texto)'),
      add('app/db.py', 'PASSWORD = os.environ["DB_PASSWORD"]'),
      add('proj/settings/dev.py', 'DEBUG = True'),
      add('tests/test_auth.py', 'PASSWORD = "senha-de-teste-123"'),
      add('src/re.ts', 'const m = /x/.exec(texto)'),
      add('src/auth.ts', "jwt.verify(token, chave, { algorithms: ['HS256'] })"),
    ]);
    assert.deepEqual(found, []);
  });

  it('cada achado traz como corrigir sem perder a função; urgência pela gravidade', () => {
    const [f] = vulnFindings([add('app/run.py', 'subprocess.run(cmd, shell=True)')]);
    assert.match(f!.fix ?? '', /lista de argumentos sem shell/);
    assert.equal(urgencyOf(f!.severity), 'alta');
  });
});

describe('segurança do projeto (fora do veredito)', () => {
  it('Django/DRF: DEBUG, SECRET_KEY, HTTPS, permissão padrão, throttling, .env, webhook de pagamento sem assinatura', () => {
    repo = new TestRepo();
    repo.commit('base', {
      'manage.py': 'import django\n',
      'proj/settings.py': "SECRET_KEY = 'django-insecure-abcdef123'\nDEBUG = True\nINSTALLED_APPS = ['rest_framework']\nREST_FRAMEWORK = {}\n",
      '.env.example': 'DB_URL=\n',
      '.gitignore': 'node_modules\n',
      'pagamentos/views.py': 'import mercadopago\n\ndef webhook(request):\n    processar(request.body)\n',
    });
    repo.branch('feat');
    repo.commit('feat', { 'a.py': 'x = 1\n' });
    const out = postureCheck.run(ctx());
    const got = Object.fromEntries(out.findings.map((f) => [f.rule, f.urgency]));
    assert.deepEqual(got, {
      'django-debug': 'alta',
      'django-secret-key': 'crítica',
      'django-https-settings': 'média',
      'drf-default-permission': 'alta',
      'drf-throttling': 'média',
      'env-not-ignored': 'alta',
      'webhook-signature': 'alta',
    });
    assert.ok(out.findings.every((f) => f.severity === 'info' && f.fix), 'severidade info (fora do veredito) e sempre com como corrigir');
    const finals = finalizeFindings(out.findings, DEFAULT_CONFIG.security);
    assert.ok(finals.every((f) => f.level === 'info'));
  });
});

describe('migrações que partem da mesma (o caso 0015 × 0016)', () => {
  it('lê o pai da migração no Django e no Alembic', () => {
    assert.deepEqual(migrationParents('apps/leads/migrations/0016_x.py', "class M:\n    dependencies = [\n        ('leads', '0014_tags'),\n        ('auth', '0012_x'),\n    ]").map((p) => p.key), ['django:leads:0014_tags']);
    assert.deepEqual(migrationParents('alembic/versions/b2_x.py', "revision = 'b2'\ndown_revision = 'a1'").map((p) => p.key), ['alembic:a1']);
  });

  it('Django: sua 0016 e a 0015 de outra branch dependem da 0014 → avisa e diz o makemigrations --merge', () => {
    repo = new TestRepo();
    repo.commit('base', { 'apps/leads/migrations/0014_tags.py': "dependencies = [('leads', '0013_x')]\n" });
    repo.branch('pr20');
    repo.commit('notas', { 'apps/leads/migrations/0015_leadnoteattachment.py': "dependencies = [('leads', '0014_tags')]\n" });
    repo.branch('feat', 'main');
    repo.commit('stickers', { 'apps/leads/migrations/0016_message_sticker.py': "dependencies = [('leads', '0014_tags')]\n" });
    const out = migrationsCheck.run(ctx({ others: [{ name: 'pr20', ref: 'refs/heads/pr20' }] }));
    const f = out.findings.find((x) => x.rule === 'parallel-leaf');
    assert.ok(f, JSON.stringify(out.findings));
    assert.match(f.message, /makemigrations leads --merge/);
    assert.match(f.evidence ?? '', /0015_leadnoteattachment.*pr20.*leads\.0014_tags/);
  });
});

describe('branch duplicada e PR já mergeado', () => {
  it('pr19 e feature/x (mesmo commit) contam uma vez; PR já mergeado sai do cruzamento', () => {
    repo = new TestRepo();
    repo.commit('base', { 'leads.py': 'a\nb\nc\nd\ne\n' });
    repo.branch('feature/bulk');
    repo.commit('bulk', { 'leads.py': 'A\nb\nc\nd\ne\n' });
    repo.git('branch', 'pr19', 'feature/bulk'); // mesmo commit, outro nome
    repo.branch('feat/tax', 'main');
    repo.commit('tax', { 'leads.py': 'T\nb\nc\nd\ne\n' });
    const taxSha = repo.git('rev-parse', 'HEAD');
    repo.branch('feat/minha', 'main');
    repo.commit('minha', { 'leads.py': 'M\nb\nc\nd\ne\n' });
    repo.withRemote();
    const r = analyze({
      cwd: repo.dir,
      cfg: mergeConfig(DEFAULT_CONFIG, { security: { enabled: false } }),
      fetch: false,
      listPrs: () => ({ prs: [{ number: 19, title: 'bulk', author: 'ju', draft: false, headRefName: 'feature/bulk', url: '' }] }),
      listMergedPrs: () => [{ number: 7, headRefName: 'feat/tax', headRefOid: taxSha }],
    });
    const names = r.overlaps.map((o) => o.branch);
    assert.ok(!names.some((n) => n.includes('feat/tax')), `PR mergeado deveria sair: ${names.join(', ')}`);
    const bulk = r.overlaps.filter((o) => /bulk|pr19/.test(o.branch));
    assert.equal(bulk.length, 1, `mesmo commit deveria contar uma vez: ${names.join(', ')}`);
    assert.ok(bulk[0]!.aliases && bulk[0]!.aliases.length >= 1);
    assert.match(r.coverage.find((c) => c.check === 'overlap')!.reason ?? '', /PR já mergeado ignorada.*feat\/tax \(PR #7\)/);
  });
});

describe('Docker sem a imagem ou com imagem que não serve ao projeto', () => {
  const docker = (hasImage: boolean): ToolRunner => (cmd, args) => ({ missing: false, code: args[0] === 'image' && !hasImage ? 1 : 0, stdout: args[0] === 'info' ? 'linux' : '', stderr: '', timedOut: false });
  it('imagem não baixada: roda local e diz o docker pull (não puxa da rede sozinho)', () => {
    const iso = resolveIsolation(DEFAULT_CONFIG, docker(false), 'linux');
    assert.ok(!('error' in iso) && iso.mode === 'local');
    assert.match(!('error' in iso) ? iso.reason ?? '' : '', /não está baixada.*docker pull node:20-bookworm-slim/);
  });
  it('projeto sem package.json com a imagem padrão de Node: roda local e explica', () => {
    repo = new TestRepo();
    repo.commit('base', { 'manage.py': 'x\n' });
    const iso = resolveIsolation(DEFAULT_CONFIG, docker(true), 'linux', repo.dir);
    assert.ok(!('error' in iso) && iso.mode === 'local');
    assert.match(!('error' in iso) ? iso.reason ?? '' : '', /é de Node e o projeto não tem package\.json/);
  });
});
