<p align="center">
  <img src="assets/logo-safemerge.svg" width="88" alt="safemerge">
</p>

<h1 align="center">safemerge</h1>

<p align="center">
  <b>Saiba se a sua branch pode ser mergeada antes do merge acontecer.</b><br>
  Conflitos (inclusive com outros PRs e os que o git não vê), segurança e riscos de produção do que a branch introduz.
</p>

<p align="center">
  <a href="https://github.com/joaocarpim/safe-merge/actions/workflows/ci.yml"><img src="https://github.com/joaocarpim/safe-merge/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white" alt="Node 20+">
  <img src="https://img.shields.io/badge/depend%C3%AAncias-0-2f8a5b" alt="Zero dependências em produção">
  <a href="https://marketplace.visualstudio.com/items?itemName=JooVitorAparecidoCarpimdeSouza.safemerge"><img src="https://img.shields.io/visual-studio-marketplace/v/JooVitorAparecidoCarpimdeSouza.safemerge?label=VS%20Code&logo=visualstudiocode&logoColor=white" alt="VS Code Marketplace"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=JooVitorAparecidoCarpimdeSouza.safemerge&ssr=false#review-details"><img src="https://img.shields.io/visual-studio-marketplace/r/JooVitorAparecidoCarpimdeSouza.safemerge?label=nota" alt="Nota no Marketplace"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=JooVitorAparecidoCarpimdeSouza.safemerge"><img src="https://img.shields.io/visual-studio-marketplace/i/JooVitorAparecidoCarpimdeSouza.safemerge?label=instala%C3%A7%C3%B5es" alt="Instalações"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-3e5f9e" alt="MIT"></a>
  <a href="https://github.com/joaocarpim/safe-merge/stargazers"><img src="https://img.shields.io/github/stars/joaocarpim/safe-merge?style=flat" alt="Estrelas"></a>
</p>

<p align="center">
  <a href="https://joaocarpim.github.io/safe-merge/"><b>Site</b></a> ·
  <a href="#instalação">Instalação</a> ·
  <a href="#formas-de-usar">Formas de usar</a> ·
  <a href="#o-que-ele-analisa">O que analisa</a> ·
  <a href="#todas-as-situações">Galeria</a> ·
  <a href="docs/COMANDOS.md">Comandos</a> ·
  <a href="docs/CAPACIDADES.md">Referência completa</a>
</p>

<p align="center">
  <sub>Gostou? Deixe uma ⭐ no repositório e uma avaliação na <a href="https://marketplace.visualstudio.com/items?itemName=JooVitorAparecidoCarpimdeSouza.safemerge&ssr=false#review-details">extensão</a>. Ajuda o projeto a chegar em mais gente.</sub>
</p>

<p align="center">
  <img src="docs/imagens/vscode-painel.png" width="860" alt="safemerge no VS Code: veredito Não mergear, fases da análise, destinos, arquivos, PRs abertos e o gráfico de branches">
</p>

---

## Por que existe

O git só avisa do conflito **na hora do merge**, e só do conflito de texto. Num time com vários PRs
abertos, o que quebra produção costuma ser outra coisa:

- dois PRs que **cada um passa sozinho** e juntos conflitam ou quebram os testes;
- a `dev` **renomeou uma função** que o seu PR ainda chama: o git junta sem reclamar e o deploy quebra;
- um token **commitado e apagado** no commit seguinte, que continua no histórico;
- uma dependência nova com **script de instalação** (o vetor de worms como o Shai-Hulud);
- uma **migração com o mesmo número** que outra branch, ou mais antiga que uma já aplicada;
- o código novo com **N+1, HTTP sem timeout, SQL concatenado, `.env` commitado**.

O safemerge responde, **antes** do merge e **sem alterar nada** no seu repositório:

> **Pode mergear?** Se não, por quê, onde (arquivo e linha), com a evidência, e o que **não** foi verificado.

## Destaques

