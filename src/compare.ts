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
  const a = actionItems(before);
  const b = actionItems(now);
  const nowKeys = new Set(b.map((x) => x.key));
  const beforeKeys = new Set(a.map((x) => x.key));
  // mesma regra no mesmo arquivo com id diferente: o trecho mudou, mas o problema continua
  type Item = CompareItem & { rule?: string };
  const sameSpot = (x: Item, list: Item[], used: Set<string>): Item | undefined =>
    x.rule ? list.find((y) => y.rule === x.rule && y.file === x.file && !used.has(y.key)) : undefined;
  const usedNow = new Set<string>();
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
    } else resolved.push(strip(x));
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
  };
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
