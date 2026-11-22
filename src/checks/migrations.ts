import { posix } from 'node:path';
import { compileRegexes } from '../config.js';
import { addedFiles, listTree, showFile } from '../diff.js';
import type { FindingDraft } from '../findings.js';
import { isAncestor, mergeBase } from '../git.js';
import type { Check, CheckContext, CheckOutput } from './types.js';

export interface Migration {
  path: string;
  dir: string;
  name: string;
  /** Número/carimbo de ordem, como texto (pode ter 14 dígitos). */
  seq: string;
}

/** Reconhece `001_x.sql`, `20261120103000_x.ts`, `V12__x.sql` (Flyway) e pastas `20261120_x/migration.sql` (Prisma). */
export function parseMigration(path: string): Migration | null {
  const dir = posix.dirname(path);
  const name = posix.basename(path);
  let m = name.match(/^V?(\d+)[_.-]/);
  if (m) return { path, dir, name, seq: m[1]! };
  // Prisma: prisma/migrations/20261120_nome/migration.sql → a ordem está no nome da pasta
  const parent = posix.basename(dir);
  m = parent.match(/^(\d+)[_.-]/);
  if (m) return { path, dir: posix.dirname(dir), name: parent, seq: m[1]! };
  return null;
}

/**
 * De qual migração esta depende (o "pai" no grafo). Django: `dependencies = [('app', '0014_x')]` do mesmo app;
 * Alembic: `down_revision = 'abc123'`. Chave comparável entre branches; vazio se não deu para ler.
 */
