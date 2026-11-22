import { spawnSync } from 'node:child_process';
import { detectBranches, fetchRemote, listBranches, pickRemote } from './branches.js';
import type { Config } from './config.js';
import { git, isAncestor, repoRoot } from './git.js';
import { parseMergeTree } from './merge.js';

/**
 * Remoto × local: o que está só no seu computador, o que está só no remoto, o que divergiu e, se você
 * enviar o que tem, se isso atrapalha (conflita com o remoto da branch ou com o destino). Só leitura:
 * no máximo um `git fetch`; os comandos de push/pull são sugeridos, nunca executados.
 */

export type SyncState = 'synced' | 'ahead' | 'behind' | 'diverged' | 'local-only' | 'remote-only';

export interface SyncCommit {
  sha: string;
  subject: string;
}

export interface SyncBranch {
  name: string;
  state: SyncState;
  local: string | null;
  remote: string | null;
  /** Commits locais que o remoto não tem (o que um push enviaria). */
  ahead: number;
  /** Commits do remoto que você não tem. */
  behind: number;
  unpushed: SyncCommit[];
  incoming: SyncCommit[];
  /** Divergiu: arquivos que conflitam entre a sua versão e a do remoto (vazio = junta limpo). */
  conflictsWithRemote: string[] | null;
  /** O que você tem (local) conflita com o destino? Arquivos (vazio = limpo; null = não se aplica). */
  conflictsWithBase: string[] | null;
  /** Já está dentro do destino (tudo o que a branch tem já entrou). */
  mergedIntoBase: boolean;
  pr: { number: number; state: 'open' | 'merged' | 'closed'; url: string } | null;
  current: boolean;
  level: 'ok' | 'warn' | 'block';
  /** O que fazer, em português. */
  advice: string;
  /** Comando sugerido (para copiar; o safemerge não roda). */
  command: string | null;
}

export interface SyncReport {
  schema: 1;
  repo: string;
  remote: string | null;
  fetched: boolean;
  base: string | null;
  branches: SyncBranch[];
  summary: { unpushed: number; incoming: number; diverged: number; localOnly: number; remoteOnly: number; mergedPrWithNewCommits: number; conflictsIfPushed: number };
  warnings: string[];
}

interface PrState {
  number: number;
  state: 'open' | 'merged' | 'closed';
  url: string;
  headRefName: string;
}

function listAllPrs(cwd: string): { prs: PrState[]; warning?: string } {
  const proc = spawnSync('gh', ['pr', 'list', '--state', 'all', '--limit', '300', '--json', 'number,state,headRefName,url'], { cwd, encoding: 'utf8', timeout: 60_000 });
  if (proc.error) return { prs: [], warning: 'gh não encontrado: estado dos PRs (aberto, mergeado) não aparece' };
  if (proc.status !== 0) return { prs: [], warning: `gh não conseguiu listar PRs: ${(proc.stderr ?? '').trim().split('\n')[0] ?? ''}` };
  try {
    const raw = JSON.parse(proc.stdout) as Array<{ number: number; state: string; headRefName: string; url: string }>;
    return { prs: raw.map((p) => ({ number: p.number, state: (p.state.toLowerCase() === 'merged' ? 'merged' : p.state.toLowerCase() === 'open' ? 'open' : 'closed') as PrState['state'], headRefName: p.headRefName, url: p.url })) };
  } catch {
    return { prs: [] };
  }
}

const commits = (cwd: string, range: string, max = 20): SyncCommit[] =>
  git(cwd, ['log', '--format=%h%x1f%s', `--max-count=${max}`, range]).stdout.split('\n').filter(Boolean).map((l) => {
    const [sha = '', subject = ''] = l.split('\x1f');
    return { sha, subject };
  });

function mergeConflicts(cwd: string, a: string, b: string): string[] {
  const res = git(cwd, ['merge-tree', '--write-tree', '--name-only', '-z', a, b]);
  return res.code === 1 ? parseMergeTree(res.stdout).files : [];
}

export interface SyncOptions {
  cwd: string;
  cfg: Config;
  fetch?: boolean;
  /** Lista de PRs (injetável nos testes). */
  listPrs?: (cwd: string) => { prs: PrState[]; warning?: string };
}

