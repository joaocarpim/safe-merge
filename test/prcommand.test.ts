// Item 3: "/safemerge" no comentário do PR. Parser, permissão (escrita; fork só mantenedor), "sempre" relido
// dos comentários a cada push, e a saída para $GITHUB_OUTPUT sem injeção.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { canTrigger, decidePrCommand, decisionOutputs, parseCommand, parseComments } from '../src/prcommand.ts';

const samePr = { number: 7, head: { ref: 'feat/x', repo: { full_name: 'org/app' } }, base: { ref: 'develop', repo: { full_name: 'org/app' } } };
const forkPr = { number: 8, head: { ref: 'main', repo: { full_name: 'alguem/app' } }, base: { ref: 'develop', repo: { full_name: 'org/app' } } };
const commentEvent = (body: string, association: string) => ({ action: 'created', issue: { number: 7, pull_request: { url: 'x' } }, comment: { body, author_association: association, user: { login: 'ana' } } });

describe('parser do comando', () => {
  it('reconhece /safemerge, sempre e parar; só no começo da linha; citação não conta', () => {
    assert.equal(parseCommand('/safemerge'), 'analisar');
    assert.equal(parseCommand('  /safemerge  '), 'analisar');
    assert.equal(parseCommand('/SafeMerge Sempre'), 'sempre');
    assert.equal(parseCommand('valeu!\n/safemerge parar'), 'parar');
    assert.equal(parseCommand('/safemerge nunca'), 'parar');
    assert.equal(parseCommand('> /safemerge sempre\nconcordo'), null);
    assert.equal(parseCommand('rode o /safemerge depois'), null);
    assert.equal(parseCommand('/safemerge2'), null);
    assert.equal(parseCommand('/safemerge apaga-tudo'), null);
    assert.equal(parseCommand(''), null);
    assert.equal(parseCommand(undefined), null);
  });
});

