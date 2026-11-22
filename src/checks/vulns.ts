import { addedLines, type AddedLine } from '../diff.js';
import { clip, type Confidence, type FindingDraft, type Severity } from '../findings.js';
import { TEST_FILE } from './hygiene.js';
import { GENERATED, isCommentLine, looksLikePlaceholder } from './paths.js';
import type { Check, CheckContext, CheckOutput } from './types.js';

/**
 * Vulnerabilidades no código que a branch acrescenta, com regras internas (funciona sem semgrep e
 * complementa o semgrep quando ele está instalado). Cada regra diz o risco e **como corrigir sem perder
 * a função** daquele trecho. Só linhas novas, fora de testes; a linha é a evidência.
 */

interface VulnRule {
  id: string;
  title: string;
  /** O risco, em uma ou duas frases. */
  risk: string;
  /** Como corrigir mantendo o que o código faz. */
  fix: string;
  re: RegExp;
  /** A linha precisa casar também com isto (contexto: "senha", "token"…). */
  near?: RegExp;
  /** Linha que casa com isto não conta (ex.: forma segura na mesma linha). */
  unless?: RegExp;
  /** Extensões em que a regra vale. */
  lang: RegExp;
  /** Só em arquivos que casam (ex.: settings do Django). */
  path?: RegExp;
  /** Arquivos em que não vale (ex.: settings de desenvolvimento). */
  skipPath?: RegExp;
  severity: Severity;
  confidence: Confidence;
}

const PY = /\.py$/;
const JS = /\.(m?[jt]sx?|cjs|cts|mts|vue|svelte)$/;
const ANY = /\.(py|m?[jt]sx?|cjs|cts|mts|vue|svelte|rb|php|go|java|kt|cs)$/;
const DEV_SETTINGS = /(^|\/)(settings[/_.-]?(dev|local|test|development)|local_settings|settings_test)[^/]*\.py$|(^|\/)(dev|local|test)\.py$/;

