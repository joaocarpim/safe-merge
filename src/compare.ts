import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Comparação com a análise anterior da mesma branch e destino: o que foi resolvido, o que continua e o
 * que é novo. Achados têm id estável; quando o id some mas a mesma regra continua no mesmo arquivo (a
 * linha mudou de texto), conta como "continua", não como "resolvido + novo".
 */

export interface CompareItem {
  key: string;
  kind: 'achado' | 'conflito' | 'testes' | 'outra branch';
  title: string;
  file: string | null;
  level: 'block' | 'warn';
}

export interface RunComparison {
  previousAt: string;
  previousHead: string;
  /** A branch mudou desde a análise anterior (commits novos)? */
  headChanged: boolean;
  verdictBefore: 'ok' | 'warn' | 'block';
  verdictNow: 'ok' | 'warn' | 'block';
  resolved: CompareItem[];
  remaining: CompareItem[];
  added: CompareItem[];
  /** Estavam na análise anterior e agora foram aceitos pelo time (não contam como corrigidos). */
  accepted?: CompareItem[];
}

/** O mínimo do relatório que a comparação lê (o AnalysisReport inteiro serve). */
export interface ComparableReport {
  generatedAt: string;
  head: { name: string | null; sha: string };
  primary: string;
  verdict: { level: 'ok' | 'warn' | 'block' };
  targets: Array<{ target: string; conflicts: Array<{ path: string }> }>;
  semantic: Array<{ target: string; status: string; cause?: string }>;
  overlaps: Array<{ branch: string; wouldConflict: boolean; pr: { number: number } | null }>;
  findings: Array<{ id: string; category: string; rule: string; title: string; file: string | null; level: 'block' | 'warn' | 'info' }>;
  accepted?: Array<{ id: string }>;
}

