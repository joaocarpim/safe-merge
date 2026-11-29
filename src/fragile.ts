import { posix } from 'node:path';
import { git } from './git.js';
import { listTree, showFile } from './diff.js';
import { findingId } from './findings.js';
import { TEST_FILE } from './checks/hygiene.js';
import { GENERATED } from './checks/paths.js';
import { hasNamedTest } from './checks/untested.js';
import { vulnFindings } from './checks/vulns.js';

/**
 * "Frágil por perto (não bloqueia)": contexto dos arquivos que a branch mexe, só informativo. Nunca muda o
 * veredito. Três sinais, todos determinísticos e baratos (poucas chamadas ao git no total):
 * - sem teste: nenhum teste com o nome do arquivo nem que o mencione;
 * - problema antigo: as regras internas acham algo na versão do destino (já existia antes da branch);
 * - muitas correções recentes: commits com fix/corrige/bug/hotfix no arquivo, nos últimos N dias, no destino.
 * No máximo `max` arquivos, ordenados por quanto a branch mexe neles.
 */

export interface FragileReason {
  kind: 'sem-teste' | 'problema-antigo' | 'correcoes';
  text: string;
  /** Quantidade medida (commits de correção), para o verificador de números. */
  count?: number;
  /** Id do problema antigo (mesmo cálculo dos achados). */
  id?: string;
}

export interface FragileSpot {
  file: string;
  /** Linhas acrescentadas + removidas pela branch nesse arquivo. */
  touched: number;
  reasons: FragileReason[];
}

export interface FragileConfig {
  /** Janela, em dias, para contar commits de correção no destino. */
  fixDays: number;
  /** A partir de quantos commits de correção o arquivo conta como frágil. */
  minFixes: number;
  /** Máximo de arquivos listados. */
  max: number;
}

const CODE_FILE = /\.(m?[jt]sx?|cjs|cts|mts|vue|svelte|py|go|rb|php|java|kt|cs|rs|dart)$/;
const FIX_GREP = ['fix', 'corrig', 'conserta', 'bug', 'hotfix'];
/** Arquivos analisados a fundo (os mais mexidos): o resto não custa nada. */
const DEEP = 30;
/** Onde ficam os testes (pathspec do git: não estoura a linha de comando do Windows como uma lista de arquivos). */
const TEST_PATHSPECS = [':(glob)**/test*/**', ':(glob)**/__tests__/**', ':(glob)**/spec/**', ':(glob)**/*test*', ':(glob)**/*spec*'];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stem = (p: string) => posix.basename(p).replace(/\.[^.]+$/, '');

export function fragileSpots(opts: { cwd: string; mergeBase: string; headRef: string; targetRef: string; targetName: string; cfg: FragileConfig; nowMs?: number }): FragileSpot[] {
  const { cwd, cfg } = opts;
  const num = git(cwd, ['-c', 'core.quotePath=false', 'diff', '--numstat', '--no-renames', '--diff-filter=AM', opts.mergeBase, opts.headRef]);
  if (num.code !== 0) return [];
  const touched = num.stdout
    .split('\n')
    .map((l) => l.split('\t'))
    .filter((p) => p.length >= 3)
    .map(([a, d, file]) => ({ file: file!, touched: (Number(a) || 0) + (Number(d) || 0) }))
    .filter((t) => CODE_FILE.test(t.file) && !TEST_FILE.test(t.file) && !GENERATED.test(t.file))
    .sort((x, y) => y.touched - x.touched || x.file.localeCompare(y.file))
    .slice(0, DEEP);
  if (touched.length === 0) return [];

  const reasons = new Map<string, FragileReason[]>(touched.map((t) => [t.file, []]));
  const push = (file: string, r: FragileReason) => reasons.get(file)?.push(r);

  // 1. sem teste: nem com o nome, nem mencionado por algum teste (um git grep para todos)
  const tests = listTree(cwd, opts.headRef).filter((p) => TEST_FILE.test(p));
  const noNamed = touched.filter((t) => !hasNamedTest(t.file, tests));
  if (noNamed.length) {
    const stems = [...new Set(noNamed.map((t) => stem(t.file)).filter((s) => s.length >= 3))];
    const mentioned = new Set<string>();
    if (stems.length && tests.length) {
      const g = git(cwd, ['grep', '-h', '-o', '-E', `(${stems.map(escape).join('|')})`, opts.headRef, '--', ...TEST_PATHSPECS]);
      for (const m of g.stdout.split('\n')) if (m.trim()) mentioned.add(m.trim().split(':').pop()!);
    }
    for (const t of noNamed) if (!mentioned.has(stem(t.file))) push(t.file, { kind: 'sem-teste', text: 'nenhum teste com o nome do arquivo nem que o mencione' });
  }

  // 2. problema antigo: as regras internas na versão do destino (já existia antes desta branch)
  for (const t of touched) {
    const text = showFile(cwd, opts.targetRef, t.file, 1_000_000);
    if (!text) continue;
    const lines = text.split('\n').map((s, i) => ({ file: t.file, line: i + 1, text: s.replace(/\r$/, '') }));
    for (const d of vulnFindings(lines).slice(0, 3)) push(t.file, { kind: 'problema-antigo', id: findingId(d), text: `[${findingId(d)}] ${d.title} já existe em ${opts.targetName} (linha ${d.line})` });
  }

  // 3. muitas correções recentes no destino (um git log para todos)
  const since = new Date((opts.nowMs ?? Date.now()) - cfg.fixDays * 86_400_000).toISOString().slice(0, 10);
  const log = git(cwd, ['-c', 'core.quotePath=false', 'log', opts.targetRef, `--since=${since}`, '-i', ...FIX_GREP.flatMap((g) => ['--grep', g]), '--no-renames', '--name-only', '--format=%x00%h', '--', ...touched.map((t) => t.file)]);
  if (log.code === 0) {
    const count = new Map<string, number>();
    for (const block of log.stdout.split('\0').slice(1)) {
      const files = new Set(block.split('\n').slice(1).map((s) => s.trim()).filter(Boolean));
      for (const f of files) count.set(f, (count.get(f) ?? 0) + 1);
    }
    for (const t of touched) {
      const n = count.get(t.file) ?? 0;
      if (n >= cfg.minFixes) push(t.file, { kind: 'correcoes', count: n, text: `${n} commits de correção em ${opts.targetName} nos últimos ${cfg.fixDays} dias` });
    }
  }

  return touched
    .filter((t) => reasons.get(t.file)!.length > 0)
    .map((t) => ({ file: t.file, touched: t.touched, reasons: reasons.get(t.file)! }))
    .slice(0, cfg.max);
}
