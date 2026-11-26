# Arquivo estático das eleições 2026 (sem backend)

## Por quê

As eleições de 2026 acabaram. Manter API + Postgres no Railway custa dinheiro sem uso. O site
deve continuar no ar com os resultados oficiais finais, servido só pelo GitHub Pages, até a
próxima eleição, quando sai uma versão nova com backend.

## Objetivos

- Railway desligado (api, worker, demo, Postgres); custo zero.
- Site continua em eleicoes.lucianookdp.dev com dados reais finais dos 2 turnos.
- Leve: dezenas de MB, não centenas.
- Código de API/worker/coletor intacto no repositório para reativar.
- Backup completo do banco antes de desligar.

## Não-objetivos

- Atualizar dados (nada consulta o TSE).
- Manter recursos que só servem durante a apuração ao vivo.

## Anti-objetivos

- Perder dados: nada é desligado antes de o dump estar salvo e conferido.
- Página quebrada ou vazia: o que saiu mostra uma tela de "em manutenção", nunca erro.

## Abordagens consideradas

1. **Snapshot JSON estático (escolhida).** Um script percorre a API uma última vez e grava as
   respostas como arquivos JSON no build do site; `lib/api.ts` lê esses arquivos em modo
   arquivo. Zero servidor, rápido, grátis.
2. API rodando em serviço grátis com SQLite/dump. Ainda é um servidor para manter e pode dormir
   ou sair do ar; descartada.
3. Snapshot completo (todas as cidades × todos os cargos, todos os candidatos, linha do tempo
   inteira). Centenas de MB, perto do limite do Pages; descartada.

## O que fica (dados finais, 1º e 2º turno)

- Início / Brasil: presidente, mapa, cargos.
- 27 estados + exterior: governador, senadores, deputados (federal e estadual).
- Bancadas eleitas; telão com o resultado final.
- Página de candidato: presidente, governadores, senadores e deputados **eleitos**, com foto.
- Municípios: presidente, governador e senador por cidade.
- Busca (cidades e candidatos com página) via índice local no navegador.
- Sobre, Como funciona, Transparência (congelada).
- Linha do tempo: só a curva da apuração.

## O que sai → tela "em manutenção"

Comparar estados, Bastidores, Polymarket, "voltar a um horário" da linha do tempo, deputados
por município, página de candidato não eleito. Cada um mostra uma tela padrão: "Esta parte do
site está em manutenção até a próxima eleição" + link para o resultado final. Contador de
leitores ao vivo e de visitas somem sem aviso (não são páginas).

## Como (decisões do construtor)

- Flag de build `NEXT_PUBLIC_ARCHIVE=1`. Com ela, `api()` busca `${BASE_PATH}/data/<rota>.json`
  em vez da API; sem ela, tudo como hoje (para a próxima eleição basta remover a flag).
- Script `scripts/snapshot-archive.ts` gera `apps/web/public/data/...` e as fotos usadas;
  roda uma vez contra a API em produção. Os JSON gerados são commitados.
- Realtime, `countVisit` e `setDataVersion` viram no-op em modo arquivo.
- Workflow `health.yml` passa a checar só o site; `pages.yml` builda com a flag.
- Backup: `pg_dump -Fc` do Postgres do Railway em pasta local fora do git (ex.
  `C:\dev\eleicoes-backups`), conferido com `pg_restore --list`.
- Depois do site estático publicado e conferido: desligar/remover api e Postgres no Railway
  (com confirmação do dono). `docs/deployment.md` ganha a seção "Arquivo estático" e como voltar.
- Aproveitar para corrigir o E2E do CI que falha desde o PR 32, se for barato.

## Deixado ao construtor

Formato exato dos caminhos JSON, layout da tela de manutenção (seguir o visual do site),
quais rotas da busca entram no índice.