| | |
| --- | --- |
| 🔀 **Merge de verdade, sem tocar em nada** | `git merge-tree` com o destino e com cada PR aberto. Conflito mostrado com a sua branch, como era antes e o destino |
| 🧪 **Conflito que o git não vê** | roda os seus testes no resultado do merge e diz se a culpa é da junção, da sua branch ou do destino |
| 🔐 **Segurança do que a branch introduz** | segredos em todos os commits, dependência suspeita, CVE nova, workflow de CI perigoso, SAST só no código novo |
| 🧭 **Revisor sênior automático** | N+1, HTTP sem timeout, exceção engolida, SQL concatenado, migração destrutiva, LGPD, tenant, rota sem autenticação |
| 📋 **Cobertura explícita** | cada verificação diz se rodou, rodou parcialmente, pulou ou ficou sem ferramenta. Nunca "0 problemas" sem ter verificado |
| 🤖 **IA que propõe e é conferida** | gera o pedido para o seu assistente de IA e verifica a resposta e a resolução proposta antes de você aplicar |
| 🗺️ **Plano para mergear** | o que fazer, em ordem, para a branch poder entrar: atualizar, resolver o conflito, corrigir o teste, cada passo com arquivo, linha, evidência e comando |
| 🔢 **Ordem de merge do time** | todas as branches abertas em sequência: stacks respeitadas, quem pode entrar já e quem resolve cada conflito (em paralelo, com cache) |
| ✅ **Cada achado confirmado no código** | antes de mostrar, o safemerge confere no código em volta (a consulta está mesmo no laço? há auth onde a rota é montada?); o que não se aplica vai para "descartados na confirmação", com o motivo |
| 🎯 **Sempre contra o remoto atualizado** | compara com `origin/develop` atualizado na hora, diz de onde veio cada lado e se a sua develop local está atrás ou à frente |
| 🔁 **Segunda análise mostra o progresso** | resolveu 5 de 10? A análise seguinte diz quais 5 foram resolvidos, quais continuam e se apareceu algo novo |
| ☁️ **Remoto × local** | o que ainda não subiu, o que chegou no remoto, branch divergente (e se o push conflitaria), PR já mergeado com commits novos (`safemerge sync`) |
| 🛡️ **Segurança com urgência** | regras internas para injeção, desserialização, `eval`, hash fraco, segredo fixo, JWT, CORS, XSS, cada uma com **como corrigir sem perder a função**; e recomendações para o projeto inteiro, por urgência |
| 🧱 **Front e back juntos** | numa pasta com vários repositórios, analisa todos ao mesmo tempo e avisa quando o back muda uma rota que o front usa |
| 📝 **Processo do PR** | migração sem passo de deploy na descrição, commits `fixup!`/WIP, PR grande, seções obrigatórias do time |
| 🩹 **Frágil por perto** | arquivos que a branch mexe e que já eram frágeis (sem teste, problema antigo no destino, muitas correções recentes): só contexto, não bloqueia |
| 🤝 **Aceitos pelo time** | achado que o time decidiu conviver, com motivo e prazo: sai do veredito, continua visível e volta a contar quando o prazo vence (segredo e conflito nunca) |
| 🧩 **Onde você estiver** | terminal, extensão do VS Code, hook pre-push, GitHub Actions (com anotações no diff do PR), SARIF, Markdown, HTML |

## Medido

Num cenário de produção incluído no repositório ([`examples/make-demo-complex.sh`](examples/make-demo-complex.sh):
~150 módulos, 160 commits na `dev` e **18 branches abertas**, cada uma com uma situação diferente),
sem nenhuma ferramenta externa instalada:

| Métrica | Resultado |
| --- | --- |
| Situações plantadas detectadas | **34 de 34** |
| Veredito certo | **18 de 18** branches |
| Alarmes falsos | **0** |
| Tempo por branch (Windows, com a suíte de testes no merge) | mediana **2,2 s** |
| `safemerge matrix` nas 17 branches abertas | **42,2 s** uma por vez · **13,6 s** com 4 em paralelo · **1,2 s** repetindo sem mudanças (cache) |
| Pasta com 2 repositórios (front e back) | **4,0 s** no total (o tempo do mais lento, não a soma de 5,7 s) |

Reproduza com `npm run test:complex` (acertividade) e `npm run smoke` (todos os comandos, 47 verificações).
O cenário foi escrito junto com a ferramenta; o número que importa é o do seu repositório.

---

## Instalação

**Requisitos:** Node.js 20+ e git 2.38+.

```bash
npm install -g github:joaocarpim/safe-merge
safemerge --help
```

<details>
<summary>A partir do código (para contribuir)</summary>

```bash
git clone https://github.com/joaocarpim/safe-merge.git
cd safemerge
npm install        # instala e compila
npm link           # deixa o comando "safemerge" no terminal
npm test           # 214 testes
```

</details>

