// Segunda análise: o que foi resolvido, o que continua e o que é novo; e de onde veio o destino
// (remoto ou local, atualizado ou não, a local atrás ou à frente).
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { analyze } from '../src/analyze.ts';
import { compareReports, type ComparableReport } from '../src/compare.ts';
import { DEFAULT_CONFIG, mergeConfig } from '../src/config.ts';
import { TestRepo } from './helpers.ts';

const base = (over: Partial<ComparableReport>): ComparableReport => ({
  generatedAt: '2026-11-29T10:00:00.000Z',
  head: { name: 'feat/x', sha: 'a1' },
  primary: 'develop',
  verdict: { level: 'block' },
  targets: [{ target: 'develop', conflicts: [] }],
  semantic: [],
  overlaps: [],
  findings: [],
  ...over,
});
const f = (id: string, rule: string, file: string, level: 'block' | 'warn' = 'warn') => ({ id, category: 'sast', rule, title: rule, file, level });

describe('comparação com a análise anterior', () => {
  it('10 achados, 5 resolvidos: diz exatamente quais 5 e que 5 continuam', () => {
    const ten = Array.from({ length: 10 }, (_, i) => f(`SM-${i}`, `r${i}`, `a${i}.py`));
    const before = base({ findings: ten });
    const now = base({ head: { name: 'feat/x', sha: 'b2' }, findings: ten.slice(5), verdict: { level: 'warn' } });
    const c = compareReports(before, now);
    assert.deepEqual(c.resolved.map((x) => x.key), ['SM-0', 'SM-1', 'SM-2', 'SM-3', 'SM-4']);
    assert.deepEqual(c.remaining.map((x) => x.key), ['SM-5', 'SM-6', 'SM-7', 'SM-8', 'SM-9']);
    assert.deepEqual(c.added, []);
    assert.equal(c.headChanged, true);
    assert.deepEqual([c.verdictBefore, c.verdictNow], ['block', 'warn']);
  });

  it('a linha mudou de texto mas o problema continua (mesma regra no mesmo arquivo): "continua", não "resolvido + novo"', () => {
    const before = base({ findings: [f('SM-old', 'shell-true', 'run.py')] });
    const now = base({ findings: [f('SM-new', 'shell-true', 'run.py')] });
    const c = compareReports(before, now);
    assert.deepEqual([c.resolved.length, c.remaining.length, c.added.length], [0, 1, 0]);
  });

  it('conflito resolvido, teste que passou a falhar e outra branch nova em conflito', () => {
    const before = base({ targets: [{ target: 'develop', conflicts: [{ path: 'app.py' }] }] });
    const now = base({ semantic: [{ target: 'develop', status: 'failed', cause: 'semantic-conflict' }], overlaps: [{ branch: 'feat/y', wouldConflict: true, pr: { number: 3 } }] });
    const c = compareReports(before, now);
    assert.deepEqual(c.resolved.map((x) => x.kind), ['conflito']);
    assert.deepEqual(c.added.map((x) => x.kind).sort(), ['outra branch', 'testes']);
  });

  it('observações e recomendações do projeto não entram na conta', () => {
    const c = compareReports(base({ findings: [{ id: 'SM-i', category: 'posture', rule: 'x', title: 'x', file: null, level: 'info' }] }), base({}));
    assert.deepEqual([c.resolved.length, c.remaining.length, c.added.length], [0, 0, 0]);
  });
});

let repo: TestRepo;
afterEach(() => repo?.destroy());

describe('de onde veio o destino', () => {
  it('usa o remoto e diz se a develop local está atrás; sem fetch, avisa que pode estar desatualizado', () => {
    repo = new TestRepo();
    repo.commit('base', { 'a.txt': 'a\n' });
    repo.branch('develop');
    repo.commit('dev', { 'b.txt': 'b\n' });
    repo.branch('feat/x');
    repo.commit('feat', { 'c.txt': 'c\n' });
    repo.withRemote();
    // a develop do remoto anda; a local fica para trás
    repo.checkout('develop');
    repo.commit('dev 2', { 'd.txt': 'd\n' });
    repo.push('develop');
    repo.git('reset', '-q', '--hard', 'HEAD~1');
    repo.checkout('feat/x');
    const r = analyze({ cwd: repo.dir, cfg: mergeConfig(DEFAULT_CONFIG, { security: { enabled: false } }), fetch: false, usePrs: false, base: 'develop' });
    const dest = r.sources.find((s) => s.role === 'destino')!;
    assert.equal(dest.kind, 'remoto');
    assert.equal(dest.ref, 'refs/remotes/origin/develop');
    assert.deepEqual(dest.local, { exists: true, ahead: 0, behind: 1 });
    assert.match(dest.note, /origin\/develop \(remoto, sem fetch.*sua develop local está 1 commit\(s\) atrás/);
    assert.equal(dest.freshest, false, 'sem fetch agora: não dá para garantir que é a mais atualizada');
    assert.ok(r.verdict.reasons.some((x) => /comparei com origin\/develop/.test(x.text)));
  });
});
