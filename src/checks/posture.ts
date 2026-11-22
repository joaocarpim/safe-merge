import { posix } from 'node:path';
import { findLine, listTree, showFile } from '../diff.js';
import type { FindingDraft } from '../findings.js';
import { git } from '../git.js';
import type { Check, CheckContext, CheckOutput } from './types.js';

/**
 * Segurança do projeto: recomendações a partir do que o projeto usa (Django, DRF, Express, pagamentos,
 * webhooks, Docker, CI), olhando o projeto inteiro na versão da branch, não só o que ela mudou.
 * Ficam FORA do veredito do merge (são do projeto, não da branch): severidade "info" com a urgência
 * explícita. Cada recomendação traz a evidência e como aplicar sem quebrar o que já funciona.
 */

type Urgency = 'crítica' | 'alta' | 'média' | 'baixa';

const DEV_SETTINGS = /(^|\/)(settings[/_.-]?(dev|local|test|development)|local_settings|settings_test)[^/]*\.py$|(^|\/)(dev|local|test)\.py$/;

export const postureCheck: Check = {
  id: 'posture',
  label: 'Segurança do projeto (recomendações por urgência, fora do veredito)',
  run(ctx: CheckContext): CheckOutput {
    const rev = ctx.headRef;
    const tree = listTree(ctx.cwd, rev);
    const has = (re: RegExp) => tree.some((p) => re.test(p));
    const read = (p: string) => showFile(ctx.cwd, rev, p) ?? '';
    const findings: FindingDraft[] = [];
    const add = (rule: string, urgency: Urgency, title: string, risk: string, fix: string, file: string | null, text: string | null, needle?: string) => {
      const line = file && text && needle ? findLine(text, needle) : file ? 1 : null;
      findings.push({
        category: 'posture',
        rule,
        title,
        message: risk,
        fix,
        urgency,
        severity: 'info',
        confidence: 'medium',
        file,
        line,
        evidence: file && text && line ? (text.split('\n')[line - 1] ?? '').trim().slice(0, 160) || `${file}` : file,
        source: 'safemerge',
      });
    };
    const stack: string[] = [];

    // ── Django / DRF ────────────────────────────────────────────────────────────────────────────
    const settingsFiles = tree.filter((p) => /(^|\/)settings(\/[^/]+)?\.py$|(^|\/)settings[^/]*\.py$/.test(p) && !DEV_SETTINGS.test(p));
    if (has(/(^|\/)manage\.py$/) || settingsFiles.length) {
      stack.push('Django');
      const all = settingsFiles.map((p) => ({ p, t: read(p) }));
      const joined = all.map((x) => x.t).join('\n');
      const find = (re: RegExp) => all.find((x) => re.test(x.t));
      const debug = find(/^\s*DEBUG\s*=\s*True\b/m);
      if (debug) add('django-debug', 'alta', 'DEBUG = True nas configurações de produção', 'Com DEBUG ligado, qualquer erro mostra código, variáveis e configurações para quem acessar.', 'DEBUG = os.environ.get("DEBUG", "false").lower() == "true": continua ligado onde você definir a variável (seu computador) e desligado por padrão.', debug.p, debug.t, 'DEBUG');
      const key = find(/^\s*SECRET_KEY\s*=\s*["'][^"']{8,}["']/m);
      if (key) add('django-secret-key', 'crítica', 'SECRET_KEY fixa no código', 'Quem tem a SECRET_KEY assina sessões e links de redefinição de senha do sistema.', 'SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]; gere uma nova (a atual está no histórico do git) e configure nos ambientes. Usuários precisarão logar de novo.', key.p, key.t, 'SECRET_KEY');
      const hosts = find(/^\s*ALLOWED_HOSTS\s*=\s*\[\s*["']\*["']/m);
      if (hosts) add('django-allowed-hosts', 'média', "ALLOWED_HOSTS = ['*']", 'Aceitar qualquer Host permite envenenar links de redefinição de senha e cache.', 'ALLOWED_HOSTS = os.environ.get("ALLOWED_HOSTS", "localhost").split(","): liste os domínios de cada ambiente.', hosts.p, hosts.t, 'ALLOWED_HOSTS');
      const missingSecure = ['SECURE_SSL_REDIRECT', 'SESSION_COOKIE_SECURE', 'CSRF_COOKIE_SECURE', 'SECURE_HSTS_SECONDS'].filter((k) => !new RegExp(`\\b${k}\\b`).test(joined));
      if (all.length && missingSecure.length) add('django-https-settings', 'média', `Configurações de HTTPS ausentes: ${missingSecure.join(', ')}`, 'Sem elas, cookies de sessão podem trafegar sem HTTPS e o navegador não é obrigado a usar HTTPS.', `No settings de produção: ${missingSecure.map((k) => (k === 'SECURE_HSTS_SECONDS' ? `${k} = 3600 (suba aos poucos até 31536000)` : `${k} = True`)).join('; ')}. Em desenvolvimento, deixe desligado para não quebrar o localhost.`, all[0]!.p, null);
      if (/rest_framework/.test(joined)) {
        stack.push('DRF');
        const perm = /DEFAULT_PERMISSION_CLASSES[\s\S]{0,200}?AllowAny/.test(joined) ? 'AllowAny' : /DEFAULT_PERMISSION_CLASSES/.test(joined) ? null : 'ausente';
        if (perm) {
          const at = find(/REST_FRAMEWORK|rest_framework/);
          add('drf-default-permission', 'alta', perm === 'AllowAny' ? 'DRF libera tudo por padrão (AllowAny)' : 'DRF sem permissão padrão definida', 'Toda view nova nasce pública: basta esquecer o permission_classes para expor dados.', 'REST_FRAMEWORK["DEFAULT_PERMISSION_CLASSES"] = ["rest_framework.permissions.IsAuthenticated"] e marque as views públicas (login, health, webhooks) com permission_classes = [AllowAny]. Rode os testes: views que dependiam do padrão aberto vão aparecer.', at?.p ?? null, at?.t ?? null, 'REST_FRAMEWORK');
        }
        if (!/DEFAULT_THROTTLE_CLASSES|throttle_classes/.test(joined)) {
          const at = find(/REST_FRAMEWORK/);
          add('drf-throttling', 'média', 'Sem limite de tentativas na API (throttling)', 'Login, código por SMS/e-mail e redefinição de senha ficam abertos a força bruta.', 'Comece só nas views sensíveis: throttle_classes = [ScopedRateThrottle] com throttle_scope = "login" e REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {"login": "10/min"}. O resto da API não muda.', at?.p ?? null, at?.t ?? null, 'REST_FRAMEWORK');
        }
      }
      const cors = find(/CORS_ALLOW_ALL_ORIGINS\s*=\s*True|CORS_ORIGIN_ALLOW_ALL\s*=\s*True/);
      if (cors) add('django-cors-all', 'média', 'CORS aberto para qualquer origem', 'Qualquer site chama a sua API com as credenciais de quem está logado.', 'CORS_ALLOWED_ORIGINS = os.environ["CORS_ALLOWED_ORIGINS"].split(","): o seu front continua funcionando.', cors.p, cors.t, 'CORS_');
    }

    // ── Node / Express / Nest ───────────────────────────────────────────────────────────────────
    const pkgPath = tree.find((p) => p === 'package.json') ?? null;
    if (pkgPath) {
      let deps: Record<string, string> = {};
      try {
        const pkg = JSON.parse(read(pkgPath)) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
        deps = { ...pkg.dependencies };
      } catch {
        /* package.json inválido */
      }
      const server = ['express', 'fastify', '@nestjs/core', 'koa'].find((d) => d in deps);
      if (server) {
        stack.push(server);
        if (server === 'express' && !('helmet' in deps)) add('express-helmet', 'média', 'Express sem cabeçalhos de segurança (helmet)', 'Sem eles, o navegador não recebe proteções básicas contra clickjacking, sniffing e XSS.', 'npm install helmet e app.use(helmet()) antes das rotas. Se o front carrega scripts de outros domínios, ajuste o contentSecurityPolicy em vez de desligar.', pkgPath, null);
        if (!['express-rate-limit', 'rate-limiter-flexible', '@nestjs/throttler', '@fastify/rate-limit', 'koa-ratelimit'].some((d) => d in deps)) add('node-rate-limit', 'média', 'Sem limite de tentativas (rate limit)', 'Login, recuperação de senha e códigos ficam abertos a força bruta.', 'Aplique só nas rotas sensíveis primeiro (ex.: express-rate-limit em /login e /auth/*, 10 por minuto por IP). O resto da API não muda.', pkgPath, null);
      }
      const locks = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock'];
      if (!tree.some((p) => locks.includes(p))) add('no-lockfile', 'baixa', 'package.json sem lockfile', 'Cada instalação pode trazer versões diferentes (inclusive uma versão maliciosa publicada depois).', 'Rode npm install uma vez e commite o package-lock.json; no CI use npm ci.', pkgPath, null);
    }

    // ── Repositório, CI e Docker ─────────────────────────────────────────────────────────────────
    const usesEnv = has(/(^|\/)\.env\.(example|sample|template)$/);
    const gitignore = read('.gitignore');
    if (usesEnv && !/^\s*\/?\.env(\s|$|\*)/m.test(gitignore)) add('env-not-ignored', 'alta', '.env não está no .gitignore', 'Um git add . coloca as credenciais reais no repositório (e no histórico, para sempre).', 'Acrescente .env (e .env.*, mantendo !.env.example) ao .gitignore. Não muda nada no funcionamento.', tree.includes('.gitignore') ? '.gitignore' : null, null);
    if (has(/^\.github\/workflows\//) && !has(/^\.github\/dependabot\.ya?ml$|(^|\/)renovate\.json5?$|^\.renovaterc/)) add('no-dependency-updates', 'baixa', 'Sem atualização automática de dependências', 'Correções de segurança das bibliotecas só entram quando alguém lembra de atualizar.', 'Crie .github/dependabot.yml (ou renovate.json) com atualização semanal: ele só abre PRs, você decide o que mergear.', null, null);
    for (const wf of tree.filter((p) => /^\.github\/workflows\/.+\.ya?ml$/.test(p))) {
      const t = read(wf);
      if (!/^permissions\s*:/m.test(t)) add('workflow-permissions', 'média', `Workflow sem permissions: ${posix.basename(wf)}`, 'Sem "permissions:", o token do Actions pode ter escrita no repositório: um passo comprometido altera código ou releases.', 'No topo do workflow: permissions: { contents: read }, e dê escrita só no job que precisar.', wf, t, 'on:');
    }
    for (const df of tree.filter((p) => /(^|\/)Dockerfile[^/]*$/.test(p))) {
      const t = read(df);
      if (!/^\s*USER\s+(?!root\b)\S+/m.test(t)) add('docker-root', 'média', `Container roda como root: ${df}`, 'Se a aplicação for invadida, o atacante já é root dentro do container.', 'No fim do Dockerfile: RUN useradd -m app && chown -R app /app e USER app. Teste se a aplicação não grava fora da pasta dela.', df, t, 'FROM');
      if (/^\s*FROM\s+[^\s:@]+(:latest)?\s*$/m.test(t)) add('docker-latest', 'baixa', `Imagem base sem versão fixa: ${df}`, 'A imagem muda sozinha a cada build: um build pode quebrar ou trazer uma versão com problema.', 'Fixe a versão (ex.: python:3.12-slim) e atualize de propósito, pelo dependabot.', df, t, 'FROM');
    }

    // ── Previsões pelo domínio: pagamento e webhooks ───────────────────────────────────────────
    const grep = (pattern: string) => git(ctx.cwd, ['grep', '-l', '-i', '-E', pattern, rev, '--']).stdout.split('\n').filter(Boolean).map((l) => l.slice(rev.length + 1));
    const payment = grep('mercadopago|mercado_pago|pix|stripe|asaas|pagseguro|gerencianet|efi(bank|pay)');
    if (payment.length) stack.push('pagamentos');
    for (const f of grep('webhook').filter((p) => /\.(py|m?[jt]s)$/.test(p) && !/(^|\/)(tests?|__tests__)\/|\.test\.|_test\./.test(p)).slice(0, 10)) {
      const t = read(f);
      if (!/signature|hmac|x-hub-signature|constructEvent|x-signature|verify_signature|compare_digest|timingSafeEqual/i.test(t)) {
        add('webhook-signature', payment.length ? 'alta' : 'média', `Webhook sem conferir assinatura: ${posix.basename(f)}`, 'Qualquer um pode chamar o webhook e se passar pelo provedor (ex.: marcar um pagamento como pago).', 'Confira a assinatura que o provedor manda no cabeçalho (HMAC com o segredo do webhook, comparando com hmac.compare_digest / crypto.timingSafeEqual) antes de processar. Requisições legítimas continuam passando.', f, t, 'webhook');
      }
    }

    const reason = `${stack.length ? `detectado: ${[...new Set(stack)].join(', ')}` : 'nenhum framework reconhecido'}; ${findings.length} recomendação(ões) (fora do veredito do merge)`;
    return { coverage: { check: this.id, label: this.label, status: 'ran', reason }, findings };
  },
};