export function syncStatus(opts: SyncOptions): SyncReport {
  const cwd = repoRoot(opts.cwd);
  const warnings: string[] = [];
  const remote = pickRemote(cwd);
  let fetched = false;
  if (remote && opts.fetch !== false) {
    const res = fetchRemote(cwd, remote);
    fetched = res.ok;
    if (!res.ok) warnings.push(`não consegui atualizar ${remote}: usando o que já está local (pode estar desatualizado)`);
  } else if (!remote) warnings.push('repositório sem remoto: não há o que comparar');
  const branches = listBranches(cwd, remote);
  const detected = detectBranches(cwd, opts.cfg, branches);
  const base = detected.integration ?? detected.default;
  const baseRef = base ? (remote && git(cwd, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${base.name}`]).code === 0 ? `refs/remotes/${remote}/${base.name}` : base.ref) : null;
  const prs = remote ? (opts.listPrs ?? listAllPrs)(cwd) : { prs: [] };
  if (prs.warning) warnings.push(prs.warning);
  const current = git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']).stdout.trim();

  const localRefs = new Map<string, string>();
  const remoteRefs = new Map<string, string>();
  for (const l of git(cwd, ['for-each-ref', '--format=%(refname)%09%(objectname)', 'refs/heads', ...(remote ? [`refs/remotes/${remote}`] : [])]).stdout.split('\n').filter(Boolean)) {
    const [ref = '', sha = ''] = l.split('\t');
    if (ref.startsWith('refs/heads/')) localRefs.set(ref.slice('refs/heads/'.length), sha);
    else if (remote && ref.startsWith(`refs/remotes/${remote}/`)) {
      const name = ref.slice(`refs/remotes/${remote}/`.length);
      if (name !== 'HEAD') remoteRefs.set(name, sha);
    }
  }

  const out: SyncBranch[] = [];
  for (const name of [...new Set([...localRefs.keys(), ...remoteRefs.keys()])].sort()) {
    const local = localRefs.get(name) ?? null;
    const remoteSha = remoteRefs.get(name) ?? null;
    const lref = local ? `refs/heads/${name}` : null;
    const rref = remoteSha ? `refs/remotes/${remote}/${name}` : null;
    let ahead = 0;
    let behind = 0;
    if (lref && rref) {
      const [a = '0', b = '0'] = git(cwd, ['rev-list', '--left-right', '--count', `${lref}...${rref}`]).stdout.trim().split(/\s+/);
      ahead = Number(a);
      behind = Number(b);
    } else if (lref && baseRef) ahead = Number(git(cwd, ['rev-list', '--count', `${baseRef}..${lref}`]).stdout.trim()) || 0;
    const state: SyncState = !rref ? 'local-only' : !lref ? 'remote-only' : ahead && behind ? 'diverged' : ahead ? 'ahead' : behind ? 'behind' : 'synced';
    const tip = lref ?? rref!;
    const isBase = base?.name === name || detected.main.some((m) => m.name === name);
    const pr = prs.prs.filter((p) => p.headRefName === name).sort((a, b) => (a.state === 'open' ? -1 : b.state === 'open' ? 1 : b.number - a.number))[0] ?? null;
    const mergedIntoBase = !isBase && baseRef ? isAncestor(cwd, tip, baseRef) : false;
    const conflictsWithRemote = state === 'diverged' ? mergeConflicts(cwd, lref!, rref!) : null;
    // o que você tem localmente (e enviaria) conflita com o destino?
    const conflictsWithBase = !isBase && lref && baseRef && (state === 'ahead' || state === 'diverged' || state === 'local-only') && !mergedIntoBase ? mergeConflicts(cwd, lref, baseRef) : null;
    const unpushed = lref && (state === 'ahead' || state === 'diverged') ? commits(cwd, `${rref}..${lref}`) : lref && state === 'local-only' && baseRef ? commits(cwd, `${baseRef}..${lref}`) : [];
    const incoming = rref && (state === 'behind' || state === 'diverged') ? commits(cwd, `${lref}..${rref}`) : [];

    let level: SyncBranch['level'] = 'ok';
    let advice = '';
    let command: string | null = null;
    const upstream = `${remote}/${name}`;
    if (pr?.state === 'merged' && unpushed.length && state !== 'remote-only' && !mergedIntoBase) {
      level = 'warn';
      advice = `O PR #${pr.number} desta branch já foi mergeado, mas há ${unpushed.length} commit(s) locais depois disso: enviar para esta branch não leva esses commits a lugar nenhum. Crie uma branch nova a partir de ${base?.name ?? 'o destino'} e abra outro PR.`;
      command = `git switch -c ${name}-2 && git rebase ${remote}/${base?.name ?? 'main'}`;
    } else if (state === 'diverged') {
      level = conflictsWithRemote!.length ? 'block' : 'warn';
      advice = conflictsWithRemote!.length
        ? `Você e o remoto têm commits diferentes nesta branch e eles conflitam em ${conflictsWithRemote!.join(', ')}. Um push comum vai ser recusado; traga o remoto primeiro e resolva.`
        : `Você e o remoto têm commits diferentes (${ahead} seus, ${behind} de lá). Juntam sem conflito: traga o remoto antes de enviar.`;
      command = `git pull --rebase ${remote} ${name}`;
    } else if (state === 'behind') {
      level = 'warn';
      advice = `O remoto tem ${behind} commit(s) que você não tem${name === current ? ' (é a branch em que você está)' : ''}. Atualize antes de continuar.`;
      command = name === current ? `git pull --ff-only ${remote} ${name}` : `git fetch ${remote} ${name}:${name}`;
    } else if (state === 'ahead') {
      advice = `${ahead} commit(s) seu(s) ainda não enviado(s). O push é direto (sem conflito com o remoto da branch).`;
      command = `git push ${remote} ${name}`;
    } else if (state === 'local-only') {
      advice = mergedIntoBase ? `Só existe no seu computador, mas tudo o que ela tem já está em ${base?.name}: pode apagar quando quiser.` : `Nunca foi enviada: ${unpushed.length} commit(s) só no seu computador.`;
      command = mergedIntoBase ? null : `git push -u ${remote} ${name}`;
    } else if (state === 'remote-only') {
      advice = pr?.state === 'open' ? `Só no remoto, com o PR #${pr.number} aberto. Para analisar: safemerge --head ${upstream}.` : mergedIntoBase ? `Só no remoto, e já está em ${base?.name}.` : 'Só no remoto (você não tem cópia local).';
    } else advice = 'Igual ao remoto.';
    if (conflictsWithBase && conflictsWithBase.length && level === 'ok') level = 'warn';
    if (conflictsWithBase && conflictsWithBase.length) advice += ` Se for para ${base?.name}, conflita em ${conflictsWithBase.join(', ')}.`;
    if (isBase && state === 'synced') advice = 'Branch principal, igual ao remoto.';
    out.push({ name, state, local, remote: remoteSha, ahead, behind, unpushed, incoming, conflictsWithRemote, conflictsWithBase, mergedIntoBase, pr: pr ? { number: pr.number, state: pr.state, url: pr.url } : null, current: name === current, level, advice, command });
  }
  // importante primeiro: bloqueio, aviso, a branch atual, com algo a enviar/receber
  const rank = (b: SyncBranch) => (b.level === 'block' ? 0 : b.level === 'warn' ? 1 : b.current ? 2 : b.state === 'ahead' || b.state === 'local-only' ? 3 : b.state === 'synced' ? 5 : 4);
  out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return {
    schema: 1,
    repo: cwd.split(/[\\/]/).pop() ?? cwd,
    remote,
    fetched,
    base: base?.name ?? null,
    branches: out,
    summary: {
      unpushed: out.filter((b) => b.unpushed.length > 0 && b.state !== 'remote-only').length,
      incoming: out.filter((b) => b.incoming.length > 0).length,
      diverged: out.filter((b) => b.state === 'diverged').length,
      localOnly: out.filter((b) => b.state === 'local-only' && !b.mergedIntoBase).length,
      remoteOnly: out.filter((b) => b.state === 'remote-only' && !b.mergedIntoBase).length,
      mergedPrWithNewCommits: out.filter((b) => b.pr?.state === 'merged' && b.unpushed.length > 0 && !b.mergedIntoBase).length,
      conflictsIfPushed: out.filter((b) => (b.conflictsWithBase?.length ?? 0) > 0 || (b.conflictsWithRemote?.length ?? 0) > 0).length,
    },
    warnings,
  };
}