Ferramentas externas são **opcionais** e aumentam a cobertura (veja [a tabela](#ferramentas-externas-opcionais)).
Sem elas, o safemerge usa regras internas e diz isso no relatório.

---

## Formas de usar

| Forma | Para quem | Começa em |
| --- | --- | --- |
| [1. Terminal](#1-terminal) | quem quer o veredito antes de abrir o PR | 1 comando |
| [2. Extensão do VS Code](#2-extensão-do-vs-code) | quem quer ver o conflito dentro do código | instalar pela aba Extensões |
| [3. Com o seu assistente de IA](#3-com-o-seu-assistente-de-ia) | quem usa Claude Code, Cursor, Copilot… | colar um pedido |
| [4. Hook pre-push](#4-hook-pre-push) | quem quer ser barrado antes de enviar | 1 comando |
| [5. GitHub Actions](#5-github-actions) | o time inteiro, em todo PR | 1 arquivo |
| [6. Visão do time](#6-visão-do-time-matrix) | quem cuida de vários PRs | `safemerge matrix` |
| [7. Front e back juntos](#7-front-e-back-juntos-vários-repositórios) | quem tem vários repositórios numa pasta | `safemerge` na pasta raiz |

### 1. Terminal

**Passo a passo:**

```bash
# 1. entre no projeto e na branch que você quer mergear
cd meu-projeto
git checkout feature/minha-branch

# 2. analise (o destino é detectado: dev, develop, staging… senão main)
safemerge

# 3. se o projeto tem testes, rode-os no resultado do merge (pega conflito semântico)
safemerge --test-cmd "npm test"
```

<p align="center"><img src="docs/imagens/terminal-nao-mergear.png" width="820" alt="Terminal: veredito Não mergear com os motivos e os achados"></p>

**Opções mais usadas:**

```bash
safemerge --base main                  # escolhe o destino
safemerge --head feature/outra         # analisa outra branch sem trocar de branch
safemerge --format markdown            # para colar no PR (também json, html, sarif, github, prompt)
safemerge --format prompt              # pedido pronto para o seu assistente de IA
safemerge --sarif resultado.sarif      # para o GitHub Code Scanning
safemerge --save                       # guarda tudo em .safemerge/runs/<data>/ (txt, md, html, json, sarif)
safemerge --fail-on warn               # sai com erro também nos avisos (para CI)
safemerge --no-fetch --no-prs          # sem rede
safemerge --body-file descricao.md     # confere a descrição do PR antes de abrir (deploy, seções do time)
safemerge --compare-with anterior.md --format pr-comment  # corrigidos, novos e continuam desde a análise anterior (não publica)
safemerge                              # numa pasta com front e back dentro: analisa os dois ao mesmo tempo
safemerge --all-branches --test-cmd auto   # todas as branches de cada repositório, com o teste detectado em cada um
safemerge --version                    # versão; safemerge <comando> --help mostra as opções
```

O relatório termina com o **plano para mergear**: o que fazer, em ordem, com o comando pronto quando existe.

Códigos de saída: `0` pode mergear · `1` o veredito atingiu `--fail-on` (padrão: `block`) · `2` erro de uso.

<details>
<summary>Todos os comandos</summary>

| Comando | O que faz |
| --- | --- |
| `safemerge` | analisa a branch atual |
| `safemerge matrix` | todas as branches abertas × categoria, com a ordem de merge sugerida (`--jobs`, cache) |
| `safemerge workspace [pasta]` | vários repositórios de uma vez (o mesmo que rodar `safemerge` na pasta raiz); `--all-branches` |
| `safemerge contracts [pasta]` | rotas de API que uma branch do back cria/remove e o front usa |
| `safemerge sync` | remoto × local: o que não subiu, o que chegou, divergências e se enviar atrapalha |
| `safemerge replay --limit 200` | refaz os merges antigos e conta conflitos (git × Mergiraf) |
| `safemerge render --report r.json --format html` | formata um relatório salvo sem refazer a análise |
| `safemerge verify-text --report r.json texto.md` | confere ids, commits, PRs, `arquivo:linha` e números escritos por uma IA |
| `safemerge verify-resolution --target dev --file a.js=proposta.js --test-cmd "npm test"` | testa uma proposta de resolução numa cópia temporária; nunca aplica |
| `safemerge install-hook` | instala o hook pre-push |
| `safemerge aceitar SM-xxxxxxxx --motivo "..." --ate AAAA-MM-DD` | imprime o aceite para colar em `.safemerge/aceitos.json` (não escreve nada) |
| `safemerge comando-pr` | (Action) decide se `/safemerge` num comentário do PR dispara a análise |

Todas as opções, com exemplos: [`docs/COMANDOS.md`](docs/COMANDOS.md).

</details>

### 2. Extensão do VS Code

A extensão roda o safemerge (que já vem dentro dela) e mostra tudo no editor: painel com abas (Visão
geral, Plano, Motivos, Conflitos, Branches, Semântico, Segurança, Testes, Cobertura), barra lateral em que
cada item abre o detalhe, conflito sublinhado com CodeLens e hover, comparação dos dois lados, análise ao
vivo, resolução assistida verificada, ordem de merge, front e back juntos, **Resolver com Claude** (ou com
a IA que você usa) e um som para cada reação.

**Analisar branch pergunta antes de analisar:** (1) local ou remoto (no remoto, atualiza a lista com `git fetch`);
(2) quais repositórios da pasta: front, back ou os dois; (3) lista todas as branches deles para você marcar e
clicar em **▷ Analisar**. Só as marcadas são analisadas. Uma branch abre a análise completa no painel; várias
viram um documento sem título com o texto de solução de cada uma (veredito, o que bloqueia, arquivo e linha, o
que fazer), para mandar tudo ou uma só para a IA. Nada é gravado e a sua branch não muda.

**Instalação:**

1. No VS Code, abra **Extensões** (`Ctrl+Shift+X`), procure por **safemerge** e clique em **Instalar**. Ou, pelo terminal:
   ```bash
   code --install-extension JooVitorAparecidoCarpimdeSouza.safemerge
   ```
   Também está no [Marketplace](https://marketplace.visualstudio.com/items?itemName=JooVitorAparecidoCarpimdeSouza.safemerge).
2. Abra a pasta do projeto (um repositório, ou a pasta com o front e o back), clique no **escudo** na barra lateral e em **Analisar branch**: escolha local ou remoto, front ou back, marque as branches e clique em **▷ Analisar**.

Sem acesso ao Marketplace? Baixe o `safemerge-0.6.0.vsix` na página de [Releases](https://github.com/joaocarpim/safe-merge/releases) e use **Extensões** → `⋯` → **Instalar do VSIX…**.

| **Visão geral:** veredito, fases, destinos, arquivos, PRs e branches | **Plano para mergear:** checklist com o botão de cada passo |
| --- | --- |
| ![Visão geral](docs/imagens/vscode-painel.png) | ![Plano](docs/imagens/vscode-plano.png) |
| **Conflito:** sua branch, base comum e destino, com os botões | **Conflito semântico:** as três rodadas dos testes e a saída a partir do erro |
| ![Conflitos](docs/imagens/vscode-conflitos.png) | ![Semântico](docs/imagens/vscode-semantico.png) |
| **Segurança:** uma caixa por verificação e cartões com onde, evidência e por que importa | **No código:** sublinhado, hover com o lado do destino, aba Problemas e "Neste arquivo" |
| ![Segurança](docs/imagens/vscode-seguranca.png) | ![Avisos no código](docs/imagens/vscode-hover.png) |
| **Análise ao vivo:** fases e eventos enquanto roda | **Resolução assistida:** proposta testada numa cópia; verificada, vira lado a lado + pedido (nada é gravado) |
| ![Ao vivo](docs/imagens/vscode-ao-vivo.png) | ![Resolução](docs/imagens/vscode-resolucao.png) |
| **Ordem de merge** de todas as branches abertas | **Motivos:** todos os motivos do veredito e os números |
| ![Ordem de merge](docs/imagens/vscode-ordem-de-merge.png) | ![Motivos](docs/imagens/vscode-motivos.png) |
| **Remoto × local:** o que não subiu e o que chegou, com o comando para copiar | **Segurança do projeto:** recomendações por urgência, com como fazer sem quebrar |
| ![Remoto × local](docs/imagens/vscode-remoto-x-local.png) | ![Segurança do projeto](docs/imagens/vscode-seguranca-do-projeto.png) |
| **Desde a última análise:** o que foi resolvido, o que continua e o que é novo | **Analisar branch:** local, só o front, duas branches marcadas e ▷ Analisar |
| ![Desde a última análise](docs/imagens/vscode-desde-a-ultima-analise.png) | ![Escolher branches](docs/imagens/vscode-escolher-branches.png) |
| **Texto de solução por branch:** o que bloqueia primeiro, um texto para cada | |
| ![Solução por branch](docs/imagens/vscode-solucao-por-branch.png) | |

<details>
<summary>Comandos e configurações da extensão</summary>

| Comando | O que faz |
| --- | --- |
| `safemerge: Analisar branch (local ou remoto, front ou back)…` | pergunta local ou remoto e front ou back, lista as branches e analisa só as que você marcar; várias ganham um texto de solução cada (nada é gravado) |
| `safemerge: Analisar a branch atual (sem perguntar)` | analisa direto a branch aberta |
| `safemerge: Abrir relatório` | mostra o relatório completo |
| `safemerge: Resolver com Claude (ou a IA que você usa)` | com o Claude Code instalado, abre uma conversa nova nele com o relatório já escrito na caixa (você confere e aperta Enter); com outra IA, manda para a escolhida; sempre copia também |
| `safemerge: Analisar todos os repositórios da pasta` | front e back ao mesmo tempo |
| `safemerge: Ordem de merge de todas as branches` | ordem sugerida e contrato de API entre os repositórios |
| `safemerge: Verificar uma proposta de resolução` | testa um arquivo resolvido numa cópia temporária |
| `safemerge: Escolher repositório` / `Escolher a IA` | trocar o repositório ou a IA |
| `safemerge: Copiar relatório (texto)` / `Copiar para o PR (Markdown)` | para compartilhar |
| `safemerge: Salvar relatório…` | txt, md, html, pedido para IA, sarif ou json |
| `safemerge: Instalar hook pre-push` | barra o push de branch com "não mergear" |
| `safemerge: Testar som` | ouve os 9 sons (pode, atenção, não mergear, erro, início, repositórios achados…) |

| Configuração | Padrão | Para quê |
| --- | --- | --- |
| `safemerge.testCommand` | vazio | testes rodados no resultado do merge (ex.: `npm test`) |
| `safemerge.analyzeOnSave` | `false` | analisar ao salvar |
| `safemerge.sound` | `always` | som em toda reação (`always`), só quando pode mergear (`ok`) ou nunca (`never`) |
| `safemerge.aiProvider` | `ask` | para qual IA o "Resolver com IA" manda (`ask` pergunta, mostrando as detectadas) |
| `safemerge.soundStyle` | `safemerge` | som próprio ou do sistema |
| `safemerge.cliPath` | vazio | usar outra instalação do safemerge |

</details>

### 3. Com o seu assistente de IA

O safemerge **não chama nenhuma IA sozinho**. Ele entrega o que achou num formato pronto para o seu
assistente e **confere** o que a IA responder. A IA propõe; você decide.

**a) Cole o repositório no seu assistente** (Claude Code, Cursor, Copilot Chat, Codex…):

```text
Instale o safemerge (npm install -g github:joaocarpim/safe-merge) e rode
"safemerge --format prompt --save" na minha branch atual. Siga as regras do pedido que ele gerar:
explique cada problema, proponha a correção sem aplicar, verifique cada resolução de conflito com
"safemerge verify-resolution" e confira a sua resposta com "safemerge verify-text" antes de me mostrar.
```

**b) Gere o pedido você mesmo** e cole no chat:

```bash
safemerge --format prompt > pedido.md
```

O pedido traz os trechos dos dois lados de cada conflito, os achados com arquivo e linha, e as regras:
não aplicar sem confirmação, preservar a intenção dos dois lados e só citar números do relatório.

<details>
<summary>Exemplo: a IA inventou um id e uma contagem, e o <code>verify-text</code> pegou</summary>

![verify-text](docs/imagens/terminal-verify-text.png)

</details>

<details>
<summary>Exemplo: proposta de resolução verificada e proposta que quebra o teste</summary>

![Resolução verificada](docs/imagens/terminal-resolucao-verificada.png)
![Resolução que falhou](docs/imagens/terminal-resolucao-falhou.png)

</details>

**c) Plugin do Claude Code** (skill `/safemerge` e agentes de testes, revisão e segurança):

```text
/plugin marketplace add joaocarpim/safe-merge
/plugin install safemerge@safemerge
/safemerge
```

A skill roda a CLI, decide a profundidade pelo risco, chama os agentes quando precisa e confere a
resposta final com `verify-text`. Detalhes em [`docs/SKILL-E-PLUGIN.md`](docs/SKILL-E-PLUGIN.md).

### 4. Hook pre-push

```bash
safemerge install-hook
```

Antes de cada `git push`, analisa as branches enviadas no modo rápido (merge simulado e outras branches,
limite de 20 s). Bloqueia só com **não mergear**; se o safemerge falhar, o push segue. Para pular uma vez:
`git push --no-verify`.

<p align="center"><img src="docs/imagens/terminal-hook-pre-push.png" width="820" alt="Hook pre-push cancelando o push de uma branch em conflito"></p>

### 5. GitHub Actions

Em cada PR: marca achados e conflitos **na linha do diff** (anotações do Actions), diz o que foi **corrigido, é novo
ou continua** desde a análise anterior (lendo o comentário anterior, só leitura), mostra o relatório no
**resumo do job** e falha o job conforme `fail-on`. Só leitura: precisa apenas de `contents: read` e
`pull-requests: read`; nunca comenta, aprova, mergeia nem escreve no repositório.

```yaml
# .github/workflows/safemerge.yml
name: safemerge
on:
  pull_request:

permissions:
  contents: read
  pull-requests: read

jobs:
  safemerge:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - uses: joaocarpim/safe-merge@v0.6.0
        with:
          test-command: npm test
          fail-on: block
```

Entradas: `test-command`, `build-command`, `install-command`, `fail-on` (`block`, `warn`, `never`),
`compare-with`, `comando` e `github-token` (só leitura). Saídas: `ran`, `level` e `comment-file` (comentário
pronto, que o safemerge não publica). Exemplo comentado em
[`docs/exemplos/safemerge-workflow.yml`](docs/exemplos/safemerge-workflow.yml).

**Só quando alguém pedir:** com [`docs/exemplos/safemerge-comando.yml`](docs/exemplos/safemerge-comando.yml), o
safemerge analisa quando alguém comenta `/safemerge` no PR, e a cada push depois de `/safemerge sempre` (até
`/safemerge parar`). Só quem tem acesso de escrita dispara; em PR de fork, só mantenedores, e sem rodar testes. A
resposta vai para o resumo do job: nada de reação, comentário ou label. O "sempre" não fica guardado em lugar
nenhum: a cada push o safemerge relê os comentários do PR.

### 6. Visão do time (matrix)

```bash
safemerge matrix
```

Todas as branches abertas contra o destino, com o mesmo veredito da análise individual, a contagem por
categoria e a **ordem de merge sugerida**: stacks respeitadas (a base antes), primeiro quem já pode
mergear, depois avisos, por último quem precisa de trabalho; em cada par que conflita, quem resolve; em
migrações com o mesmo número, quem renumera. As branches rodam em paralelo (`--jobs`) e o resultado de
cada uma fica em cache enquanto nada mudar.

<p align="center"><img src="docs/imagens/terminal-matrix.png" width="820" alt="Matriz de branches abertas por categoria, com a ordem de merge"></p>

### 7. Front e back juntos (vários repositórios)

```bash
cd meu-saas        # pasta com frontend/ e backend/ dentro
safemerge          # analisa os dois ao mesmo tempo
safemerge --all-branches --test-cmd auto
safemerge contracts
```

Acha os repositórios até 3 níveis abaixo da pasta, analisa todos em paralelo e junta o resultado. Avisa
quando a branch do back **remove uma rota** que o front ainda chama, ou quando o front chama uma rota que
**só existe** na branch do back (o back entra antes). Na extensão: botão **Analisar todos** e a tela
Repositórios.

<p align="center"><img src="docs/imagens/terminal-pasta-raiz.png" width="820" alt="safemerge numa pasta com front e back: os dois analisados ao mesmo tempo"></p>

---

## O que ele analisa

Resumo abaixo; a referência completa (como cada item é verificado e quando bloqueia) está em
[`docs/CAPACIDADES.md`](docs/CAPACIDADES.md).

| Área | Verificações |
| --- | --- |
| **Merge** | conflito com o destino e com as outras branches principais; apagado × alterado; conflito só em lockfile (aviso para regenerar); mesma função alterada pelos dois lados; renomeação no destino; branch atrasada; nada a mergear; conflito real × só de linha (Mergiraf) |
| **Outros PRs** | quem vai conflitar com a sua; quem altera a mesma função; PR empilhado; renomeações |
| **Testes no merge** | conflito semântico com a causa; teste instável repetido antes de acusar; build antes dos testes; Docker sem rede ou ambiente sem credenciais; strace no Linux |
| **Segurança** | segredos em todos os commits; segredo ativo (TruffleHog, opcional); dependência com script de instalação, de fora do registro ou sem integrity; CVE nova (OSV-Scanner); workflow de CI perigoso; SAST no código novo e no resultado do merge |
| **Deploy e domínio** | migração duplicada, fora de ordem ou mais antiga que uma aplicada; variável de ambiente nova; função removida no destino e ainda usada; dado pessoal em log (LGPD); rota sem autenticação; consulta sem filtro de tenant |
| **Processo do PR** | migração sem passo de deploy na descrição; commits `fixup!`/WIP; descrição vazia; seções obrigatórias do time; PR grande |
| **Entre repositórios** | rota de API removida pelo back e usada pelo front; rota nova do back de que o front depende |
| **Revisão do código novo** | marcador de conflito commitado; SQL concatenado; `.env`/chave/credencial commitados; TLS/CSRF desligados; comparação de segredo com `==`; depuração esquecida; `.only`/`.skip`; N+1; HTTP sem timeout; exceção engolida; contador sem lock; idempotência sem reserva; transação com I/O; migração destrutiva; reformatação em massa |

**Como o veredito é decidido:** um achado só **bloqueia** com arquivo, linha e evidência, e com gravidade
e confiança acima do limite configurado. Heurísticas avisam, mas não bloqueiam sozinhas; as de baixa
confiança ficam como observação e não mudam o veredito.

## Todas as situações

Todas as imagens são saídas reais da ferramenta no cenário de produção, geradas por
[`scripts/screenshots.mjs`](scripts/screenshots.mjs).

| Situação | Relatório |
| --- | --- |
| **Pode mergear.** Merge limpo, testes passaram no resultado do merge | [claro](docs/imagens/relatorio-pode-mergear.png) · [escuro](docs/imagens/relatorio-pode-mergear-escuro.png) |
| **Conflito de texto** com o destino, outro PR alterando a mesma função, branch atrasada | [claro](docs/imagens/relatorio-conflito-de-texto.png) · [escuro](docs/imagens/relatorio-conflito-de-texto-escuro.png) |
| **Conflito semântico.** O git junta sem conflito, os testes quebram só no merge | [claro](docs/imagens/relatorio-conflito-semantico.png) · [escuro](docs/imagens/relatorio-conflito-semantico-escuro.png) |
| **Segurança e deploy.** Sete problemas numa branch de cobrança por Pix | [claro](docs/imagens/relatorio-seguranca-e-deploy.png) · [escuro](docs/imagens/relatorio-seguranca-e-deploy-escuro.png) |
| **Workflow de CI perigoso.** `pull_request_target` com checkout do PR e título no shell | [claro](docs/imagens/relatorio-workflow-perigoso.png) · [escuro](docs/imagens/relatorio-workflow-perigoso-escuro.png) |
| **Segredo no histórico.** Token apagado no commit seguinte | [claro](docs/imagens/relatorio-segredo-no-historico.png) · [escuro](docs/imagens/relatorio-segredo-no-historico-escuro.png) |
| **Apagado × alterado.** A branch altera um arquivo que o destino apagou | [claro](docs/imagens/relatorio-apagado-x-alterado.png) · [escuro](docs/imagens/relatorio-apagado-x-alterado-escuro.png) |
| **Conflito só em lockfile.** Aviso para regenerar | [claro](docs/imagens/relatorio-lockfile.png) · [escuro](docs/imagens/relatorio-lockfile-escuro.png) |
| **Migrações.** Duas branches com migração de mesmo número | [claro](docs/imagens/relatorio-migracoes.png) · [escuro](docs/imagens/relatorio-migracoes-escuro.png) |
| **Teste instável.** Falhou e passou ao repetir: não é acusado | [claro](docs/imagens/relatorio-teste-instavel.png) · [escuro](docs/imagens/relatorio-teste-instavel-escuro.png) |
| **PR empilhado.** Precisa entrar depois de outro PR | [claro](docs/imagens/relatorio-pr-empilhado.png) · [escuro](docs/imagens/relatorio-pr-empilhado-escuro.png) |
| **Renomeação.** O destino renomeou o arquivo que a branch alterou | [claro](docs/imagens/relatorio-renomeacao.png) · [escuro](docs/imagens/relatorio-renomeacao-escuro.png) |
| **Nada a mergear.** A branch já está no destino | [claro](docs/imagens/relatorio-nada-a-mergear.png) · [escuro](docs/imagens/relatorio-nada-a-mergear-escuro.png) |

<details>
<summary>Ver o relatório de segurança e deploy completo</summary>

![Relatório de segurança e deploy](docs/imagens/relatorio-seguranca-e-deploy.png)

</details>

<details>
<summary>Mais saídas do terminal (pode mergear, replay, erro explicado)</summary>

![Pode mergear](docs/imagens/terminal-pode-mergear.png)
![Replay](docs/imagens/terminal-replay.png)
![Erro](docs/imagens/terminal-erro.png)

</details>

---

## Configuração

Tudo é opcional. Crie `.safemerge/config.json` no seu repositório:

```json
{
  "semantic": { "command": "npm test", "buildCommand": "npm run build" },
  "isolation": { "mode": "auto", "envAllow": ["PATH", "HOME", "DATABASE_URL_TEST"] },
  "security": { "blockSeverity": "high", "blockConfidence": "medium" },
  "migrations": { "paths": ["(^|/)prisma/migrations/"] },
  "domain": { "tenantModels": ["Orcamento", "Cliente"], "publicRoutes": ["webhook", "^/health"] }
}
```

Os valores padrão e a descrição de cada chave estão em [`src/config.ts`](src/config.ts).

### Ferramentas externas (opcionais)

| Ferramenta | Para quê | Sem ela |
| --- | --- | --- |
| [gitleaks](https://github.com/gitleaks/gitleaks) | segredos em todos os commits | regras internas (cobertura parcial) |
| [zizmor](https://github.com/zizmorcore/zizmor) | workflows do GitHub Actions | regras internas (cobertura parcial) |
| [semgrep](https://semgrep.dev) | SAST no código novo e no resultado do merge | "sem cobertura" |
| [OSV-Scanner](https://google.github.io/osv-scanner/) | CVE nova em dependência | "sem cobertura" |
| [TruffleHog](https://github.com/trufflesecurity/trufflehog) | confirma se um segredo está ativo (desligado por padrão: contata o provedor) | "pulou" |
| [Mergiraf](https://mergiraf.org) | separa conflito real de conflito só de linha | "sem cobertura" |
| Docker | testes do merge num container sem rede | roda local com ambiente limpo |
| `gh` (GitHub CLI, logado) | número, autor e título dos PRs | compara pelas branches, sem os nomes dos PRs |

## Princípios

- **Somente leitura, sempre.** O safemerge só indica, encontra e informa. Nunca escreve no remoto: não
  faz push, commit nem merge, não comenta, não aprova e não mergeia PR (a Action roda só com permissão de
  leitura, e um teste falha se alguém mudar isso). No seu computador, merges, testes e propostas rodam em
  cópias temporárias (`git worktree`).
- **Determinístico e testado.** O núcleo é TypeScript sem IA, sem dependências em produção, com 214
  testes, um cenário de aceitação com gabarito e uma verificação de todos os comandos (`npm run smoke`).
- **Evidência antes de bloquear.** Sem arquivo, linha e trecho, é aviso.
- **Cobertura explícita.** O relatório diz o que rodou, o que rodou parcialmente e o que ficou sem cobertura.
- **Sem nota de 0 a 100.** Não existe padrão para isso, e uma nota esconde o que não foi verificado.
- **IA propõe, nunca aplica.** E o que ela escreve é conferido contra o relatório.

## Perguntas frequentes

<details>
<summary><b>Aparece "aviso: gh não conseguiu listar PRs". É problema?</b></summary>

Não. O `gh` só serve para dar nome aos PRs (número, autor, título). A comparação com as outras branches
continua igual. Para os nomes aparecerem, rode `gh auth login`; para sumir com o aviso, use `--no-prs`.
</details>

<details>
<summary><b>O que significa "cobertura parcial" e "sem cobertura"?</b></summary>

*Parcial*: a ferramenta especializada não está instalada e o safemerge usou as regras internas dele
(menos regras). *Sem cobertura*: a verificação não rodou. O relatório nunca transforma isso em "0 problemas".
</details>

<details>
<summary><b>Ele altera minha branch, meu índice ou meus arquivos?</b></summary>

Não. O único lugar em que escreve é `.safemerge/runs/` (com `--save`), que se ignora no git sozinho, e
`.git/hooks/pre-push` se você pedir `install-hook`.
</details>

<details>
<summary><b>Funciona com qualquer linguagem?</b></summary>

Merge, outros PRs, testes no merge, segredos, workflows, lockfiles e migrações não dependem da linguagem.
As heurísticas de código (função removida, mesma função, domínio, riscos de produção) cobrem JS/TS, Python,
Go, Java/Kotlin e partes de Ruby, PHP e Dart.
</details>

<details>
<summary><b>Funciona no Windows?</b></summary>

Sim. É desenvolvido e testado no Windows, e o CI roda também em Linux e macOS. O `strace` só existe no Linux.
</details>

## Limitações conhecidas

- As heurísticas por nome (mesma função, função removida, domínio, riscos, código sem teste) podem errar;
  por isso avisam, mas não bloqueiam sozinhas.
- As integrações com gitleaks, zizmor, semgrep, OSV-Scanner, TruffleHog, Mergiraf e Docker foram testadas
  com as saídas no formato real de cada ferramenta.
- PRs de fork só entram na comparação se a branch existir no seu remoto.
- O contrato de API entre front e back é heurística por texto (rotas de Express, Fastify, Koa, Nest,
  FastAPI, Flask e Django; chamadas com fetch, axios e parecidos): avisa, não bloqueia.
- A ordem de merge é por repositório; entre repositórios, só as dependências de rota de API.

## Desenvolvimento

```bash
npm install
npm test                      # 214 testes
npm run typecheck
npm run smoke                 # roda todos os comandos e opções da CLI nos demos (47 verificações)
npm run test:complex          # cenário de produção com gabarito (acertividade e tempo)
node scripts/screenshots.mjs  # regenera as imagens deste README (Edge ou Chrome)
```

Contribuições são bem-vindas: abra uma issue com o caso (de preferência um repositório mínimo que reproduza)
ou um PR com teste.

## Apoie o projeto

O safemerge é gratuito e de código aberto. Se ele te poupou de um merge quebrado, o que mais ajuda é simples e leva menos de um minuto:

- ⭐ **Dê uma estrela** neste repositório: [github.com/joaocarpim/safe-merge](https://github.com/joaocarpim/safe-merge). É o que faz o projeto aparecer para mais gente.
- 👍 **Avalie a extensão** no VS Code Marketplace, com nota e um comentário curto: abra a [página da extensão](https://marketplace.visualstudio.com/items?itemName=JooVitorAparecidoCarpimdeSouza.safemerge&ssr=false#review-details), entre na aba **Ratings & Review** e clique em **Write a review**. Quem está procurando uma ferramenta decide olhando a nota.
- 📣 **Conte para o seu time** ou compartilhe nas redes: o link é `https://marketplace.visualstudio.com/items?itemName=JooVitorAparecidoCarpimdeSouza.safemerge`.
- 🐛 **Abra uma issue** quando algo errar, de preferência com um repositório mínimo que reproduza. Alarme falso e caso não coberto são os relatos mais valiosos.

## Licença

[MIT](LICENSE)
