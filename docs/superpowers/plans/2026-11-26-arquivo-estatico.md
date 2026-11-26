# Arquivo estático 2026 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O site em eleicoes.lucianookdp.dev funciona só com arquivos estáticos (GitHub Pages), com os resultados finais de 2026, sem API nem Postgres.

**Architecture:** Um script percorre a API rodando **localmente** contra o backup restaurado
(`eleicoes_archive` no Postgres local, porta 55433) e grava as respostas como JSON em
`apps/web/public/data/`. Com `NEXT_PUBLIC_ARCHIVE=1` no build, `api()` em `apps/web/lib/api.ts`
lê esses arquivos via `archiveFetch`; o que não tem arquivo vira uma tela "em manutenção".
Sem a flag, tudo funciona como hoje (próxima eleição).

**Tech Stack:** Next 16 (export estático), TanStack Query, Vitest, Fastify API, Postgres 16 local, Node 22+.

**Spec:** `docs/superpowers/specs/2026-11-26-arquivo-estatico-design.md`

## Global Constraints

- Flag de build: `NEXT_PUBLIC_ARCHIVE=1`. Sem ela, comportamento atual inalterado.
- Dados em `apps/web/public/data/` (servidos em `${NEXT_PUBLIC_BASE_PATH}/data/...`), JSON minificado.
- Orçamento: `apps/web/public/data` ≤ 150 MB no total; o script falha acima disso.
- Rodadas: `2026-1` e `2026-2`.
- Texto da manutenção (exato): título "Em manutenção até a próxima eleição"; corpo "Esta parte do site volta na próxima eleição. Os resultados finais de 2026 continuam disponíveis." + link "Ver resultado final" para `/eleicao/`.
- Nada no Railway é usado; o backup fica em `C:\dev\eleicoes-backups` (fora do git).

## Review Focus

1. Página de candidato não eleito / de deputado via link antigo → tela de manutenção, nunca "erro" nem spinner infinito (ApiError 404 com `code: 'archived'` tratado em candidate-view).
2. Município com cargo de deputado na URL (`?cargo=deputado-federal`) → cai no presidente, sem erro.
3. Busca com acentos/maiúsculas ("sao paulo", "SÃO PAULO") acha "São Paulo" no índice local.
4. Lista de cidades de um estado com "Mostrar mais" até o fim (SP, 645 cidades) e busca por nome nessa lista.
5. `NEXT_PUBLIC_BASE_PATH` não vazio: arquivos buscados em `${basePath}/data/...`.

---

### Task 1: Mapa rota → arquivo e `archiveFetch`

**Files:**
- Create: `apps/web/lib/archive.ts`
- Modify: `apps/web/lib/api.ts` (`api()`, `countVisit`, `setDataVersion`)
- Test: `apps/web/test/archive.test.ts`

**Interfaces:**
- Produces:
  - `export const ARCHIVE: boolean` (= `process.env.NEXT_PUBLIC_ARCHIVE === '1'`)
  - `export function archiveFile(path: string): string | null` — caminho relativo a `/data`, ou null se a rota não existe no arquivo
  - `export async function archiveFetch<T>(path: string): Promise<T>` — lança `ApiError(404, 'archived')` quando `archiveFile` dá null ou o arquivo não existe
  - `export function normalize(s: string): string` (minúsculas, sem acento) — usado pela busca e lista de cidades
- Mapeamento (`<id>` = `2026-1|2026-2`, query na ordem que vier):
  - `/api/elections` → `elections.json`; `/api/elections/<id>` → `<id>/round.json`
  - `/api/elections/<id>/{overview,benches,timeline,occurrences}` → `<id>/<nome>.json`
  - `/api/elections/<id>/events?limit=N` → `<id>/events.json` (fatiado para N)
  - `.../states/<uf>` → `<id>/states/<uf>.json`; `.../offices/<o>/states` → `<id>/offices/<o>.json`
  - `.../states/<uf>/cities/<code>` → `<id>/cities/<uf>/<code>.json`
  - `.../states/<uf>/cities?...` → `<id>/cities/<uf>.json` (lista inteira; paginação/filtro no cliente, Task 2)
  - `.../results?area=<a>&office=<o>[&limit=L]`: área de estado/BR → `<id>/results/<a>/<o>.json`; área de cidade (`<uf>-<code>`) → resolvido a partir do arquivo da cidade (`results.find(r => r.office.slug === o)`), 404 `archived` se não houver
  - `.../series?office=<o>&area=<a>` → `<id>/series/<a>/<o>.json`
  - `.../candidates/<o>/<n>[/areas][?uf=<uf>]` → `<id>/candidates/<o>/<n>[-<uf>][.areas].json`
  - `.../search?q=` → tratado na Task 2 (índice)
  - `compare`, `timeline?at=`, `operations`, `photos/...` (fotos vão por URL estática, ver Task 3), `realtime`, `visit`, qualquer outra → null

