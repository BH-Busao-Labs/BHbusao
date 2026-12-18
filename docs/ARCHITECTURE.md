# Arquitetura — BH Busão

Software livre de mobilidade urbana para Belo Horizonte/MG, local-first: sem backend próprio
hospedado, sem Firebase/Supabase/VPS e funcionando offline depois da sincronização dos dados.
Os serviços embutidos escutam exclusivamente em `127.0.0.1`.

## Monorepo (npm workspaces)

| Diretório | Papel |
| --- | --- |
| `packages/core` | Núcleo compartilhado: domínio, GTFS, adaptadores PBH, calendário, planejadores (A*, CSA) e utilitários geo. |
| `apps/web` | Web/PWA: Vite + React + Leaflet. Catálogo, planejamento, partidas, mapa, favoritos e histórico. |
| `apps/desktop` | Electron 45 que embute o serviço local (`utilityProcess`) e o build Web. |
| `apps/android` | App Kotlin: WebView + servidor local NanoHTTPD + SQLite + provisionador GTFS + Planner Kotlin. |
| `apps/ios` | App SwiftUI: SQLite3 nativo, provisionador GTFS, `PlanCore` e MapKit. |
| `site` | Portal institucional em Astro (GitHub Pages). |
| `scripts` | Importador GTFS→SQLite, serviço local Node de referência, utilitários de build/teste. |
| `tests/fixtures` | Fixtures compartilhadas entre TypeScript, Kotlin e Swift. |

## Núcleo compartilhado (`packages/core`)

- `domain/models.ts` — modelos canônicos (`Line`, `Stop`, `Itinerary`, `Schedule`,
  `VehiclePosition`, `Alert`, `TripPlan`, `Favorite`, `HistoryEntry`, `AppSettings`).
- `geo/geo.ts` — `haversineMeters`, `bearingDeg`, `BH_BOUNDS`, `withinBH`, `normalizeText`,
  `dataFreshness`.
- `data/gtfs.ts` — parsing CSV GTFS e `parseGtfsTime` (horas podem passar de 24).
- `data/pbh.ts` — adaptadores do feed oficial PBH:
  - `parseJsonFeed` (`?param=D`), `parseCsvFeed` (`?param=C`, separador `;`, decimal vírgula)
    e `parseLogFeed` (formato `<K=V;K=V;...>`).
  - `parseLineConversionCsv` para `bhtrans_bdlinha.csv` (`NumeroLinha;Linha;Nome`).
  - `NL` é o código interno da linha (convertido via bdlinha); `EV` **nunca** é usado como
    fallback de linha (no feed real `EV` é constante por consórcio enquanto `NL` varia).
  - Filtros: coordenadas dentro de BH, posição com no máximo 10 min de idade, registro mais
    recente por veículo; `freshnessFor` classifica `current`/`delayed`/`stale`/`unavailable`.
- `transport/calendar.ts` — serviços ativos por data (calendar + calendar_dates, exceções
  positivas/negativas).
- `transport/astar.ts` — planejador temporal sobre conexões GTFS, com `PlannerProvider`
  (consultas sob demanda), estados `(parada, viagens)` multi-rótulo, `maxWait`, buffer apenas
  na troca de viagem, janela, horários > 24h e continuidade real da viagem.
- `transport/csa.ts` — Connection Scan Algorithm.
- `transport/planner.ts` — planejador de grafo de paradas (Dijkstra com penalidade de
  transbordo); usado em utilitários e comparação com a referência exaustiva.

## Dados oficiais

| Fonte | Endpoint/arquivo | Formato |
| --- | --- | --- |
| GTFS estático | `https://s3.amazonaws.com/mobilibus-uploads/gtfs/GTFSBHTRANS.zip` | ZIP/CSV |
| Tempo real | `https://temporeal.pbh.gov.br/?param=D` (JSON), `?param=C` (CSV), LOG | JSON/CSV/LOG |
| Conversão de linhas | `bhtrans_bdlinha.csv` (CKAN PBH) | CSV `;` |
| Política | `https://ckan.pbh.gov.br/api/3/action/package_show?id=gtfs` | catálogo |

