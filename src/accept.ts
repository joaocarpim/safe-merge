import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding } from './findings.js';

/**
 * Aceites do time: achados que o time decidiu conviver, com motivo e prazo. O achado aceito não some: vai
 * para "aceitos pelo time" (fora do veredito), com o motivo, o prazo e quem aceitou. Vencido o prazo, volta a
 * contar, com "aceite vencido em <data>". Segredo e conflito de merge não podem ser aceitos.
 * O safemerge só lê as regras (de .safemerge/aceitos.json ou de "aceitos" na configuração); nunca as escreve.
 */

export interface AcceptRule {
  /** Id estável do achado (SM-xxxxxxxx). */
  id?: string;
  /** Regra (`categoria/regra` ou só `regra`), junto com `caminho`. */
  regra?: string;
  /** Glob do arquivo (`src/legado/**`, `*.py`); sem ele, a regra vale para todos os arquivos. */
  caminho?: string;
  motivo: string;
  /** Último dia em que o aceite vale (AAAA-MM-DD). */
  ate: string;
  quem?: string;
}

export interface Aceite {
  motivo: string;
  ate: string;
  quem?: string;
  /** Como casou: pelo id ou pela regra + caminho. */
  por: 'id' | 'regra';
  vencido: boolean;
}

export const ACCEPT_FILE = '.safemerge/aceitos.json';
/** O que nunca pode ser aceito: segredo exposto precisa ser trocado; conflito precisa ser resolvido. */
const NOT_ACCEPTABLE = new Set(['secret']);

const fail = (msg: string): never => {
  throw new Error(`aceite inválido: ${msg}`);
};

/** Confere e normaliza as regras (motivo e prazo obrigatórios; nada de segredo ou conflito). */
export function validateRules(raw: unknown, source: string): AcceptRule[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { aceitos?: unknown }).aceitos) ? (raw as { aceitos: unknown[] }).aceitos : null;
  if (list === null) return fail(`${source} precisa ser uma lista de aceites (ou { "aceitos": [...] })`);
  return list.map((r, i) => {
    const where = `${source}, item ${i + 1}`;
    if (!r || typeof r !== 'object') return fail(`${where}: cada aceite é um objeto`);
    const x = r as Record<string, unknown>;
    const str = (k: string) => (typeof x[k] === 'string' && (x[k] as string).trim() ? (x[k] as string).trim() : undefined);
    const id = str('id');
    const regra = str('regra');
    const caminho = str('caminho');
    const motivo = str('motivo');
    const ate = str('ate');
    const quem = str('quem');
    if (!id && !regra) fail(`${where}: diga o "id" do achado (SM-xxxxxxxx) ou a "regra" (com "caminho")`);
    if (!motivo) fail(`${where}: "motivo" é obrigatório (por que o time aceita conviver com isso)`);
    if (!ate) fail(`${where}: "ate" é obrigatório (último dia do aceite, AAAA-MM-DD)`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ate!) || Number.isNaN(Date.parse(`${ate}T00:00:00Z`))) fail(`${where}: "ate" precisa ser uma data AAAA-MM-DD (veio "${ate}")`);
    if (id && !/^SM-[0-9a-f]{8}$/.test(id)) fail(`${where}: "id" precisa ser do tipo SM-xxxxxxxx (conflito de merge não pode ser aceito)`);
    if (regra) {
      const cat = regra.includes('/') ? regra.split('/')[0]! : regra;
      if (NOT_ACCEPTABLE.has(cat) || /^(secret|segredo)/i.test(regra)) fail(`${where}: segredo não pode ser aceito; troque o segredo e remova-o do histórico`);
      if (/^(merge|conflit)/i.test(regra)) fail(`${where}: conflito de merge não pode ser aceito; ele precisa ser resolvido`);
    }
    return { ...(id ? { id } : {}), ...(regra ? { regra } : {}), ...(caminho ? { caminho } : {}), motivo: motivo!, ate: ate!, ...(quem ? { quem } : {}) };
  });
}

/** Regras do arquivo .safemerge/aceitos.json e de "aceitos" na configuração. */
export function loadAcceptRules(repoDir: string, fromConfig: unknown): AcceptRule[] {
  const out: AcceptRule[] = [];
  if (Array.isArray(fromConfig) && fromConfig.length) out.push(...validateRules(fromConfig, 'configuração ("aceitos")'));
  const file = join(repoDir, ACCEPT_FILE);
  if (existsSync(file)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      fail(`${ACCEPT_FILE} não é JSON válido: ${(err as Error).message}`);
    }
    out.push(...validateRules(parsed, ACCEPT_FILE));
  }
  return out;
}

/** Glob simples: `**` atravessa pastas, `*` e `?` não; sem barra, casa com o nome do arquivo em qualquer pasta. */
export function globToRegExp(glob: string): RegExp {
  const g = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i]!;
    if (ch === '*' && g[i + 1] === '*') {
      i++;
      if (g[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else re += '.*';
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(g.includes('/') ? `^${re}$` : `(?:^|/)${re}$`);
}

function matches(rule: AcceptRule, f: Finding): 'id' | 'regra' | null {
  if (rule.id) return rule.id === f.id ? 'id' : null;
  if (!rule.regra) return null;
  const sameRule = rule.regra.includes('/') ? rule.regra === `${f.category}/${f.rule}` : rule.regra === f.rule;
  if (!sameRule) return null;
  if (rule.caminho) return f.file && globToRegExp(rule.caminho).test(f.file.replace(/\\/g, '/')) ? 'regra' : null;
  return 'regra';
}

/**
 * Separa os achados aceitos (fora do veredito) dos que continuam. Aceite vencido: o achado continua,
 * marcado com `aceite.vencido`. Segredo casado por id: erro (não pode ser aceito).
 * `today` em AAAA-MM-DD; o aceite vale até o fim do dia `ate`.
 */
export function applyAccepted(findings: Finding[], rules: AcceptRule[], today: string): { kept: Finding[]; accepted: Finding[] } {
  if (rules.length === 0) return { kept: findings, accepted: [] };
  const kept: Finding[] = [];
  const accepted: Finding[] = [];
  for (const f of findings) {
    let hit: { rule: AcceptRule; por: 'id' | 'regra' } | null = null;
    for (const rule of rules) {
      const por = matches(rule, f);
      if (por) {
        hit = { rule, por };
        break;
      }
    }
    if (!hit) {
      kept.push(f);
      continue;
    }
    if (NOT_ACCEPTABLE.has(f.category)) fail(`${f.id} (${f.title}) é um segredo e não pode ser aceito; troque o segredo e remova a regra de aceite`);
    const aceite: Aceite = { motivo: hit.rule.motivo, ate: hit.rule.ate, ...(hit.rule.quem ? { quem: hit.rule.quem } : {}), por: hit.por, vencido: today > hit.rule.ate };
    if (aceite.vencido) kept.push({ ...f, aceite });
    else accepted.push({ ...f, aceite });
  }
  return { kept, accepted };
}

/** Texto do bloco que o comando `safemerge aceitar` imprime para o time colar (o safemerge não escreve). */
export function acceptSnippet(rule: AcceptRule): string {
  return JSON.stringify(rule, null, 2);
}