export function migrationParents(path: string, text: string | null): Array<{ key: string; label: string; tool: 'django' | 'alembic' }> {
  if (!text) return [];
  const out: Array<{ key: string; label: string; tool: 'django' | 'alembic' }> = [];
  const deps = /dependencies\s*=\s*\[([\s\S]*?)\]/.exec(text)?.[1];
  if (deps && /\.py$/.test(path)) {
    // app do arquivo: <app>/migrations/0016_x.py
    const app = posix.basename(posix.dirname(posix.dirname(path)));
    for (const m of deps.matchAll(/\(\s*['"](\w+)['"]\s*,\s*['"](\w+)['"]\s*\)/g)) {
      if (m[1] === app) out.push({ key: `django:${app}:${m[2]}`, label: `${app}.${m[2]}`, tool: 'django' });
    }
  }
  const down = /^\s*down_revision\s*(?::[^=]+)?=\s*['"]([\w-]+)['"]/m.exec(text)?.[1];
  if (down) out.push({ key: `alembic:${down}`, label: down, tool: 'alembic' });
  return out;
}

export function compareSeq(a: string, b: string): number {
  const x = a.replace(/^0+/, '') || '0';
  const y = b.replace(/^0+/, '') || '0';
  return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0);
}

/** Todas as migrações que existem no destino. */
function existingInTarget(ctx: CheckContext): Migration[] {
  const patterns = compileRegexes(ctx.cfg.migrations.paths);
  return listTree(ctx.cwd, ctx.target.ref)
    .filter((p) => patterns.some((re) => re.test(p)))
    .map(parseMigration)
    .filter((m): m is Migration => m !== null);
}

function migrationsAdded(ctx: CheckContext, from: string, to: string): Migration[] {
  const patterns = compileRegexes(ctx.cfg.migrations.paths);
  return addedFiles(ctx.cwd, from, to)
    .filter((p) => patterns.some((re) => re.test(p)))
    .map(parseMigration)
    .filter((m): m is Migration => m !== null);
}

/**
 * Migrações novas da branch contra as do destino e as de outras branches abertas:
 * mesmo número com nome diferente (as duas não convivem) e número anterior a uma que já entrou no destino.
 */
export const migrationsCheck: Check = {
  id: 'migrations',
  label: 'Migrações de banco conflitantes',
  run(ctx: CheckContext): CheckOutput {
    const ours = migrationsAdded(ctx, ctx.mergeBase, ctx.headRef);
    if (ours.length === 0) {
      return { coverage: { check: this.id, label: this.label, status: 'skipped', reason: 'nenhuma migração nova nesta branch' }, findings: [] };
    }
    const findings: FindingDraft[] = [];
    const branches = [ctx.target, ...ctx.others.filter((o) => o.name !== ctx.target.name)];
    for (const other of branches) {
      if (isAncestor(ctx.cwd, other.ref, ctx.headRef)) continue; // já está na sua branch
      const mb = mergeBase(ctx.cwd, ctx.headRef, other.ref);
      if (!mb) continue;
      const theirs = migrationsAdded(ctx, mb, other.ref);
      const isTarget = other.name === ctx.target.name;
      for (const m of ours) {
        const sameDir = theirs.filter((t) => t.dir === m.dir);
        const clash = sameDir.find((t) => compareSeq(t.seq, m.seq) === 0 && t.name !== m.name);
        // duas migrações novas que partem da mesma (números diferentes, mesmo pai): o grafo fica com duas pontas
        const ourParents = migrationParents(m.path, showFile(ctx.cwd, ctx.headRef, m.path));
        const sibling = !clash && ourParents.length > 0
          ? sameDir.filter((t) => t.name !== m.name).map((t) => ({ t, shared: migrationParents(t.path, showFile(ctx.cwd, other.ref, t.path)).find((pp) => ourParents.some((o) => o.key === pp.key)) })).find((x) => x.shared)
          : undefined;
        if (sibling?.shared) {
          const django = sibling.shared.tool === 'django';
          const app = sibling.shared.label.split('.')[0];
          findings.push({
            category: 'migration',
            rule: django ? 'parallel-leaf' : 'multiple-heads',
            title: django ? 'Duas migrações partem da mesma (o Django não migra)' : 'Duas migrações com o mesmo down_revision (duas heads no Alembic)',
            message: django
              ? `${m.name} (sua branch) e ${sibling.t.name} (${other.name}) dependem as duas de ${sibling.shared.label}. Com as duas no projeto, o Django encontra duas migrações finais e se recusa a migrar. Quem mergear por segundo roda "python manage.py makemigrations ${app} --merge" (cria a migração que junta as duas) e commita.`
              : `${m.name} (sua branch) e ${sibling.t.name} (${other.name}) têm o mesmo down_revision (${sibling.shared.label}). Com as duas, o Alembic fica com duas heads e o "alembic upgrade head" falha. Quem mergear por segundo roda "alembic merge heads" e commita.`,
            severity: isTarget ? 'high' : 'medium',
            confidence: 'high',
            file: m.path,
            line: 1,
            evidence: `${m.path} e ${sibling.t.path} em ${other.name} dependem de ${sibling.shared.label}`,
            source: 'safemerge',
          });
          continue;
        }
        if (clash) {
          findings.push({
            category: 'migration',
            rule: 'duplicate-number',
            title: 'Duas migrações com o mesmo número',
            message: `${m.name} (sua branch) e ${clash.name} (${other.name}) usam o número ${m.seq} em ${m.dir}. Depois do merge, uma das duas não roda ou roda na ordem errada: renumere a sua.`,
            severity: isTarget ? 'high' : 'medium',
            confidence: 'high',
            file: m.path,
            line: 1,
            evidence: `${m.path} × ${clash.path} em ${other.name}`,
            source: 'safemerge',
          });
          continue;
        }
        if (!isTarget) continue;
        // migração que já existia no destino antes da branch nascer, com número maior que a nova
        const existing = existingInTarget(ctx).filter((t) => t.dir === m.dir && compareSeq(t.seq, m.seq) > 0 && !ours.some((o) => o.path === t.path));
        const newestExisting = existing.sort((a, b) => compareSeq(b.seq, a.seq))[0];
        if (newestExisting && !sameDir.some((t) => compareSeq(t.seq, m.seq) > 0)) {
          findings.push({
            category: 'migration',
            rule: 'older-than-existing',
            title: 'Migração nova com número menor que uma já aplicada',
            message: `${m.name} tem número menor que ${newestExisting.name}, que já está em ${other.name}. Em produção, a ${newestExisting.name} provavelmente já rodou: ferramentas como Flyway recusam migração "do passado" e outras rodam fora de ordem. Gere de novo com um número atual.`,
            severity: 'medium',
            confidence: 'high',
            file: m.path,
            line: 1,
            evidence: `${m.seq} < ${newestExisting.seq} (${newestExisting.path} em ${other.name})`,
            source: 'safemerge',
          });
          continue;
        }
        const newer = sameDir.filter((t) => compareSeq(t.seq, m.seq) > 0).sort((a, b) => compareSeq(b.seq, a.seq))[0];
        if (newer) {
          findings.push({
            category: 'migration',
            rule: 'out-of-order',
            title: 'Migração fora de ordem',
            message: `${m.name} tem número menor que ${newer.name}, que já entrou em ${other.name}. Ferramentas que rodam só "as mais novas que a última aplicada" vão pular a sua: gere de novo com um número atual.`,
            severity: 'medium',
            confidence: 'high',
            file: m.path,
            line: 1,
            evidence: `${m.seq} < ${newer.seq} (${newer.path} em ${other.name})`,
            source: 'safemerge',
          });
        }
      }
    }
    return { coverage: { check: this.id, label: this.label, status: 'ran', reason: `${ours.length} migração(ões) nova(s) comparada(s) com ${branches.length} branch(es)` }, findings };
  },
};
