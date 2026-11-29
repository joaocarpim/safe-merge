/**
 * "/safemerge" num comentário do PR: decide, sem IA e sem escrever nada, se a análise roda.
 *
 * - `/safemerge`: analisa agora. `/safemerge sempre`: analisa agora e a cada push. `/safemerge parar`: desliga o
 *   "sempre". O comando vale só no começo de uma linha (citação com ">" não conta).
 * - Quem pode: acesso de escrita (OWNER, MEMBER, COLLABORATOR). Em PR de fork, só mantenedores (OWNER, MEMBER), e
 *   os testes não rodam (o código do fork nunca é executado).
 * - "sempre" não é guardado em lugar nenhum: a cada push o safemerge relê os comentários do PR (só leitura) e vale
 *   o último `/safemerge sempre` ou `/safemerge parar` de quem pode.
 * - A resposta vai só para o resumo do job: o safemerge não reage, não comenta e não põe label.
 */

export type PrCommand = 'analisar' | 'sempre' | 'parar';

const WRITE = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const MAINTAINER = new Set(['OWNER', 'MEMBER']);

/** O comando de um comentário (null se não houver). */
export function parseCommand(body: string | null | undefined): PrCommand | null {
  for (const raw of (body ?? '').split(/\r?\n/)) {
    const m = /^\/safemerge(?:\s+(\S+))?\s*$/i.exec(raw.trim());
    if (!m || raw.trimStart().startsWith('>')) continue;
    const arg = (m[1] ?? '').toLowerCase();
    if (arg === '') return 'analisar';
    if (arg === 'sempre') return 'sempre';
    if (arg === 'parar' || arg === 'nunca') return 'parar';
  }
  return null;
}

/** Quem comentou pode disparar a análise? Em PR de fork, só mantenedores. */
export function canTrigger(association: string | null | undefined, fork: boolean): { ok: boolean; reason: string } {
  const a = (association ?? 'NONE').toUpperCase();
  if (fork) return MAINTAINER.has(a) ? { ok: true, reason: `mantenedor (${a}) em PR de fork` } : { ok: false, reason: `PR de fork: só mantenedores (OWNER, MEMBER) disparam; quem comentou é ${a}` };
  return WRITE.has(a) ? { ok: true, reason: `acesso de escrita (${a})` } : { ok: false, reason: `só quem tem acesso de escrita (OWNER, MEMBER, COLLABORATOR) dispara; quem comentou é ${a}` };
}

export interface PrCommandDecision {
  run: boolean;
  reason: string;
  mode: 'comando' | 'sempre' | '';
  pr: number | null;
  head: string;
  base: string;
  fork: boolean;
  /** Rodar os testes? Nunca em PR de fork. */
  tests: boolean;
}

interface PrInfo {
  number?: number;
  head?: { ref?: string; repo?: { full_name?: string } | null };
  base?: { ref?: string; repo?: { full_name?: string } };
}
interface CommentInfo {
  body?: string;
  author_association?: string;
  user?: { login?: string } | string;
}

const isFork = (pr: PrInfo): boolean => !pr.head?.repo?.full_name || pr.head.repo.full_name !== pr.base?.repo?.full_name;
const login = (c: CommentInfo): string => (typeof c.user === 'string' ? c.user : c.user?.login) ?? 'alguém';

/**
 * Decide a partir do evento do GitHub Actions (o JSON de GITHUB_EVENT_PATH), do PR (para issue_comment, lido com
 * GET) e dos comentários do PR (para pull_request, lidos com GET).
 */
export function decidePrCommand(input: { eventName: string; event: Record<string, unknown>; pr?: PrInfo | null; comments?: CommentInfo[] }): PrCommandDecision {
  const none = (reason: string, extra: Partial<PrCommandDecision> = {}): PrCommandDecision => ({ run: false, reason, mode: '', pr: null, head: '', base: '', fork: false, tests: false, ...extra });
  const prFields = (pr: PrInfo) => ({ pr: pr.number ?? null, head: pr.head?.ref ?? '', base: pr.base?.ref ?? '', fork: isFork(pr) });

  if (input.eventName === 'issue_comment') {
    const ev = input.event as { action?: string; issue?: { number?: number; pull_request?: unknown }; comment?: CommentInfo };
    if (ev.action && ev.action !== 'created') return none('só comentários novos disparam (editado ou apagado não conta)');
    if (!ev.issue?.pull_request) return none('o comentário não é de um PR');
    const cmd = parseCommand(ev.comment?.body);
    if (!cmd) return none('o comentário não tem /safemerge no começo de uma linha');
    if (!input.pr) return none('não consegui ler o PR (gh api, só leitura)');
    const f = prFields({ number: ev.issue.number, ...input.pr });
    const who = canTrigger(ev.comment?.author_association, f.fork);
    if (!who.ok) return none(`${login(ev.comment!)}: ${who.reason}`, f);
    if (cmd === 'parar') return none(`${login(ev.comment!)} desligou a análise a cada push (/safemerge parar)`, f);
    return { run: true, reason: `${login(ev.comment!)} pediu ${cmd === 'sempre' ? '/safemerge sempre (agora e a cada push)' : '/safemerge'}: ${who.reason}${f.fork ? '; sem testes (código de fork não roda)' : ''}`, mode: cmd === 'sempre' ? 'sempre' : 'comando', ...f, tests: !f.fork };
  }

  if (input.eventName === 'pull_request') {
    const pr = (input.event as { pull_request?: PrInfo }).pull_request;
    if (!pr) return none('evento pull_request sem o PR');
    const f = prFields(pr);
    // vale o último "sempre"/"parar" de quem pode disparar
    let last: { cmd: PrCommand; who: string } | null = null;
    for (const c of input.comments ?? []) {
      const cmd = parseCommand(c.body);
      if ((cmd === 'sempre' || cmd === 'parar') && canTrigger(c.author_association, f.fork).ok) last = { cmd, who: login(c) };
    }
    if (last?.cmd !== 'sempre') return none(last ? `análise a cada push desligada por ${last.who} (/safemerge parar)` : 'ninguém pediu /safemerge sempre neste PR; comente /safemerge para analisar agora', f);
    return { run: true, reason: `${last.who} pediu /safemerge sempre neste PR${f.fork ? '; sem testes (código de fork não roda)' : ''}`, mode: 'sempre', ...f, tests: !f.fork };
  }

  return none(`evento ${input.eventName} não é issue_comment nem pull_request`);
}

/** Linhas chave=valor para $GITHUB_OUTPUT (sem quebra de linha nos valores: nada injeta outra saída). */
export function decisionOutputs(d: PrCommandDecision): string {
  const clean = (v: unknown) => String(v).replace(/[\r\n]+/g, ' ');
  return `${Object.entries({ run: d.run, mode: d.mode, pr: d.pr ?? '', head: d.head, base: d.base, fork: d.fork, tests: d.tests, reason: d.reason })
    .map(([k, v]) => `${k}=${clean(v)}`)
    .join('\n')}\n`;
}

/** Comentários lidos com `gh api --paginate --jq '.[]'` (um JSON por linha) ou uma lista JSON. */
export function parseComments(text: string): CommentInfo[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith('[')) return JSON.parse(t) as CommentInfo[];
  return t.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as CommentInfo);
}
