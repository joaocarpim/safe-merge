// Item 2: comparar pelo id com a análise anterior do PR (comentário com o bloco oculto ou report.json),
// sem banco e sem servidor; o comentário é gerado, nunca publicado pelo safemerge.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { compareWith, idsBlock, parseIdsBlock, type ComparableReport } from '../src/compare.ts';
import { renderPrComment } from '../src/render/pr-comment.ts';
import { TestRepo } from './helpers.ts';

const report = (findings: Array<{ id: string; title: string; file: string }>, over: Partial<ComparableReport> = {}) => ({
  schema: 2,
  generatedAt: '2026-11-29T10:00:00.000Z',
  head: { name: 'feat/x', sha: 'aaa' },
  primary: 'develop',
  verdict: { level: 'warn' },
  targets: [{ target: 'develop', conflicts: [] }],
  semantic: [],
  overlaps: [],
  findings: findings.map((f) => ({ ...f, category: 'sast', rule: f.title, level: 'warn' as const })),
  ...over,
}) as ComparableReport & { schema: 2 };

describe('comparação pelo id (dois relatórios fictícios)', () => {
  const antes = report([{ id: 'SM-a', title: 'a', file: 'a.py' }, { id: 'SM-b', title: 'b', file: 'b.py' }, { id: 'SM-c', title: 'c', file: 'c.py' }, { id: 'SM-d', title: 'd', file: 'd.py' }]);
  const agora = report([{ id: 'SM-c', title: 'c', file: 'c.py' }, { id: 'SM-d', title: 'd', file: 'd.py' }, { id: 'SM-e', title: 'e', file: 'e.py' }], { head: { name: 'feat/x', sha: 'bbb' }, generatedAt: '2026-11-29T11:00:00.000Z' });

  it('a partir do report.json anterior: 2 corrigidos, 1 novo, 2 continuam', () => {
    const c = compareWith(JSON.stringify(antes), agora);
    assert.ok(!('error' in c));
    assert.deepEqual([c.resolved.map((x) => x.key), c.added.map((x) => x.key), c.remaining.map((x) => x.key)], [['SM-a', 'SM-b'], ['SM-e'], ['SM-c', 'SM-d']]);
  });

  it('o bloco oculto vai e volta sem perder nada (inclusive "--" no texto)', () => {
    const r = report([{ id: 'SM-a', title: 'título com -- traço duplo', file: 'a.py' }]);
    const block = idsBlock(r);
    assert.match(block, /^<!-- safemerge:ids \{.*\} -->$/);
    assert.ok(!block.slice(4, -3).includes('--'), 'o conteúdo não pode fechar o comentário HTML');
    const back = parseIdsBlock(`texto do comentário\n${block}\nmais texto`)!;
    assert.deepEqual(back.items.map((x) => [x.key, x.title]), [['SM-a', 'título com -- traço duplo']]);
  });

  it('a partir do comentário anterior do PR (com o bloco oculto), o mesmo resultado', () => {
    const comentario = `**safemerge: …**\n\n(relatório)\n\n${idsBlock(antes)}`;
    const c = compareWith(comentario, agora);
    assert.ok(!('error' in c));
    assert.deepEqual([c.resolved.length, c.added.length, c.remaining.length], [2, 1, 2]);
  });

  it('arquivo que não é relatório nem comentário: erro claro', () => {
    const c = compareWith('qualquer coisa', agora);
    assert.ok('error' in c && /safemerge:ids/.test(c.error));
  });

  it('o comentário pronto: topo com corrigidos/novos/continuam, aviso de que não resolve conversas e o bloco oculto', () => {
    const c = compareWith(JSON.stringify(antes), agora);
    const text = renderPrComment({ ...(agora as object), previous: c, findings: (agora.findings as never), coverage: [], warnings: [], verdict: { level: 'warn', reasons: [] }, summary: { reasons: { block: 0, warn: 3, info: 0 }, coverage: { total: 0, ran: 0, partial: 0, missing: 0, error: 0, skipped: 0 } } } as never);
    assert.match(text, /^\*\*safemerge: 2 corrigidos, 1 novo, 2 continuam\*\*/);
    assert.match(text, /✅ corrigido: a/);
    assert.match(text, /🆕 novo: e/);
    assert.match(text, /não são resolvidas automaticamente: o safemerge só lê/);
    assert.match(text, /<!-- safemerge:ids /);
  });
});

let repo: TestRepo;
afterEach(() => repo?.destroy());

describe('--compare-with na CLI', () => {
  it('compara com um report.json anterior e mostra no terminal', () => {
    repo = new TestRepo();
    repo.commit('base', { 'a.py': 'x = 1\n' });
    repo.branch('feat');
    repo.commit('feat', { 'a.py': 'x = 1\nresultado = eval(entrada)\nimport os\nos.system("rm -rf " + pasta)\n' });
    const cli = [process.execPath, ['--import', import.meta.resolve('tsx'), resolve(import.meta.dirname, '..', 'src', 'cli.ts')]] as const;
    const first = execFileSync(cli[0], [...cli[1], '--no-fetch', '--format', 'json', '--fail-on', 'never'], { cwd: repo.dir, encoding: 'utf8' });
    const prev = join(repo.dir, '..', `prev-${Date.now()}.json`);
    writeFileSync(prev, first);
    repo.commit('corrige', { 'a.py': 'x = 1\nimport os\nos.system("rm -rf " + pasta)\n' });
    const out = execFileSync(cli[0], [...cli[1], '--no-fetch', '--no-color', '--fail-on', 'never', '--compare-with', prev], { cwd: repo.dir, encoding: 'utf8' });
    assert.match(out, /DESDE A ÚLTIMA ANÁLISE/);
    assert.match(out, /✓ 1 resolvido\(s\)/);
    assert.match(out, /continua: Comando do sistema|continua: os\.system/);
  });
});