export const VULN_RULES: VulnRule[] = [
  {
    id: 'command-injection-shell',
    title: 'Comando do sistema com shell=True',
    risk: 'Com shell=True, qualquer parte vinda do usuário (nome de arquivo, parâmetro) vira comando no servidor (injeção de comando).',
    fix: 'Passe a lista de argumentos sem shell: subprocess.run(["convert", entrada, saida], check=True). O comando faz o mesmo e o conteúdo não é interpretado pelo shell.',
    re: /\bsubprocess\.(run|call|check_call|check_output|Popen)\(.*shell\s*=\s*True/,
    lang: PY,
    severity: 'high',
    confidence: 'medium',
  },
  {
    id: 'command-injection-os',
    title: 'os.system/os.popen com texto montado',
    risk: 'O texto é executado pelo shell: se tiver qualquer valor vindo de fora, é injeção de comando.',
    fix: 'Troque por subprocess.run([...], check=True) com a lista de argumentos; o resultado é o mesmo, sem shell.',
    re: /\bos\.(system|popen)\(\s*(f["']|["'][^"']*["']\s*([+%]|\.format\()|[a-zA-Z_][\w.]*\s*[)+%])/,
    lang: PY,
    severity: 'high',
    confidence: 'medium',
  },
  {
    id: 'command-injection-node',
    title: 'child_process.exec com texto montado',
    risk: 'exec passa o texto para o shell: valor vindo de fora no meio do comando vira injeção de comando.',
    fix: 'Use execFile/spawn com a lista de argumentos: execFile("git", ["log", ref]). Mesma saída, sem shell.',
    re: /\b(exec|execSync)\(\s*(`[^`]*\$\{|["'][^"']*["']\s*\+|[a-zA-Z_][\w.]*\s*[,)])/,
    near: /child_process|\bexec(Sync)?\(/,
    unless: /\.exec\(|RegExp|regex|\bre\.|db\.|knex|query/i,
    lang: JS,
    severity: 'high',
    confidence: 'low',
  },
  {
    id: 'code-eval',
    title: 'eval/exec com valor que não é literal',
    risk: 'eval/exec executa o texto como código: com dado de fora, é execução remota de código.',
    fix: 'Para dados, use json.loads / JSON.parse; para expressões simples, ast.literal_eval (Python); para escolher uma função, use um dicionário de funções permitidas.',
    re: /(^|[^.\w])(eval|exec)\(\s*(?!["'`]|\))|\bnew Function\(/,
    unless: /literal_eval|\.exec\(|re\.exec|regex/i,
    lang: ANY,
    severity: 'high',
    confidence: 'medium',
  },
  {
    id: 'insecure-deserialization',
    title: 'Desserialização insegura (pickle/marshal)',
    risk: 'pickle.loads de dado vindo de fora executa código arbitrário ao carregar.',
    fix: 'Troque por JSON (json.loads) para dados externos. Se precisar de pickle (cache interno), assine o conteúdo com hmac e confira a assinatura antes de carregar.',
    re: /\b(pickle|cPickle|dill|marshal)\.loads?\(|\bshelve\.open\(/,
    lang: PY,
    severity: 'high',
    confidence: 'medium',
  },
  {
    id: 'yaml-unsafe-load',
    title: 'yaml.load sem SafeLoader',
    risk: 'yaml.load com o Loader padrão cria objetos Python a partir do YAML: um arquivo malicioso executa código.',
    fix: 'Use yaml.safe_load(texto): lê o mesmo YAML de dados, sem criar objetos arbitrários.',
    re: /\byaml\.(load|load_all)\(/,
    unless: /SafeLoader|CSafeLoader|safe_load/,
    lang: PY,
    severity: 'high',
    confidence: 'high',
  },
  {
    id: 'weak-password-hash',
    title: 'MD5/SHA1 para senha',
    risk: 'MD5 e SHA1 são rápidos demais: um vazamento do banco permite descobrir as senhas por força bruta em pouco tempo.',
    fix: 'Use o hasher do framework (Django: make_password/check_password; Node: bcrypt ou argon2). A troca pode ser gradual: confira a senha antiga no login e regrave no formato novo.',
    re: /\b(md5|sha1)\b|hashlib\.(md5|sha1)\(|createHash\(\s*["'](md5|sha1)["']\)/i,
    near: /pass(word)?|senha|pwd|credential/i,
    lang: ANY,
    severity: 'high',
    confidence: 'medium',
  },
  {
    id: 'hardcoded-password',
    title: 'Senha ou chave fixa no código',
    risk: 'A senha fica no histórico do git e em qualquer cópia do repositório; trocar exige novo deploy.',
    fix: 'Leia de variável de ambiente (os.environ["DB_PASSWORD"] / process.env.DB_PASSWORD) ou de um cofre de segredos, e documente no .env.example sem o valor.',
    re: /\b\w*(password|passwd|senha|pwd|secret|api[_-]?key|token)\w*\b["']?\s*[:=]\s*["'][^"'\s$]{6,}["']/i,
    // SECRET_KEY do Django tem regra própria (com a correção certa)
    unless: /^\s*SECRET_KEY\s*=|environ|getenv|process\.env|config\(|settings\.|import\.meta|placeholder|example|changeme|label|title|description|help_text|verbose_name|message|_field|field_name|name\s*=|type\s*=|url|path|route/i,
    lang: ANY,
    severity: 'medium',
    confidence: 'medium',
  },
  {
    id: 'jwt-no-verify',
    title: 'JWT aceito sem verificar a assinatura',
    risk: 'Sem conferir a assinatura (ou aceitando o algoritmo "none"), qualquer um forja um token e entra como outro usuário.',
    fix: 'Decodifique com a chave e o algoritmo fixos: jwt.decode(token, chave, algorithms=["HS256"]) / jwt.verify(token, chave, { algorithms: ["HS256"] }).',
    re: /verify_signature["']?\s*:\s*False|jwt\.decode\([^)]*verify\s*=\s*False|algorithms\s*[:=]\s*\[\s*["']none["']|ignoreExpiration\s*:\s*true|\bjwt\.decode\(/i,
    unless: /verify\(|algorithms\s*=\s*\[\s*["'](HS|RS|ES|PS)\d/,
    lang: ANY,
    severity: 'high',
    confidence: 'medium',
  },
  {
    id: 'django-debug-true',
    title: 'DEBUG = True nas configurações',
    risk: 'Em produção, DEBUG mostra o código, as variáveis e as configurações de qualquer erro para quem acessar.',
    fix: 'DEBUG = os.environ.get("DEBUG", "false").lower() == "true": continua ligado no seu ambiente local (com a variável) e desligado por padrão.',
    re: /^\s*DEBUG\s*=\s*True\b/,
    lang: PY,
    path: /settings/i,
    skipPath: DEV_SETTINGS,
    severity: 'medium',
    confidence: 'high',
  },
  {
    id: 'django-secret-key-literal',
    title: 'SECRET_KEY fixa no código',
    risk: 'Com a SECRET_KEY, qualquer um assina sessões e tokens de redefinição de senha do seu sistema.',
    fix: 'SECRET_KEY = os.environ["DJANGO_SECRET_KEY"] (gere uma nova e troque também nos ambientes: a atual já está no histórico).',
    re: /^\s*SECRET_KEY\s*=\s*["'][^"']{8,}["']/,
    lang: PY,
    skipPath: DEV_SETTINGS,
    severity: 'high',
    confidence: 'high',
  },
  {
    id: 'allowed-hosts-star',
    title: "ALLOWED_HOSTS = ['*']",
    risk: 'Aceitar qualquer Host permite envenenar links de redefinição de senha e cache.',
    fix: 'Liste os domínios: ALLOWED_HOSTS = os.environ["ALLOWED_HOSTS"].split(",").',
    re: /^\s*ALLOWED_HOSTS\s*=\s*\[\s*["']\*["']\s*\]/,
    lang: PY,
    skipPath: DEV_SETTINGS,
    severity: 'medium',
    confidence: 'high',
  },
  {
    id: 'cors-any-origin',
    title: 'CORS aberto para qualquer origem',
    risk: 'Qualquer site consegue chamar a sua API em nome do usuário logado (com cookies ou credenciais).',
    fix: 'Liste as origens permitidas (CORS_ALLOWED_ORIGINS / cors({ origin: ["https://app.seudominio.com"] })). O front continua funcionando; sites de terceiros param.',
    re: /CORS_ALLOW_ALL_ORIGINS\s*=\s*True|CORS_ORIGIN_ALLOW_ALL\s*=\s*True|origin\s*:\s*["']\*["']|Access-Control-Allow-Origin["']?\s*[,:]\s*["']\*["']|origin\s*:\s*true\b/,
    lang: ANY,
    skipPath: DEV_SETTINGS,
    severity: 'medium',
    confidence: 'medium',
  },
  {
    id: 'insecure-random-token',
    title: 'Número aleatório previsível para token ou senha',
    risk: 'Math.random/random.random são previsíveis: tokens, códigos de verificação e senhas gerados assim podem ser adivinhados.',
    fix: 'Use o gerador criptográfico: crypto.randomBytes / crypto.randomUUID (Node) ou secrets.token_urlsafe / secrets.randbelow (Python). Mesmo formato de saída.',
    re: /Math\.random\(\)|\brandom\.(random|randint|choice|choices|randrange)\(/,
    near: /token|secret|senha|password|otp|codigo|code|nonce|salt|reset|verif/i,
    lang: ANY,
    severity: 'medium',
    confidence: 'medium',
  },
  {
    id: 'xss-raw-html',
    title: 'HTML inserido sem sanitizar',
    risk: 'Conteúdo vindo do usuário inserido como HTML executa script no navegador de quem vê (XSS).',
    fix: 'Mostre como texto (textContent / {valor} no React) ou sanitize antes (DOMPurify.sanitize(html)). Para HTML do próprio sistema, mantenha, mas nunca com dado do usuário.',
    re: /dangerouslySetInnerHTML|\.innerHTML\s*=\s*(?!["'`]\s*["'`;])|\bv-html=|\bmark_safe\(\s*(?!["'])/,
    lang: ANY,
    severity: 'medium',
    confidence: 'low',
  },
  {
    id: 'ssrf-user-url',
    title: 'Requisição HTTP para URL vinda do usuário',
    risk: 'O servidor busca qualquer endereço que o usuário mandar: dá para alcançar serviços internos (SSRF).',
    fix: 'Valide a URL contra uma lista de domínios permitidos (e bloqueie IPs internos) antes de buscar.',
    re: /\b(requests|httpx)\.(get|post|put|request)\(\s*request\.|\bfetch\(\s*req\.(query|body|params)|axios\.(get|post)\(\s*req\.(query|body|params)/,
    lang: ANY,
    severity: 'medium',
    confidence: 'medium',
  },
  {
    id: 'path-traversal',
    title: 'Arquivo aberto com caminho vindo do usuário',
    risk: 'Com "../" no nome, o usuário lê ou grava arquivos fora da pasta esperada.',
    fix: 'Use só o nome do arquivo (os.path.basename / path.basename), junte com a pasta permitida e confira que o caminho final continua dentro dela.',
    re: /\bopen\(\s*request\.|res\.sendFile\(\s*req\.|fs\.(readFile|createReadStream|writeFile)\w*\(\s*req\./,
    lang: ANY,
    severity: 'medium',
    confidence: 'medium',
  },
];

export function vulnFindings(lines: AddedLine[]): FindingDraft[] {
  const out: FindingDraft[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    if (TEST_FILE.test(l.file) || GENERATED.test(l.file) || isCommentLine(l.text)) continue;
    for (const r of VULN_RULES) {
      if (!r.lang.test(l.file) || (r.path && !r.path.test(l.file)) || (r.skipPath && r.skipPath.test(l.file))) continue;
      if (!r.re.test(l.text) || (r.near && !r.near.test(l.text)) || (r.unless && r.unless.test(l.text))) continue;
      if (r.id === 'hardcoded-password' && looksLikePlaceholder(l.text)) continue;
      const key = `${r.id}|${l.file}`;
      if (seen.has(key)) continue; // uma vez por arquivo e regra
      seen.add(key);
      out.push({
        category: 'sast',
        rule: r.id,
        title: r.title,
        message: r.risk,
        fix: r.fix,
        severity: r.severity,
        confidence: r.confidence,
        file: l.file,
        line: l.line,
        evidence: clip(l.text),
        source: 'safemerge',
      });
    }
  }
  return out;
}

export const vulnsCheck: Check = {
  id: 'vulns',
  label: 'Vulnerabilidades no código novo (regras internas: injeção, desserialização, eval, hash fraco, segredos fixos, JWT, CORS, XSS, SSRF)',
  run(ctx: CheckContext): CheckOutput {
    const findings = vulnFindings(addedLines(ctx.cwd, ctx.mergeBase, ctx.headRef));
    return { coverage: { check: this.id, label: this.label, status: 'ran', reason: `${VULN_RULES.length} regras nas linhas novas (complementam o semgrep; não o substituem)` }, findings };
  },
};