- [ ] **Step 1: Testes** — `archiveFile` para cada linha da tabela acima (ex.: `archiveFile('/api/elections/2026-1/results?area=sp&office=governador')` → `'2026-1/results/sp/governador.json'`; `archiveFile('/api/elections/2026-1/compare?states=sp,rj')` → `null`; `archiveFile('/api/elections/2026-1/candidates/deputado-federal/1234?uf=sp')` → `'2026-1/candidates/deputado-federal/1234-sp.json'`); `normalize('São PAULO')` → `'sao paulo'`.
- [ ] **Step 2:** `pnpm --filter @eleicoes/web test` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `archive.ts`; em `api()`, `if (ARCHIVE) return archiveFetch<T>(path)` antes de qualquer fetch; `countVisit` e `setDataVersion` viram no-op com `ARCHIVE`. `archiveFetch` usa `fetch(\`${basePath}/data/${file}\`)` com `basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? ''`, cacheando em memória por arquivo (o arquivo da cidade serve várias chamadas de `results`).
- [ ] **Step 4:** testes PASS; `pnpm --filter @eleicoes/web typecheck` sem erros.
- [ ] **Step 5:** Commit `feat(web): archive mode reads results from static files`.

### Task 2: Busca local e lista de cidades no cliente

**Files:**
- Modify: `apps/web/lib/archive.ts`
- Test: `apps/web/test/archive.test.ts`

**Interfaces:**
- Consumes: `archiveFetch`, `normalize` (Task 1)
- Produces:
  - `export function searchIndex(index: SearchHitDTO[], q: string, limit = 12): SearchHitDTO[]` — itens cujo `normalize(label)` contém `normalize(q)`; primeiro os que começam com o termo, depois `kind` na ordem state, city, candidate, party, office; arquivo `<id>/search.json`
  - `export function pageCities(rows: CityRowDTO[], opts: { q?: string; sort: string; page: number; pageSize?: number }): Paginated<CityRowDTO>` — `pageSize` padrão 30; filtro por `normalize(name)` começando com/contendo `q`; `sort === 'name'` ordena por `localeCompare('pt-BR')`, `'default'` mantém a ordem do arquivo (a ordem padrão da API); outros sorts → como `'default'`
  - `archiveFetch` passa a responder `search?q=` e `states/<uf>/cities?...` usando essas funções

- [ ] **Step 1: Testes** — `searchIndex` acha "São Paulo" com "sao paulo" e com "SÃO", e põe estado antes de cidade de mesmo nome; `pageCities` com 645 linhas: página 22 tem 15 itens, `total` 645; `q: 'aguas'` acha "Águas da Prata".
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(web): local search and city list in archive mode`.

### Task 3: Script de snapshot

**Files:**
- Create: `scripts/snapshot-archive.ts` (roda com `node --experimental-strip-types`, como os outros scripts do repo; se não houver padrão, `tsx`)
- Modify: `.gitignore` (nada: os JSON são commitados), `package.json` raiz: script `"snapshot:archive"`

**Interfaces:**
- Consumes: os nomes de arquivo de `archiveFile` (Task 1) — o script **importa** `archiveFile` para gravar exatamente onde o site vai ler.
- Entrada: `API=http://localhost:4000` (API local contra `eleicoes_archive`); saída: `apps/web/public/data/`.

O que baixar, para cada rodada `2026-1` e `2026-2` (via `/api/elections/<id>` saber cargos e estados):
- `elections`, `round`, `overview`, `benches`, `timeline` (sem `at`), `occurrences`, `events?limit=50`
- `states/<uf>` para as 27 UFs + `zz`; `offices/<o>/states` para cargos com estados
- `results?area=<br|uf|zz>&office=<o>` para todos os cargos de cada área, com `limit` igual ao maior que a UI pede (ver `results.tsx` "Mostrar mais"; se for "todos", baixar sem limite máximo)
- `series?office=<o>&area=<a>` só para cargos majoritários, áreas BR e UFs
- `states/<uf>/cities?sort=default&pageSize=100&page=1..n` concatenado em `cities/<uf>.json` (só `items`)
- `states/<uf>/cities/<code>` para todas as cidades, **removendo de `results` os cargos proporcionais** (deputado federal/estadual/distrital) antes de gravar
- Candidatos com página: presidente, governadores, senadores e deputados **eleitos** (lista vinda de `benches` e dos `results` de UF com `elected`): `candidates/<o>/<n>?uf=` e `/areas`
- `search.json`: estados, cidades (de `cities/<uf>.json`) e os candidatos com página, no formato `SearchHitDTO`
- Fotos: dos candidatos com página → `data/photos/<id>/<key>.jpg`; o site em modo arquivo monta a URL da foto como `${basePath}/data/photos/<round>/<key>.jpg` (ajustar os 3 lugares que usam `${API_URL}/api/elections/.../photos/...`, buscar com grep).
- Ao fim: imprimir total por pasta e **falhar se > 150 MB**.

