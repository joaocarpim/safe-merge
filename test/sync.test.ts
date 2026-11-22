// Remoto × local: o que não subiu, o que o remoto tem de novo, divergência com conflito, branch só local,
// só no remoto e PR já mergeado com commits novos. Dois clones de um remoto bare, de verdade.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { renderSyncText, syncStatus } from '../src/sync.ts';

const root = mkdtempSync(join(tmpdir(), 'sm-sync-'));
after(() => rmSync(root, { recursive: true, force: true }));
const env = { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@x', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@x', GIT_CONFIG_GLOBAL: '/dev/null' };
const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (dir: string, f: string, t: string) => writeFileSync(join(dir, f), t);

const remote = join(root, 'remote.git');
g(root, 'init', '-q', '--bare', '-b', 'main', remote);
const eu = join(root, 'eu');
const colega = join(root, 'colega');
g(root, 'clone', '-q', remote, eu);
g(root, 'clone', '-q', remote, colega);
for (const d of [eu, colega]) g(d, 'config', 'commit.gpgsign', 'false');
write(eu, 'app.py', 'a\nb\nc\n');
g(eu, 'add', '.');
g(eu, 'commit', '-qm', 'base');
g(eu, 'push', '-q', 'origin', 'main');
g(eu, 'switch', '-qc', 'develop');
g(eu, 'push', '-q', 'origin', 'develop');
// enviada + 1 commit local
g(eu, 'switch', '-qc', 'feat/enviada');
write(eu, 'f1', 'x\n');
g(eu, 'add', '.');
g(eu, 'commit', '-qm', 'f1');
g(eu, 'push', '-q', '-u', 'origin', 'feat/enviada');
write(eu, 'f1', 'x\ny\n');
g(eu, 'commit', '-qam', 'ajuste não enviado');
// divergiu (eu e o colega mudamos a mesma linha)
g(eu, 'switch', '-q', 'develop');
g(eu, 'switch', '-qc', 'feat/divergiu');
write(eu, 'app.py', 'EU\nb\nc\n');
g(eu, 'commit', '-qam', 'minha versão');
g(eu, 'push', '-q', '-u', 'origin', 'feat/divergiu');
// só local
g(eu, 'switch', '-q', 'develop');
g(eu, 'switch', '-qc', 'feat/so-local');
write(eu, 'f3', 'z\n');
g(eu, 'add', '.');
g(eu, 'commit', '-qm', 'nunca enviada');
g(eu, 'switch', '-q', 'develop');
// colega: muda feat/divergiu, cria branch só no remoto
g(colega, 'fetch', '-q');
g(colega, 'switch', '-q', 'feat/divergiu');
write(colega, 'app.py', 'COLEGA\nb\nc\n');
g(colega, 'commit', '-qam', 'versão do colega');
g(colega, 'push', '-q', 'origin', 'feat/divergiu');
g(colega, 'switch', '-q', 'develop');
g(colega, 'switch', '-qc', 'feat/do-colega');
write(colega, 'f4', 'w\n');
g(colega, 'add', '.');
g(colega, 'commit', '-qm', 'só no remoto');
g(colega, 'push', '-q', '-u', 'origin', 'feat/do-colega');
// eu: mais um commit na divergiu (agora diverge com conflito)
g(eu, 'switch', '-q', 'feat/divergiu');
write(eu, 'app.py', 'EU DE NOVO\nb\nc\n');
g(eu, 'commit', '-qam', 'minha segunda versão');
g(eu, 'switch', '-q', 'develop');

describe('sync: remoto × local', () => {
  const r = syncStatus({ cwd: eu, cfg: DEFAULT_CONFIG, listPrs: () => ({ prs: [{ number: 5, state: 'merged', headRefName: 'feat/enviada', url: '' }] }) });
  const by = Object.fromEntries(r.branches.map((b) => [b.name, b]));

  it('classifica cada branch', () => {
    assert.equal(by['feat/divergiu']!.state, 'diverged');
    assert.equal(by['feat/so-local']!.state, 'local-only');
    assert.equal(by['feat/do-colega']!.state, 'remote-only');
    assert.equal(by['feat/enviada']!.state, 'ahead');
    assert.equal(by.develop!.state, 'synced');
  });

  it('divergiu com conflito: bloqueia, diz o arquivo e sugere trazer o remoto (sem rodar nada)', () => {
    const d = by['feat/divergiu']!;
    assert.equal(d.level, 'block');
    assert.deepEqual(d.conflictsWithRemote, ['app.py']);
    assert.equal(d.command, 'git pull --rebase origin feat/divergiu');
    assert.deepEqual([d.unpushed.map((c) => c.subject), d.incoming.map((c) => c.subject)], [['minha segunda versão'], ['versão do colega']]);
  });

  it('PR já mergeado com commits locais novos: avisa que o push não leva a lugar nenhum', () => {
    const e = by['feat/enviada']!;
    assert.equal(e.level, 'warn');
    assert.match(e.advice, /PR #5 desta branch já foi mergeado.*1 commit/);
  });

  it('resumo e texto', () => {
    assert.equal(r.summary.diverged, 1);
    assert.equal(r.summary.localOnly, 1);
    assert.equal(r.summary.remoteOnly, 1);
    assert.equal(r.summary.mergedPrWithNewCommits, 1);
    const text = renderSyncText(r);
    assert.match(text, /✗ feat\/divergiu · divergiu \(\+1 \/ -1\)/);
    assert.match(text, /↑ \w+ nunca enviada/);
    assert.match(text, /somente leitura: os comandos acima são sugestões/);
  });

  it('não altera nada: refs locais iguais antes e depois', () => {
    const before = g(eu, 'for-each-ref', '--format=%(refname) %(objectname)');
    syncStatus({ cwd: eu, cfg: DEFAULT_CONFIG, fetch: false, listPrs: () => ({ prs: [] }) });
    assert.equal(g(eu, 'for-each-ref', '--format=%(refname) %(objectname)'), before);
    assert.equal(g(eu, 'status', '--porcelain'), '');
  });
});