Licença dos dados: CC-BY (PBH). O GTFS suplementar está desativado no catálogo oficial no
momento; o feed de tempo real foi bloqueado por WAF no ambiente de desenvolvimento (amostras
reais preservadas em fixtures para testes).

## Banco SQLite operacional

Construído fora do git por `scripts/gtfs-to-sqlite.mjs` (Node ≥ 22.5, `node:sqlite`):

- Tabelas: `agency`, `routes`, `stops`, `trips`, `stop_times`, `shapes`, `calendar`,
  `calendar_dates`.
- Tabelas materializadas no import: `connections` (pares consecutivos de cada viagem com
  serviço, linha, sentido, partida e chegada) e `departures` (partida por parada/viagem).
- Índices de consulta: `connections(from_stop, service_id, dep)`, `connections(trip_id)`,
  `connections(service_id, dep)`, `departures(stop_id, service_id, dep)`, entre outros.
- O aplicativo nunca carrega milhões de conexões na memória: planejamento e partidas são
  consultas indexadas sob demanda.

## Plataformas

### Web/PWA (`apps/web`)

Vite + React + Leaflet. Páginas: Início, Linhas, Detalhe da linha, Paradas, Detalhe da parada
(próximas partidas), Viagens (planejamento com mapa do itinerário), Mapa (veículos com idade e
estado), Favoritos e Ajustes. Dados estáticos do GTFS em `public/data`; favoritos/histórico
ficam apenas no armazenamento local. `lib/bridge.ts` fala com o serviço local quando presente
(`window.BHBusao` no WebView nativo ou `BHBUSAO_TOKEN` injetado pelo serviço Node), usando
`/api/v1/...`; sem serviço local a página informa explicitamente a indisponibilidade.

### Desktop (`apps/desktop`)

Electron 45. O serviço local (build do `scripts/local-api.mjs` + core + web) roda em
`utilityProcess`, escuta `127.0.0.1` com porta dinâmica e token em memória, e a janela carrega
o app servido por ele. `scripts/prepare-desktop-service.mjs` valida e monta o bundle
`apps/desktop/service` (empacotado fora do asar). A base SQLite é lida do diretório de dados do
usuário; sem base instalada o planejamento informa indisponibilidade em vez de inventar dados.

### Android (`apps/android`)

- `MainActivity` carrega a UI compartilhada em `WebView` servida por `LocalServer`, com tela de
  progresso do provisionamento (download, validação, importação, materialização, verificação)
  e "Tentar novamente" em caso de falha.
- `LocalServer` (NanoHTTPD) em `127.0.0.1`: valida `Host`/`Origin`, exige bearer token com
  escopos (`TRANSPORT_READ`, `GEO_READ`, `TRIP_PLAN`, `ADMIN`), rate limit e limite de corpo.
  Endpoints `/api/v1/status|lines|stops|stops/:id/departures|plan|vehicles` com o mesmo
  contrato de `scripts/local-api.mjs`.
- `data/GtfsDatabase.kt` acessa a base SQLite real (somente leitura) com consultas indexadas;
  `PlannerSqliteProvider` alimenta o `Planner` Kotlin.
- `data/GtfsProvisioner.kt` baixa o GTFS oficial via HTTPS, valida o ZIP, importa em SQLite
  temporário, materializa conexões/partidas com SQL portátil (sem window functions), cria
  índices, roda `integrity_check` e faz a troca atômica com backup/rollback.
- `data/VehicleFeed.kt` normaliza o feed PBH para o mapa (`NL` → bdlinha, idade, estado,
  limites de BH, último registro por veículo).
- Segurança em `security/` (`TokenStore`, `Scope`, `RateLimiter`).

