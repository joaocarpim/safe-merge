import { showFile } from './diff.js';
import type { Config } from './config.js';
import type { FindingDraft, Verificacao } from './findings.js';
import { git } from './git.js';

/**
 * Confirmação de cada achado heurístico antes de entrar no relatório (o equivalente determinístico da
 * etapa de verificação de um revisor). Cada regra tem a sua checagem, olhando o código em volta:
 *   confirmado     → fica, com a confiança um nível acima (o padrão foi conferido no contexto);
 *   não confirmado → fica como observação (não conta para o veredito), com o motivo;
 *   não se aplica  → sai do relatório e vai para "descartados na confirmação", com o motivo.
 * Sem parser (zero dependências): a estrutura do bloco vem da indentação (Python) e das chaves (JS/TS).
 * Nada some em silêncio: todo descarte aparece no relatório.
 */

export interface ConfirmContext {
  cwd: string;
  headRef: string;
  cfg: Config;
}

type Confirmer = (d: FindingDraft, ctx: ConfirmContext, text: string) => Verificacao;

const PY = /\.py$/;
const LOOP_HEAD = /^\s*(for\b|while\b|async\s+for\b)|\.(forEach|map|flatMap|filter|reduce|some|every)\s*\(\s*(async\s*)?(\(?[\w\s,{}[\]]*\)?\s*=>|function\b)|\bfor\s*\(|\bwhile\s*\(/;

const indentOf = (l: string) => l.length - l.trimStart().length;

/** Linha (1-based) em que termina o bloco que começa em `start`: indentação (Python) ou chaves (JS/TS). */
export function blockEnd(lines: string[], start: number, python: boolean): number {
  const i0 = start - 1;
  if (python) {
    const base = indentOf(lines[i0] ?? '');
    let last = start;
    for (let i = i0 + 1; i < lines.length; i++) {
      const l = lines[i]!;
      if (!l.trim()) continue;
      if (indentOf(l) <= base) break;
      last = i + 1;
    }
    return last;
  }
  let depth = 0;
  let opened = false;
  for (let i = i0; i < lines.length; i++) {
    // ignora o conteúdo de strings simples e comentários de linha, o suficiente para contar chaves
    let l = lines[i]!.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '');
    // "} catch (e) {" e "} else {": a chave inicial fecha o bloco anterior, não conta
    if (i === i0) l = l.replace(/^\s*\}+/, '');
    for (const ch of l) {
      if (ch === '{') {
        depth++;
        opened = true;
      } else if (ch === '}') depth--;
    }
    if (opened && depth <= 0) return i + 1;
    // laço de uma linha só, sem chaves (for (...) x();)
    if (!opened && i > i0 + 1) return i0 + 2;
  }
  return lines.length;
}

/** O laço que contém a linha `line` (1-based), olhando até 80 linhas acima. */
export function enclosingLoop(lines: string[], line: number, python: boolean): { inside: number | null; nearestEndedAt: { loop: number; end: number } | null } {
  let nearestEndedAt: { loop: number; end: number } | null = null;
  for (let j = line - 1; j >= Math.max(1, line - 80); j--) {
    const l = lines[j - 1] ?? '';
    if (!LOOP_HEAD.test(l)) continue;
    const end = blockEnd(lines, j, python);
    if (line <= end && line > j) return { inside: j, nearestEndedAt };
    if (!nearestEndedAt) nearestEndedAt = { loop: j, end };
  }
  return { inside: null, nearestEndedAt };
}

const ok = (motivo: string): Verificacao => ({ status: 'confirmado', motivo });
const soft = (motivo: string): Verificacao => ({ status: 'não confirmado', motivo });
const drop = (motivo: string): Verificacao => ({ status: 'não se aplica', motivo });

const CONFIRMERS: Record<string, Confirmer> = {
  'risk/query-in-loop': (d, _c, text) => {
    const lines = text.split('\n');
    const r = enclosingLoop(lines, d.line ?? 0, PY.test(d.file ?? ''));
    if (r.inside) return ok(`a consulta (linha ${d.line}) está dentro do corpo do laço da linha ${r.inside}`);
    if (r.nearestEndedAt) return drop(`o laço da linha ${r.nearestEndedAt.loop} termina na linha ${r.nearestEndedAt.end}, antes da consulta (linha ${d.line})`);
    return soft('não achei o laço em volta da consulta: confira se ela roda uma vez por item');
  },

  'risk/http-without-timeout': (d, _c, text) => {
    const lines = text.split('\n');
    const i = (d.line ?? 1) - 1;
    const call = lines.slice(i, i + 8).join('\n');
    if (/timeout|signal\s*:|AbortSignal/i.test(call)) return drop('a chamada define timeout nas linhas seguintes');
    const def = lines.findIndex((l) => /axios\.create\([^)]*timeout|axios\.defaults\.timeout|httpx\.(Async)?Client\([^)]*timeout|requests\.adapters|HTTPAdapter|DEFAULT_TIMEOUT|setDefaultTimeout|timeout\s*[:=]\s*\d/.test(l));
    if (def >= 0) return drop(`há timeout padrão configurado no arquivo (linha ${def + 1})`);
    return ok('nenhum timeout na chamada nem padrão no arquivo');
  },

  'risk/swallowed-exception': (d, _c, text) => {
    const lines = text.split('\n');
    const i = (d.line ?? 1) - 1;
    const python = PY.test(d.file ?? '');
    const end = blockEnd(lines, i + 1, python);
    const body = lines.slice(i + 1, python ? end : end - 1).map((l) => l.trim()).filter((l) => l && l !== '}' && !/^(#|\/\/)/.test(l));
    if (body.length === 0 || body.every((l) => /^(pass|continue|\.\.\.|\}\s*)$/.test(l))) return ok('o bloco do catch/except não faz nada (sem log, sem rethrow, sem retorno)');
    return drop(`o bloco do catch/except trata o erro: ${body[0]!.slice(0, 60)}`);
  },

  'auth/route-without-auth': (d, ctx, text) => {
    const markers = ctx.cfg.domain.authMarkers.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const authRe = new RegExp(`(${markers})`, 'i');
    const lines = text.split('\n');
    const before = lines.slice(0, (d.line ?? 1) - 1);
    const use = before.findIndex((l) => /\b(router|app|server)\.(use|all)\s*\(/.test(l) && authRe.test(l));
    if (use >= 0) return drop(`middleware de autenticação registrado no roteador (linha ${use + 1})`);
    if (/@UseGuards\(/.test(text)) return drop('o controller usa @UseGuards');
    // roteador montado em outro arquivo com autenticação: app.use('/x', auth, rotas)
    const stem = (d.file ?? '').split('/').pop()!.replace(/\.[^.]+$/, '');
    if (stem && stem !== 'index') {
      const res = git(ctx.cwd, ['grep', '-n', '-E', `\\.(use|register)\\s*\\(.*${stem.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}`, ctx.headRef, '--']);
      const hit = res.stdout.split('\n').find((l) => authRe.test(l));
      if (hit) {
        const [, file, line] = /^[^:]+:([^:]+):(\d+):/.exec(hit) ?? [];
        return drop(`o roteador é montado com autenticação em ${file}:${line}`);
      }
      // app.use(auth) global no arquivo que monta as rotas
      const mount = res.stdout.split('\n').filter(Boolean)[0];
      if (mount) {
        const file = /^[^:]+:([^:]+):/.exec(mount)?.[1];
        const appText = file ? showFile(ctx.cwd, ctx.headRef, file) ?? '' : '';
        const mountLine = Number(/^[^:]+:[^:]+:(\d+):/.exec(mount)?.[1] ?? 0);
        const globalAuth = appText.split('\n').slice(0, mountLine - 1).findIndex((l) => /\b(app|server)\.use\s*\(/.test(l) && authRe.test(l));
        if (globalAuth >= 0) return drop(`autenticação global registrada antes de montar as rotas (${file}:${globalAuth + 1})`);
      }
    }
    return ok('nenhum middleware de autenticação registrado na rota, no roteador nem onde ele é montado');
  },

  'coverage-gap/no-named-test': (d, ctx) => {
    if (!d.file || /arquivos de código alterados/.test(d.title)) return ok('resumo de vários arquivos: sem confirmação individual');
    const stem = d.file.split('/').pop()!.replace(/\.[^.]+$/, '');
    // procura import do módulo pelo caminho (app.views, ./services/pix, ../cobranca…)
    const mod = d.file.replace(/\.[^.]+$/, '').replace(/\//g, '.');
    const short = mod.split('.').slice(-2).join('.');
    // só nos arquivos de teste (pathspec): rápido mesmo em repositório grande
    const res = git(ctx.cwd, ['grep', '-l', '-E', `(from|import|require\\()[^\\n]*(${escape(short)}|${escape(stem)}['"\\s;)]|${escape(d.file.replace(/\.[^.]+$/, ''))})`, ctx.headRef, '--', ':(glob)**/test*/**', ':(glob)**/tests/**', ':(glob)**/__tests__/**', ':(glob)**/spec/**', ':(glob)**/*test*', ':(glob)**/*spec*']);
    const tests = res.stdout.split('\n').filter(Boolean).map((l) => l.slice(ctx.headRef.length + 1)).filter((p) => /(^|\/)(__tests__|tests?|spec)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb)$/i.test(p));
    if (tests.length) return drop(`há teste que importa o módulo: ${tests.slice(0, 2).join(', ')}`);
    return ok('nenhum arquivo de teste importa este módulo');
  },

  'sast/jwt-no-verify': (d) =>
    /verify_signature["']?\s*:\s*False|verify\s*=\s*False|["']none["']|ignoreExpiration\s*:\s*true/i.test(d.evidence ?? '')
      ? ok('a verificação da assinatura (ou da expiração) está desligada explicitamente')
      : soft('jwt.decode sem lista de algoritmos: confira se a assinatura é verificada (algorithms=[...] e a chave)'),

  'sast/hardcoded-password': (d) =>
    /(^|\/)(examples?|samples?|fixtures?|seeds?|mocks?|demo|docs?)\//i.test(d.file ?? '') ? drop('arquivo de exemplo, fixture ou documentação') : ok('valor literal em código de produção'),

  'sast/xss-raw-html': (d, _c, text) => {
    const lines = text.split('\n');
    const i = (d.line ?? 1) - 1;
    const around = lines.slice(Math.max(0, i - 5), i + 2).join('\n');
    if (/DOMPurify|sanitize|escape(Html)?\(|bleach\.clean|strip_tags/i.test(around)) return drop('o conteúdo é sanitizado perto dali');
    return ok('o HTML é inserido sem sanitizar');
  },
};

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HEURISTIC = new Set(['sast', 'risk', 'coverage-gap', 'auth']);
const LEVEL_UP: Record<string, 'medium' | 'high'> = { low: 'medium', medium: 'high' };

/**
 * Confirma os rascunhos heurísticos (regras do próprio safemerge). Ferramentas externas (semgrep, gitleaks)
 * já confirmam do jeito delas e passam sem mudança.
 */
export function confirmDrafts(drafts: FindingDraft[], ctx: ConfirmContext): { kept: FindingDraft[]; discarded: FindingDraft[] } {
  const kept: FindingDraft[] = [];
  const discarded: FindingDraft[] = [];
  const cache = new Map<string, string>();
  const textOf = (file: string) => {
    if (!cache.has(file)) cache.set(file, showFile(ctx.cwd, ctx.headRef, file) ?? '');
    return cache.get(file)!;
  };
  for (const d of drafts) {
    if (!HEURISTIC.has(d.category) || d.source !== 'safemerge') {
      kept.push(d);
      continue;
    }
    const confirmer = CONFIRMERS[`${d.category}/${d.rule}`];
    const v: Verificacao = confirmer && d.file ? confirmer(d, ctx, textOf(d.file)) : { status: 'confirmado', motivo: 'padrão direto na linha (a regra não precisa de confirmação no contexto)' };
    if (v.status === 'não se aplica') discarded.push({ ...d, verificacao: v });
    // confirmado no código: risco sobe um nível de confiança; falta de teste é cobertura, continua observação
    else if (v.status === 'confirmado' && confirmer && d.category !== 'coverage-gap') kept.push({ ...d, confidence: LEVEL_UP[d.confidence] ?? d.confidence, verificacao: v });
    else kept.push({ ...d, verificacao: v });
  }
  return { kept, discarded };
}