const STATE: Record<SyncState, string> = { synced: 'igual ao remoto', ahead: 'commits para enviar', behind: 'novidades no remoto', diverged: 'divergiu', 'local-only': 'só local', 'remote-only': 'só no remoto' };

export function renderSyncText(r: SyncReport): string {
  const mark = { ok: '✓', warn: '!', block: '✗' } as const;
  const s = r.summary;
  const out = [
    `safemerge sync · ${r.repo} · remoto ${r.remote ?? '(nenhum)'}${r.fetched ? ' (atualizado agora)' : ' (sem fetch)'} · destino ${r.base ?? '?'}`,
    '',
    `  ${s.unpushed} com commits para enviar · ${s.incoming} com novidades no remoto · ${s.diverged} divergiram · ${s.localOnly} só locais · ${s.remoteOnly} só no remoto${s.mergedPrWithNewCommits ? ` · ${s.mergedPrWithNewCommits} com PR já mergeado e commits novos` : ''}${s.conflictsIfPushed ? ` · ${s.conflictsIfPushed} conflitariam` : ''}`,
    '',
  ];
  for (const b of r.branches.filter((x) => !(x.state === 'synced' && x.level === 'ok' && !x.current))) {
    const pr = b.pr ? ` · PR #${b.pr.number} ${b.pr.state === 'open' ? 'aberto' : b.pr.state === 'merged' ? 'mergeado' : 'fechado'}` : '';
    out.push(`${mark[b.level]} ${b.name}${b.current ? ' (atual)' : ''} · ${STATE[b.state]}${b.ahead || b.behind ? ` (+${b.ahead} / -${b.behind})` : ''}${pr}`);
    out.push(`    ${b.advice}`);
    for (const c of b.unpushed.slice(0, 5)) out.push(`    ↑ ${c.sha} ${c.subject}`);
    for (const c of b.incoming.slice(0, 5)) out.push(`    ↓ ${c.sha} ${c.subject}`);
    if (b.command) out.push(`    $ ${b.command}`);
  }
  const quiet = r.branches.filter((x) => x.state === 'synced' && x.level === 'ok' && !x.current).length;
  if (quiet) out.push('', `  ${quiet} branch(es) iguais ao remoto, sem nada a fazer.`);
  for (const w of r.warnings) out.push(`aviso: ${w}`);
  out.push('', 'somente leitura: os comandos acima são sugestões; o safemerge não envia nem altera nada.');
  return `${out.join('\n')}\n`;
}
