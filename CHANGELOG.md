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

## 0.5.0

- Remoto × local (`safemerge sync`), segurança com urgência e "como corrigir sem perder a função", segurança do
  projeto, migrações Django/Alembic que partem da mesma, branch duplicada e PR já mergeado fora dos alertas,
  comparação com a análise anterior, origem dos destinos (remoto atualizado ou não) e `--head origin/<branch>`.
