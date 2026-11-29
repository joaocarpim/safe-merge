// Item 5: "frágil por perto" (não bloqueia). Sem teste, problema antigo no destino, muitas correções recentes;
// no máximo 10, ordenados por quanto a branch mexe; o veredito não muda.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { analyze } from '../src/analyze.ts';
import { DEFAULT_CONFIG, mergeConfig } from '../src/config.ts';
import { fragileSpots } from '../src/fragile.ts';
import { renderMarkdown } from '../src/render/markdown.ts';
import { renderPrompt } from '../src/render/prompt.ts';
import { renderText } from '../src/render/text.ts';
import { verifyText } from '../src/verify.ts';
import { TestRepo } from './helpers.ts';

let repo: TestRepo;
afterEach(() => repo?.destroy());

const NOW = Date.now();
const cfg = { fixDays: 90, minFixes: 3, max: 10 };
const spots = (r: TestRepo, over: Partial<typeof cfg> = {}, nowMs = NOW) =>
  fragileSpots({ cwd: r.dir, mergeBase: r.git('merge-base', 'main', 'feat').trim(), headRef: 'feat', targetRef: 'main', targetName: 'main', cfg: { ...cfg, ...over }, nowMs });

function scenario(): TestRepo {
  const r = new TestRepo();
  r.commit('base', {
    'src/pagamento.py': 'def pagar(valor):\n    return eval(valor)\n',
    'src/util.py': 'def soma(a, b):\n    return a + b\n',
    'tests/test_util.py': 'from src.util import soma\n',
    'src/relatorio.py': 'def gerar():\n    return 1\n',
    'tests/test_geral.py': 'from src import relatorio\n',
  });
  r.commit('fix: arredondamento no pagamento', { 'src/pagamento.py': 'def pagar(valor):\n    return eval(valor)\n# 1\n' });
  r.commit('corrige pagamento duplicado', { 'src/pagamento.py': 'def pagar(valor):\n    return eval(valor)\n# 2\n' });
  r.commit('hotfix: pix fora do ar', { 'src/pagamento.py': 'def pagar(valor):\n    return eval(valor)\n# 3\n' });
  r.commit('feat: tela nova', { 'src/pagamento.py': 'def pagar(valor):\n    return eval(valor)\n# 4\n' });
  r.branch('feat');
  r.commit('mexe', {
    'src/pagamento.py': 'def pagar(valor):\n    return eval(valor)\n# 4\nx = 1\ny = 2\nz = 3\n',
    'src/util.py': 'def soma(a, b):\n    return a + b\n\ndef sub(a, b):\n    return a - b\n',
    'src/relatorio.py': 'def gerar():\n    return 2\n',
  });
  return r;
}

describe('frágil por perto', () => {
  it('sem teste, problema antigo e 3 correções recentes; arquivo testado e sem histórico fica de fora', () => {
    repo = scenario();
    const s = spots(repo);
    assert.deepEqual(s.map((x) => x.file), ['src/pagamento.py']);
    const kinds = s[0]!.reasons.map((r) => r.kind);
    assert.deepEqual(kinds, ['sem-teste', 'problema-antigo', 'correcoes']);
    assert.match(s[0]!.reasons[1]!.text, /^\[SM-[0-9a-f]{8}\] .* já existe em main \(linha 2\)$/);
    assert.match(s[0]!.reasons[2]!.text, /3 commits de correção em main nos últimos 90 dias/);
    // relatorio.py não tem teste com o nome, mas um teste o importa: não é "sem teste"
    assert.ok(!s.some((x) => x.file === 'src/relatorio.py'));
  });

  it('fora da janela de dias, as correções não contam; mínimo configurável', () => {
    repo = scenario();
    const later = spots(repo, {}, NOW + 200 * 86_400_000);
    assert.ok(!later[0]!.reasons.some((r) => r.kind === 'correcoes'));
    assert.ok(!spots(repo, { minFixes: 4 })[0]!.reasons.some((r) => r.kind === 'correcoes'));
  });

  it('no máximo 10, ordenados por quanto a branch mexe', () => {
    repo = new TestRepo();
    const base: Record<string, string> = {};
    for (let i = 1; i <= 12; i++) base[`src/m${i}.py`] = 'x = 0\n';
    repo.commit('base', base);
    repo.branch('feat');
    const change: Record<string, string> = {};
    for (let i = 1; i <= 12; i++) change[`src/m${i}.py`] = `x = 0\n${'y = 1\n'.repeat(i)}`;
    repo.commit('mexe', change);
    const s = spots(repo);
    assert.equal(s.length, 10);
    assert.deepEqual(s.slice(0, 3).map((x) => x.file), ['src/m12.py', 'src/m11.py', 'src/m10.py']);
    assert.deepEqual(s.map((x) => x.touched), [...s.map((x) => x.touched)].sort((a, b) => b - a));
  });

  it('não muda o veredito nem os motivos; aparece no texto e no Markdown como "não bloqueia"', () => {
    repo = scenario();
    const tools = { security: { tools: { gitleaks: 'x-nao-existe', semgrep: 'x-nao-existe', zizmor: 'x-nao-existe', osvScanner: 'x-nao-existe', trufflehog: 'x-nao-existe' } } };
    const withFragile = analyze({ cwd: repo.dir, cfg: mergeConfig(DEFAULT_CONFIG, tools), fetch: false, usePrs: false });
    const without = analyze({ cwd: repo.dir, cfg: mergeConfig(DEFAULT_CONFIG, { ...tools, fragile: { max: 0 } }), fetch: false, usePrs: false });
    assert.equal(withFragile.fragile.length, 1);
    assert.equal(without.fragile.length, 0);
    assert.equal(withFragile.verdict.level, without.verdict.level);
    assert.deepEqual(withFragile.verdict.reasons, without.verdict.reasons);
    assert.deepEqual(withFragile.summary.findings, without.summary.findings);
    assert.match(renderText(withFragile, { color: false }), /FRÁGIL POR PERTO \(1\) · não bloqueia[\s\S]*src\/pagamento\.py/);
    assert.match(renderMarkdown(withFragile), /### Frágil por perto \(1, não bloqueia\)/);
    // o pedido para IA cita ids, linhas e commits de "frágil por perto": o verificador de números aceita todos
    const prompt = renderPrompt(withFragile);
    assert.match(prompt, /## Frágil por perto/);
    assert.deepEqual(verifyText(prompt, withFragile).claims.filter((c) => c.status !== 'verified'), []);
  });
});