- [ ] **Step 1:** Subir API local: `DATABASE_URL=postgres://postgres@127.0.0.1:55433/eleicoes_archive CORS_ORIGINS=* PORT=4000 node apps/api/dist/main.js` (após `pnpm build`); `curl localhost:4000/api/health` → `{"status":"ok"...}`.
- [ ] **Step 2:** Implementar o script; rodar `pnpm snapshot:archive`.
- [ ] **Step 3:** Conferir: `apps/web/public/data/2026-1/overview.json` igual (`diff` após `jq -S`) ao que a API de produção devolvia — usar `C:\dev\eleicoes-backups\live-samples\` (amostras salvas antes de desligar o Railway); tamanho total ≤ 150 MB.
- [ ] **Step 4:** Commit do script e dos dados `chore(web): 2026 archive data`.

### Task 4: Telas em manutenção e UI do modo arquivo

**Files:**
- Create: `apps/web/components/maintenance.tsx` (`export function Maintenance()`) com o texto exato das Global Constraints, visual dos estados vazios do site (`components/ui.tsx`)
- Modify:
  - `app/(site)/eleicao/comparar/page.tsx`, `.../bastidores/page.tsx`, `app/(site)/polymarket/page.tsx`: `if (ARCHIVE) return <Maintenance />`
  - `components/history-view.tsx`: sem seletor de horário (`useTimelineAt` desabilitado) com `ARCHIVE`
  - `components/city-view.tsx`: só cargos majoritários na lista de cargos com `ARCHIVE`; cargo proporcional na URL → primeiro majoritário
  - `components/candidate-view.tsx`: `error.message === 'archived'` → `<Maintenance />`
  - `components/state-view.tsx`: com `ARCHIVE`, opções de ordenação só "padrão" e "nome"; sem filtros candidato/líder/"mudou"
  - `components/shell.tsx` / `lib/realtime.tsx`: com `ARCHIVE`, `RealtimeProvider` não abre `EventSource` e informa conexão `'live'` estável (nada de "Sem conexão"); remover contador de leitores ao vivo e links para Comparar/Bastidores/Polymarket do menu
  - `app/layout.tsx`: com `ARCHIVE`, o script `__early` busca `${basePath}/data/elections.json` e `.../<round>/overview.json` (mesma chave de path da API, valor vindo do arquivo) — ou é desligado se isso complicar
- [ ] **Step 1:** Teste Playwright novo `apps/web/e2e/archive.spec.ts` contra `serve out` com build `NEXT_PUBLIC_ARCHIVE=1`: `/eleicao/comparar/` mostra "Em manutenção até a próxima eleição"; `/` mostra o presidente eleito; `/eleicao/municipio/?uf=sp&city=71072` mostra presidente e nenhum "Deputado"; busca "sao paulo" lista São Paulo; candidato inexistente mostra manutenção; nenhuma requisição para `railway.app` (via `page.on('request')`).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS, e `pnpm --filter @eleicoes/web test` e `typecheck` verdes.
- [ ] **Step 5:** Commit `feat(web): maintenance screens and archive-mode UI`.

### Task 5: CI, deploy e documentação

**Files:**
- Modify: `.github/workflows/pages.yml` (env `NEXT_PUBLIC_ARCHIVE: '1'`, sem `NEXT_PUBLIC_API_URL`), `.github/workflows/health.yml` (só confere o site: `/`, `/data/2026-2/overview.json` → 200), `.github/workflows/ci.yml` (job E2E de demo: desativar com `if: false` e comentário "modo arquivo; reativar na próxima eleição"; adicionar o `archive.spec.ts` ao job de build), `docs/deployment.md` (seção "Arquivo estático (desde 26/11/2026)": onde está o backup, como restaurar, como voltar ao modo ao vivo), `README.md` (uma linha: site em modo arquivo)
- [ ] **Step 1:** `pnpm -w lint && pnpm -w typecheck && pnpm -w test` verdes.
- [ ] **Step 2:** Commit, push do branch, PR. Após merge, conferir o deploy do Pages e o site no ar sem chamadas ao Railway.
