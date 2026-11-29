// Item 4: aceites do time. Aceito sai do veredito mas aparece em "aceitos pelo time"; vencido volta a contar;
// sem motivo, segredo ou conflito: erro claro. O safemerge só lê as regras; o comando "aceitar" só imprime.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { applyAccepted, globToRegExp, validateRules } from '../src/accept.ts';
import { analyze } from '../src/analyze.ts';
import { DEFAULT_CONFIG, mergeConfig } from '../src/config.ts';
import type { Finding } from '../src/findings.ts';
import { renderMarkdown } from '../src/render/markdown.ts';
import { renderText } from '../src/render/text.ts';
import { renderSarif } from '../src/sarif.ts';
import { TestRepo } from './helpers.ts';

const f = (over: Partial<Finding> = {}): Finding => ({
  id: 'SM-0000aaaa', category: 'risk', rule: 'http-without-timeout', title: 'HTTP sem timeout', message: 'm', severity: 'medium', confidence: 'medium',
  file: 'src/legado/cliente.py', line: 3, evidence: 'requests.get(url)', source: 'safemerge', level: 'warn', ...over,
});
const rule = { motivo: 'cliente legado, troca no Q1', ate: '2027-01-31' };

describe('aceites: regras', () => {
  it('aceito pelo id: sai dos achados e vai para aceitos, com motivo e prazo', () => {
    const r = applyAccepted([f(), f({ id: 'SM-0000bbbb', file: 'b.py' })], validateRules([{ id: 'SM-0000aaaa', ...rule, quem: 'Joao' }], 't'), '2026-11-29');
    assert.deepEqual(r.kept.map((x) => x.id), ['SM-0000bbbb']);
    assert.equal(r.accepted[0]!.aceite!.motivo, 'cliente legado, troca no Q1');
    assert.equal(r.accepted[0]!.aceite!.quem, 'Joao');
    assert.equal(r.accepted[0]!.aceite!.por, 'id');
  });

  it('vencido: volta a contar, marcado com a data (o último dia ainda vale)', () => {
    const rules = validateRules([{ id: 'SM-0000aaaa', ...rule }], 't');
    assert.equal(applyAccepted([f()], rules, '2027-01-31').accepted.length, 1);
    const r = applyAccepted([f()], rules, '2027-02-01');
    assert.equal(r.accepted.length, 0);
    assert.equal(r.kept[0]!.aceite!.vencido, true);
    assert.equal(r.kept[0]!.aceite!.ate, '2027-01-31');
  });

  it('sem motivo ou sem prazo: erro claro', () => {
    assert.throws(() => validateRules([{ id: 'SM-0000aaaa', ate: '2027-01-31' }], 'aceitos.json'), /aceite inválido: aceitos\.json, item 1: "motivo" é obrigatório/);
    assert.throws(() => validateRules([{ id: 'SM-0000aaaa', motivo: 'x' }], 'aceitos.json'), /"ate" é obrigatório/);
    assert.throws(() => validateRules([{ id: 'SM-0000aaaa', motivo: 'x', ate: '31/01/2027' }], 'aceitos.json'), /AAAA-MM-DD/);
  });

  it('segredo não pode ser aceito (pela regra ou pelo id) e conflito também não', () => {
    assert.throws(() => validateRules([{ regra: 'secret/aws-key', ...rule }], 't'), /segredo não pode ser aceito/);
    assert.throws(() => applyAccepted([f({ category: 'secret', rule: 'aws-key' })], validateRules([{ id: 'SM-0000aaaa', ...rule }], 't'), '2026-11-29'), /é um segredo e não pode ser aceito/);
    assert.throws(() => validateRules([{ regra: 'merge/conflict', ...rule }], 't'), /conflito de merge não pode ser aceito/);
    assert.throws(() => validateRules([{ id: 'conflito:develop:a.py', ...rule }], 't'), /conflito de merge não pode ser aceito/);
  });

  it('regra + caminho (glob): só os arquivos que casam', () => {
    const rules = validateRules([{ regra: 'risk/http-without-timeout', caminho: 'src/legado/**', ...rule }], 't');
    const r = applyAccepted([f(), f({ id: 'SM-0000cccc', file: 'src/novo/api.py' }), f({ id: 'SM-0000dddd', file: 'src/legado/sub/x.py' })], rules, '2026-11-29');
    assert.deepEqual(r.accepted.map((x) => x.id), ['SM-0000aaaa', 'SM-0000dddd']);
    assert.deepEqual(r.kept.map((x) => x.id), ['SM-0000cccc']);
    assert.equal(r.accepted[0]!.aceite!.por, 'regra');
  });

  it('glob: ** atravessa pastas, * não; sem barra casa o nome em qualquer pasta', () => {
    assert.ok(globToRegExp('src/**/*.py').test('src/a/b/c.py'));
    assert.ok(globToRegExp('src/**/*.py').test('src/c.py'));
    assert.ok(!globToRegExp('src/*.py').test('src/a/c.py'));
    assert.ok(globToRegExp('*.py').test('qualquer/pasta/c.py'));
    assert.ok(!globToRegExp('*.py').test('c.pyc'));
  });
});