/** O que pede ação no relatório (observações e recomendações do projeto ficam de fora). */
export function actionItems(r: ComparableReport): Array<CompareItem & { rule?: string }> {
  const items: Array<CompareItem & { rule?: string }> = [];
  for (const t of r.targets) for (const c of t.conflicts) items.push({ key: `conflito:${t.target}:${c.path}`, kind: 'conflito', title: `Conflito em ${c.path} com ${t.target}`, file: c.path, level: t.target === r.primary ? 'block' : 'warn' });
  for (const s of r.semantic) if (s.status === 'failed') items.push({ key: `testes:${s.target}`, kind: 'testes', title: `Testes falham no merge com ${s.target}${s.cause === 'semantic-conflict' ? ' (conflito semântico)' : ''}`, file: null, level: s.cause === 'semantic-conflict' ? 'block' : 'warn' });
  for (const o of r.overlaps) if (o.wouldConflict) items.push({ key: `outra:${o.branch}`, kind: 'outra branch', title: `${o.pr ? `#${o.pr.number} ` : ''}${o.branch} vai conflitar com esta`, file: null, level: 'warn' });
  for (const f of r.findings) if (f.level !== 'info' && f.category !== 'posture') items.push({ key: f.id, kind: 'achado', title: f.title, file: f.file, level: f.level, rule: `${f.category}/${f.rule}` });
  return items;
}

export function compareReports(before: ComparableReport, now: ComparableReport): RunComparison {
  return compareItems(actionItems(before), now, { at: before.generatedAt, head: before.head.sha, verdict: before.verdict.level });
}

/** Compara os itens de uma análise anterior (do relatório ou do bloco oculto do comentário) com a atual. */
export function compareItems(a: Array<CompareItem & { rule?: string }>, now: ComparableReport, meta: { at: string; head: string; verdict: 'ok' | 'warn' | 'block' }): RunComparison {
  const before = { generatedAt: meta.at, head: { sha: meta.head }, verdict: { level: meta.verdict } };
  const b = actionItems(now);
  const nowKeys = new Set(b.map((x) => x.key));
  const beforeKeys = new Set(a.map((x) => x.key));
  // mesma regra no mesmo arquivo com id diferente: o trecho mudou, mas o problema continua
  type Item = CompareItem & { rule?: string };
  const sameSpot = (x: Item, list: Item[], used: Set<string>): Item | undefined =>
    x.rule ? list.find((y) => y.rule === x.rule && y.file === x.file && !used.has(y.key)) : undefined;
  const usedNow = new Set<string>();
  const acceptedNow = new Set((now.accepted ?? []).map((f) => f.id));
  const accepted: CompareItem[] = [];
  const resolved: CompareItem[] = [];
  const remaining: CompareItem[] = [];
  for (const x of a) {
    if (nowKeys.has(x.key)) {
      remaining.push(strip(b.find((y) => y.key === x.key)!));
      usedNow.add(x.key);
      continue;
    }
    const moved = sameSpot(x, b.filter((y) => !beforeKeys.has(y.key)), usedNow);
    if (moved) {
      remaining.push(strip(moved));
      usedNow.add(moved.key);
    } else if (acceptedNow.has(x.key)) accepted.push(strip(x));
    else resolved.push(strip(x));
  }
  const added = b.filter((y) => !usedNow.has(y.key) && !beforeKeys.has(y.key)).map(strip);
  return {
    previousAt: before.generatedAt,
    previousHead: before.head.sha,
    headChanged: before.head.sha !== now.head.sha,
    verdictBefore: before.verdict.level,
    verdictNow: now.verdict.level,
    resolved,
    remaining,
    added,
    ...(accepted.length ? { accepted } : {}),
  };
}

// ───────────────────── bloco oculto no comentário do PR (sem banco, sem servidor) ─────────────────────

const IDS_RE = /<!--\s*safemerge:ids\s+([\s\S]*?)\s*-->/;

/** Bloco oculto com os itens desta análise, para a próxima comparar pelo id. */
export function idsBlock(r: ComparableReport): string {
  const items = actionItems(r).map((x) => ({ k: x.key, t: x.title, f: x.file, l: x.level, c: x.kind, r: x.rule }));
  return `<!-- safemerge:ids ${JSON.stringify({ v: 1, at: r.generatedAt, head: r.head.sha, verdict: r.verdict.level, items }).replace(/--/g, '\\u002d\\u002d')} -->`;
}

/** Lê o bloco oculto de um comentário anterior (null se não houver ou estiver ilegível). */
export function parseIdsBlock(text: string): { at: string; head: string; verdict: 'ok' | 'warn' | 'block'; items: Array<CompareItem & { rule?: string }> } | null {
  const m = IDS_RE.exec(text);
  if (!m) return null;
  try {
    const d = JSON.parse(m[1]!) as { v: number; at: string; head: string; verdict: 'ok' | 'warn' | 'block'; items: Array<{ k: string; t: string; f: string | null; l: 'block' | 'warn'; c: CompareItem['kind']; r?: string }> };
    if (d.v !== 1) return null;
    return { at: d.at, head: d.head, verdict: d.verdict, items: d.items.map((x) => ({ key: x.k, title: x.t, file: x.f, level: x.l, kind: x.c, ...(x.r ? { rule: x.r } : {}) })) };
  } catch {
    return null;
  }
}

/** --compare-with: aceita um report.json anterior ou o texto de um comentário com o bloco oculto. */
export function compareWith(text: string, now: ComparableReport): RunComparison | { error: string } {
  const block = parseIdsBlock(text);
  if (block) return compareItems(block.items, now, block);
  try {
    const prev = JSON.parse(text) as ComparableReport & { schema?: number };
    if (prev.schema !== 2) return { error: 'o arquivo não é um relatório do safemerge (schema 2) nem tem o bloco <!-- safemerge:ids -->' };
    return compareReports(prev, now);
  } catch {
    return { error: 'o arquivo não é JSON nem tem o bloco <!-- safemerge:ids --> de um comentário do safemerge' };
  }
}

function strip(x: CompareItem & { rule?: string }): CompareItem {
  return { key: x.key, kind: x.kind, title: x.title, file: x.file, level: x.level };
}

/** Última análise salva da mesma branch e destino (em .safemerge/runs), exceto a pasta `except`. */
export function previousReport(root: string, head: string | null, primary: string, except?: string): ComparableReport | null {
  const runs = join(root, '.safemerge', 'runs');
  if (!existsSync(runs) || !head) return null;
  const dirs = readdirSync(runs).filter((d) => d !== except && existsSync(join(runs, d, 'report.json'))).sort().reverse();
  for (const d of dirs.slice(0, 50)) {
    try {
      const r = JSON.parse(readFileSync(join(runs, d, 'report.json'), 'utf8')) as ComparableReport & { schema?: number };
      if (r.schema === 2 && r.head?.name === head && r.primary === primary) return r;
    } catch {
      /* relatório ilegível: ignora */
    }
  }
  return null;
}