describe('permissão', () => {
  it('escrita dispara; fork só mantenedor', () => {
    for (const a of ['OWNER', 'MEMBER', 'COLLABORATOR']) assert.ok(canTrigger(a, false).ok, a);
    for (const a of ['CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'NONE', undefined]) assert.ok(!canTrigger(a, false).ok, String(a));
    assert.ok(canTrigger('MEMBER', true).ok);
    assert.ok(!canTrigger('COLLABORATOR', true).ok);
    assert.match(canTrigger('NONE', true).reason, /PR de fork: só mantenedores/);
  });
});

describe('decisão no issue_comment', () => {
  it('colaborador no PR do próprio repositório: analisa, com testes', () => {
    const d = decidePrCommand({ eventName: 'issue_comment', event: commentEvent('/safemerge', 'COLLABORATOR'), pr: samePr });
    assert.deepEqual([d.run, d.mode, d.pr, d.head, d.base, d.fork, d.tests], [true, 'comando', 7, 'feat/x', 'develop', false, true]);
  });

  it('sem permissão: não analisa, e diz por quê', () => {
    const d = decidePrCommand({ eventName: 'issue_comment', event: commentEvent('/safemerge', 'NONE'), pr: samePr });
    assert.equal(d.run, false);
    assert.match(d.reason, /ana: só quem tem acesso de escrita/);
  });

  it('fork: mantenedor analisa sem testes; colaborador não', () => {
    const ok = decidePrCommand({ eventName: 'issue_comment', event: commentEvent('/safemerge sempre', 'OWNER'), pr: forkPr });
    assert.deepEqual([ok.run, ok.mode, ok.fork, ok.tests], [true, 'sempre', true, false]);
    assert.match(ok.reason, /sem testes/);
    assert.equal(decidePrCommand({ eventName: 'issue_comment', event: commentEvent('/safemerge', 'COLLABORATOR'), pr: forkPr }).run, false);
  });

  it('fork apagado (head.repo null) conta como fork', () => {
    const d = decidePrCommand({ eventName: 'issue_comment', event: commentEvent('/safemerge', 'COLLABORATOR'), pr: { ...forkPr, head: { ref: 'x', repo: null } } });
    assert.equal(d.run, false);
  });

  it('comentário em issue (não PR), sem comando, editado ou /safemerge parar: não analisa', () => {
    assert.equal(decidePrCommand({ eventName: 'issue_comment', event: { ...commentEvent('/safemerge', 'OWNER'), issue: { number: 3 } }, pr: samePr }).run, false);
    assert.equal(decidePrCommand({ eventName: 'issue_comment', event: commentEvent('lgtm', 'OWNER'), pr: samePr }).run, false);
    assert.equal(decidePrCommand({ eventName: 'issue_comment', event: { ...commentEvent('/safemerge', 'OWNER'), action: 'edited' }, pr: samePr }).run, false);
    assert.match(decidePrCommand({ eventName: 'issue_comment', event: commentEvent('/safemerge parar', 'OWNER'), pr: samePr }).reason, /desligou/);
  });
});

describe('decisão no pull_request ("sempre" relido dos comentários)', () => {
  const ev = { pull_request: samePr };
  it('sem /safemerge sempre: não analisa', () => {
    const d = decidePrCommand({ eventName: 'pull_request', event: ev, comments: [{ body: 'lgtm', author_association: 'OWNER' }] });
    assert.equal(d.run, false);
    assert.match(d.reason, /ninguém pediu \/safemerge sempre/);
  });
  it('com /safemerge sempre de quem pode: analisa; o último sempre/parar vale', () => {
    assert.equal(decidePrCommand({ eventName: 'pull_request', event: ev, comments: [{ body: '/safemerge sempre', author_association: 'MEMBER', user: 'bia' }] }).run, true);
    assert.equal(decidePrCommand({ eventName: 'pull_request', event: ev, comments: [{ body: '/safemerge sempre', author_association: 'MEMBER' }, { body: '/safemerge parar', author_association: 'OWNER' }] }).run, false);
    assert.equal(decidePrCommand({ eventName: 'pull_request', event: ev, comments: [{ body: '/safemerge parar', author_association: 'OWNER' }, { body: '/safemerge sempre', author_association: 'OWNER' }] }).run, true);
  });
  it('"sempre" de quem não pode é ignorado (e "parar" também)', () => {
    assert.equal(decidePrCommand({ eventName: 'pull_request', event: ev, comments: [{ body: '/safemerge sempre', author_association: 'NONE' }] }).run, false);
    assert.equal(decidePrCommand({ eventName: 'pull_request', event: ev, comments: [{ body: '/safemerge sempre', author_association: 'OWNER' }, { body: '/safemerge parar', author_association: 'NONE' }] }).run, true);
  });
});

describe('saída para o GitHub Actions', () => {
  it('chave=valor sem quebra de linha (nada injeta outra saída)', () => {
    const out = decisionOutputs({ run: true, mode: 'comando', pr: 7, head: 'feat/x', base: 'develop', fork: false, tests: true, reason: 'linha 1\nrun=false' });
    assert.equal(out.split('\n').filter((l) => l.startsWith('run=')).length, 1);
    assert.match(out, /^reason=linha 1 run=false$/m);
  });
  it('comentários do gh --paginate --jq (um por linha) ou lista JSON', () => {
    assert.equal(parseComments('{"body":"a"}\n{"body":"b"}\n').length, 2);
    assert.equal(parseComments('[{"body":"a"}]').length, 1);
    assert.deepEqual(parseComments('  '), []);
  });
  it('a CLI lê o evento e o PR de arquivos e imprime a decisão', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sm-cmd-'));
    writeFileSync(join(dir, 'ev.json'), JSON.stringify(commentEvent('/safemerge', 'MEMBER')));
    writeFileSync(join(dir, 'pr.json'), JSON.stringify(samePr));
    const cli = resolve(import.meta.dirname, '..', 'src', 'cli.ts');
    const r = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), cli, 'comando-pr', '--event-name', 'issue_comment', '--event', join(dir, 'ev.json'), '--pr', join(dir, 'pr.json')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^run=true$/m);
    assert.match(r.stdout, /^head=feat\/x$/m);
    assert.match(r.stderr, /vai analisar/);
  });
});

describe('workflow de exemplo do comando', () => {
  const yaml = readFileSync(resolve(import.meta.dirname, '..', 'docs', 'exemplos', 'safemerge-comando.yml'), 'utf8');
  const config = yaml.split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');
  it('reage a issue_comment e pull_request, só com permissão de leitura, sem pull_request_target', () => {
    assert.match(config, /issue_comment:/);
    assert.match(config, /^\s+pull_request:/m);
    assert.doesNotMatch(config, /pull_request_target/);
    assert.doesNotMatch(config, /:\s*write\b/);
    assert.match(config, /comando: true/);
  });
  it('não roda npm ci fora da action (a action só instala quando os testes vão rodar)', () => {
    assert.doesNotMatch(config, /- run: npm ci/);
  });
});