let repo: TestRepo;
afterEach(() => repo?.destroy());

function repoWithFinding(): TestRepo {
  const r = new TestRepo();
  r.commit('base', { 'a.py': 'x = 1\n' });
  r.branch('feat');
  r.commit('feat', { 'a.py': 'x = 1\nimport os\nos.system("rm -rf " + pasta)\n' });
  return r;
}
const cfg = mergeConfig(DEFAULT_CONFIG, { security: { tools: { gitleaks: 'x-nao-existe', semgrep: 'x-nao-existe', zizmor: 'x-nao-existe', osvScanner: 'x-nao-existe', trufflehog: 'x-nao-existe' } } });

describe('aceites no relatório', () => {
  it('aceito não conta no veredito, mas aparece em todas as saídas; vencido volta com a data', () => {
    repo = repoWithFinding();
    const before = analyze({ cwd: repo.dir, cfg, fetch: false, usePrs: false });
    const target = before.findings.find((x) => x.rule.includes('system') || x.title.includes('os.system'))!;
    assert.ok(target, 'precisa do achado de os.system');
    mkdirSync(join(repo.dir, '.safemerge'), { recursive: true });
    writeFileSync(join(repo.dir, '.safemerge', 'aceitos.json'), JSON.stringify([{ id: target.id, motivo: 'script interno, entrada fixa', ate: '2027-01-31', quem: 'time' }]));

    const now = () => Date.parse('2026-11-29T12:00:00Z');
    const r = analyze({ cwd: repo.dir, cfg, fetch: false, usePrs: false, now });
    assert.ok(!r.findings.some((x) => x.id === target.id));
    assert.deepEqual(r.accepted.map((x) => x.id), [target.id]);
    assert.equal(r.summary.accepted, 1);
    assert.ok(!r.verdict.reasons.some((x) => x.text.includes(target.id)), 'aceito não entra no veredito');
    assert.ok(r.verdict.reasons.some((x) => x.level === 'info' && /1 achado aceito pelo time/.test(x.text)));
    assert.match(renderText(r, { color: false }), /ACEITOS PELO TIME \(1\)[\s\S]*script interno, entrada fixa · até 2027-01-31 · time/);
    assert.match(renderMarkdown(r), /### Aceitos pelo time \(1\)/);
    const sarif = JSON.parse(renderSarif(r, 'x')) as { runs: Array<{ results: Array<{ partialFingerprints: { safemergeId: string }; suppressions?: Array<{ status: string }> }> }> };
    assert.equal(sarif.runs[0]!.results.find((x) => x.partialFingerprints.safemergeId === target.id)!.suppressions![0]!.status, 'accepted');

    const late = analyze({ cwd: repo.dir, cfg, fetch: false, usePrs: false, now: () => Date.parse('2027-02-02T12:00:00Z') });
    assert.equal(late.accepted.length, 0);
    assert.ok(late.verdict.reasons.some((x) => x.text.includes(target.id) && x.text.includes('aceite vencido em 2027-01-31')));
    assert.equal(late.verdict.level, before.verdict.level);
  });

  it('aceite sem motivo no arquivo: a análise para com erro claro', () => {
    repo = repoWithFinding();
    mkdirSync(join(repo.dir, '.safemerge'), { recursive: true });
    writeFileSync(join(repo.dir, '.safemerge', 'aceitos.json'), JSON.stringify([{ id: 'SM-12345678', ate: '2027-01-31' }]));
    assert.throws(() => analyze({ cwd: repo.dir, cfg, fetch: false, usePrs: false }), /"motivo" é obrigatório/);
  });
});

describe('safemerge aceitar', () => {
  const cli = [process.execPath, '--import', import.meta.resolve('tsx'), resolve(import.meta.dirname, '..', 'src', 'cli.ts')];

  it('imprime o bloco para colar e não escreve nada no repositório', () => {
    repo = repoWithFinding();
    const statusBefore = execFileSync('git', ['status', '--porcelain'], { cwd: repo.dir, encoding: 'utf8' });
    const r = spawnSync(cli[0]!, [...cli.slice(1), 'aceitar', 'SM-1234abcd', '--motivo', 'legado', '--ate', '2027-01-31'], { cwd: repo.dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { id: 'SM-1234abcd', motivo: 'legado', ate: '2027-01-31' });
    assert.match(r.stderr, /O safemerge não altera arquivos/);
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: repo.dir, encoding: 'utf8' }), statusBefore);
  });

  it('sem motivo: erro claro, código 2', () => {
    repo = repoWithFinding();
    const r = spawnSync(cli[0]!, [...cli.slice(1), 'aceitar', 'SM-1234abcd', '--ate', '2027-01-31'], { cwd: repo.dir, encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /erro: aceite inválido: .*"motivo" é obrigatório/);
  });
});
