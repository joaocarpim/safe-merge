import type { AnalysisReport } from '../analyze.js';
import { idsBlock } from '../compare.js';
import { renderMarkdown } from './markdown.js';

/**
 * Texto pronto para o comentário do PR. O safemerge não publica nada (nunca escreve no remoto): quem quiser
 * publicar usa um passo próprio. O topo diz o que foi corrigido, o que é novo e o que continua desde o
 * comentário anterior; o bloco oculto guarda os ids para a próxima análise comparar.
 */
export function renderPrComment(report: AnalysisReport): string {
  const out: string[] = [];
  const p = report.previous;
  if (p) {
    const parts = [`${p.resolved.length} corrigido${p.resolved.length === 1 ? '' : 's'}`, `${p.added.length} novo${p.added.length === 1 ? '' : 's'}`, `${p.remaining.length} continua${p.remaining.length === 1 ? '' : 'm'}`];
    out.push(`**safemerge: ${parts.join(', ')}** desde a análise anterior (${p.previousAt.slice(0, 16).replace('T', ' ')})`);
    out.push('');
    for (const x of p.resolved) out.push(`- ✅ corrigido: ${x.title}${x.file ? ` (\`${x.file}\`)` : ''}`);
    for (const x of p.accepted ?? []) out.push(`- ◇ aceito pelo time: ${x.title}${x.file ? ` (\`${x.file}\`)` : ''}`);
    for (const x of p.added) out.push(`- 🆕 novo: ${x.title}${x.file ? ` (\`${x.file}\`)` : ''}`);
    if (p.resolved.length) out.push('', '_As conversas de revisão no PR não são resolvidas automaticamente: o safemerge só lê. Os corrigidos estão listados acima._');
    out.push('');
  }
  out.push(renderMarkdown(report).trimEnd(), '', idsBlock(report), '');
  return out.join('\n');
}
