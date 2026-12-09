# Changelog

Mudanças da CLI, da GitHub Action e da extensão do VS Code. Princípios que valem para todas: o veredito é
determinístico (mesmo commit, mesmo resultado), nenhuma IA decide nada, nada some em silêncio e o safemerge
nunca altera o repositório nem o remoto.

## 0.6.0

- **Confirmação de cada achado heurístico** antes de entrar no relatório (N+1 dentro do laço pela estrutura do
  bloco, HTTP sem timeout e sem padrão no arquivo, catch que não faz nada, rota sem autenticação em nenhum ponto do
  caminho, código sem teste que nenhum teste importa, JWT, senha fixa, HTML sem sanitizar): `confirmado` (sobe a
  confiança), `não confirmado` (vira observação, com o motivo) ou `não se aplica` (vai para "descartados na
  confirmação", com o motivo, em todas as saídas e como suppression no SARIF). Ordenação por gravidade e confiança.
- **Corrigidos, novos e continuam desde a análise anterior do PR**, pelo id estável de cada achado:
  `--compare-with <report.json | comentário anterior>` e `--format pr-comment` (comentário pronto, com um bloco
  oculto `<!-- safemerge:ids … -->` que a próxima análise lê; sem banco, sem servidor). A Action lê o comentário
  anterior só com GET e coloca o novo no resumo do job e na saída `comment-file`; o safemerge não publica nada
  e não resolve conversas do PR (quem quiser publicar usa um passo próprio). `--save` grava `report.pr-comment.md`.
- **Aceitos pelo time**: `.safemerge/aceitos.json` (ou `aceitos` na configuração), por id ou por regra + glob de
  caminho, com `motivo` e `ate` obrigatórios e `quem` opcional. O aceito sai do veredito e aparece em "aceitos
  pelo time" em todas as saídas (SARIF: suppression `accepted`); vencido o prazo, volta a contar com "aceite vencido
  em <data>". Segredo e conflito de merge não podem ser aceitos (erro claro). `safemerge aceitar SM-xxxx --motivo …
  --ate …` só imprime o bloco para colar: o safemerge não escreve arquivos. Na comparação com a análise anterior, o
  que foi aceito aparece como "aceito pelo time", não como "corrigido".
- **`/safemerge` no comentário do PR** (`comando: true` na Action, exemplo em `docs/exemplos/safemerge-comando.yml`):
  `/safemerge` analisa agora, `/safemerge sempre` a cada push, `/safemerge parar` desliga. Só acesso de escrita
  dispara; em fork, só mantenedores e sem testes. O "sempre" é relido dos comentários a cada push (nada é guardado)
  e a resposta vai para o resumo do job (sem reação, comentário ou label). Decisão em `safemerge comando-pr`.
  Novas entradas `comando` e `install-command` (só roda quando os testes vão rodar), saída `ran`.
- **Frágil por perto (não bloqueia)**: para os arquivos que a branch mexe, avisa quando já não têm teste (nem com o
  nome, nem mencionados por um teste), quando as regras internas acham um problema antigo na versão do destino
  (com o id) e quando tiveram muitos commits de correção recentes no destino (`fragile.fixDays`, padrão 90 dias;
  `fragile.minFixes`, padrão 3). No máximo `fragile.max` (10) arquivos, ordenados por quanto a branch mexe. Nunca
  muda o veredito. Aparece no terminal, no Markdown, no HTML, no pedido para IA e na extensão.
- **Pedido para IA completo**: `--format prompt` traz também o que mudou desde a análise anterior, os aceitos pelo
  time, os descartados na confirmação e o frágil por perto.
- **Action em PR de fork**: a branch do fork é buscada por `pull/N/head` (antes, `git fetch origin <branch>` falhava).
- **Extensão: Analisar branch pergunta antes de analisar**: local ou remoto, depois os repositórios da pasta (front,
  back ou os dois), depois uma ou várias branches marcadas e ▷ Analisar; só as marcadas são analisadas. Várias viram um documento sem título com o texto de solução de cada uma
  (o que bloqueia primeiro; erro de análise aparece, não some). A extensão não grava mais nada: "Aplicar" virou
  "Ver mudança e gerar pedido" (lado a lado com a proposta verificada e um pedido com os passos).

## 0.5.0

- Remoto × local (`safemerge sync`), segurança com urgência e "como corrigir sem perder a função", segurança do
  projeto, migrações Django/Alembic que partem da mesma, branch duplicada e PR já mergeado fora dos alertas,
  comparação com a análise anterior, origem dos destinos (remoto atualizado ou não) e `--head origin/<branch>`.