### iOS (`apps/ios`)

- SwiftUI. `AppStore` centraliza o ciclo da base (`GtfsState`: preparando/provisionando com
  progresso real/pronto/falha) e expõe catálogo, planejamento e próximas partidas.
- `Services/GtfsDatabase.swift` — SQLite3 C API, somente leitura, com lock de thread,
  serviços ativos, consultas indexadas de conexões/viagens/partidas, catálogo e
  `PlannerSQLiteProvider`.
- `Services/GtfsProvisioner.swift` — leitor ZIP próprio (Compression framework), SHA-256
  (CryptoKit), importação streaming, materialização, índices, `integrity_check`, VACUUM,
  troca atômica com rollback e metadados de proveniência em Application Support.
- `Services/PlanCore.swift` — planejador multi-rótulo com `PlannerProvider` (mesma semântica
  de Kotlin/TS).
- Telas: Viagens (busca de paradas, data/hora, resultado detalhado e mapa MapKit do
  itinerário), Paradas (próximas partidas), Mapa (veículos), Linhas, Veículos, Favoritos e
  Ajustes.

## Contratos entre plataformas

O core TypeScript é a fonte de verdade dos contratos. Android e iOS reimplementam as mesmas
regras em Kotlin/Swift (chaves do feed `NV`, `NL`, `HR`, `LT`, `LG`, `VL`, `SV`, `DT`;
validações de BH, frescor e normalização; tabela bdlinha). A equivalência dos planejadores é
verificada por fixtures compartilhadas em `tests/fixtures/planner-fixtures.json`, incluindo
casos de `maxWait` e estados não dominados.

## Segurança

- Serviços locais apenas em `127.0.0.1` (nunca `0.0.0.0`).
- Token bearer com escopos, TTL, renovação e revogação; entregue ao WebView legítimo via
  `JavascriptInterface`, nunca em URL.
- Validação de `Host` e `Origin`; CORS restrito à origem loopback; `Cache-Control: no-store`.
- Rate limit por cliente e limite de corpo.
- Sem segredos embutidos; nenhum dado pessoal sai do dispositivo.

## Provisionamento e offline

1. Primeira abertura: base ausente → download HTTPS da fonte oficial.
2. SHA-256 e validação do ZIP (arquivos obrigatórios).
3. Importação transacional para um SQLite temporário + tabelas materializadas + índices.
4. `PRAGMA integrity_check` e contagem mínima.
5. Troca atômica preservando a última base válida (backup/rollback) e recuperação de
   interrupções.
6. Depois disso, catálogo, horários, partidas e planejamento funcionam offline.

## Testes

- Core: `npm test -w @bhbusao/core` (PBH, CSA, calendário, A*, fixtures compartilhadas,
  tempo real).
- Android: `gradle testDebugUnitTest` (Planner, parsers) e `connectedDebugAndroidTest`
  (`GtfsDatabaseTest`, `TripEndToEndTest` GTFS→SQLite→Planner→API, `WebViewEndToEndTest`
  na WebView real).
- iOS: `xcodebuild ... test` (PlanCore via fixtures, GtfsDatabase, provisioner, planner
  sobre SQLite).
- Web/site: `npm run build -w @bhbusao/web`, `npm run build -w @bhbusao/site`.

## CI/CD

GitHub Actions: `ci.yml` (core, web, site, SBOM, audit), `deploy-site.yml` (Pages),
`desktop.yml` (build Linux/Windows/macOS), `android.yml` (unit + instrumentado),
`ios.yml` (XcodeGen + XCTest + build).

## Limitações conhecidas

- Feed de tempo real bloqueado por WAF no ambiente de desenvolvimento (parsers validados com
  amostras oficiais reais).
- GTFS suplementar desativado no catálogo oficial no momento.
- Releases/empacotamento final suspensos por diretiva do projeto até a conclusão funcional.
