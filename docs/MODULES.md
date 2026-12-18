# Referência de módulos — BH Busão

Mapa fiel dos arquivos e responsabilidades do repositório. Para a visão geral, veja
`docs/ARCHITECTURE.md`; para fontes e qualidade dos dados, `docs/DATA_SOURCES.md` e
`docs/DATA_QUALITY.md`.

## `packages/core` — núcleo compartilhado (TypeScript)

| Arquivo | Responsabilidade |
| --- | --- |
| `src/domain/models.ts` | Modelos canônicos de domínio (`Line`, `Stop`, `Itinerary`, `Schedule`, `VehiclePosition`, `Alert`, `TripPlan`, `Favorite`, `HistoryEntry`, `AppSettings`). |
| `src/geo/geo.ts` | Utilitários geográficos: `haversineMeters`, `bearingDeg`, `BH_BOUNDS`, `withinBH`, `normalizeText`, `dataFreshness`. |
| `src/data/gtfs.ts` | Parsing de CSV GTFS (`parseCsv`) e horários (`parseGtfsTime`, horas > 24). |
| `src/data/pbh.ts` | Adaptadores oficiais PBH: `parseJsonFeed` (`?param=D`), `parseCsvFeed` (`?param=C`, `;` e vírgula decimal), `parseLogFeed` (`<K=V;...>`), `parseLineConversionCsv`, `parseRecord`, `parseHr`, `freshnessFor`, `toVehiclePosition`. `NL` é o código interno da linha; `EV` nunca é fallback. |
| `src/transport/calendar.ts` | `activeServicesOn` — serviços ativos por data usando `calendar` + `calendar_dates` (exceções 1/2). |
| `src/transport/astar.ts` | `planJourney(provider, opts)` — Dijkstra/A* temporal sobre conexões GTFS com estados `(parada, viagens)` multi-rótulo, `maxWaitSec`, `transferBufferSec`, `windowSec`, `maxRides`, horários > 24h, continuidade real da viagem, pais por chave de estado e fusão de pernas contínuas. |
| `src/transport/csa.ts` | Connection Scan Algorithm (referência alternativa). |
| `src/transport/planner.ts` | Planejador de grafo de paradas (Dijkstra com penalidade de transbordo) e utilitários de paradas próximas. |
| `tests/*.test.mjs` | `pbh`, `csa`, `calendar`, `astar` (inclui referência exaustiva e regressões `maxWait`/multi-rótulo), `fixtures` (consumo de `tests/fixtures/planner-fixtures.json`), `realtime`. |

## `tests/fixtures`

| Arquivo | Conteúdo |
| --- | --- |
| `planner-fixtures.json` | Casos sintéticos compartilhados entre TypeScript, Kotlin e Swift (viagem direta com transbordo, sem serviço, buffer, pós-meia-noite > 24h, destino inalcançável). |
| `realtime/*` | Amostras reais do feed oficial PBH (JSON, CSV, LOG) usadas nos testes dos parsers. |

## `scripts` — ferramentas de dados e serviço local

| Arquivo | Responsabilidade |
| --- | --- |
| `gtfs-to-sqlite.mjs` | Importador oficial GTFS → SQLite (Node ≥ 22.5, `node:sqlite`): cria tabelas base, `connections` e `departures` materializadas, índices e `ANALYZE`. |
| `local-api.mjs` | Serviço HTTP local de referência em `127.0.0.1`: token bearer, validação `Host`/`Origin`, CORS restrito, endpoints `/api/v1/status|lines|stops|stops/:id/departures|plan|vehicles`, poller single-flight de veículos com cache de 20 s e snapshot persistido, serve o build Web injetando o token no HTML em memória. |
| `prepare-desktop-service.mjs` | Monta e valida o bundle do serviço local para o Electron (`local-api`, `core/dist`, build Web). |
| `plan-fast.mjs`, `next-departures.mjs` | Utilitários de benchmark/consulta sobre o SQLite operacional. |
| `gradle-ci-retry.sh` | Repete apenas falhas transitórias de resolução do Gradle no CI (HTTP 429), sem mascarar falhas reais. |

## `apps/web` — Web/PWA (Vite + React + Leaflet)

| Área | Arquivos |
| --- | --- |
| Dados locais | `src/lib/gtfs.ts` (carregamento do catálogo e detalhes de linhas), `public/data/` (JSONs compactos do GTFS e `bdlinha.json`). |
| Ponte com serviço local | `src/lib/bridge.ts` (`apiFetch`, `localFetch`, token da bridge nativa ou `BHBUSAO_TOKEN`), favoritos/histórico no armazenamento local. |
| Páginas | `Home`, `Lines`, `LineDetail`, `Stops`, `StopDetail` (próximas partidas), `Trip` (planejamento + mapa do itinerário), `MapPage` (veículos, filtro, idade, estado), `Favorites`, `Settings`, `MapPage`, `NotFound`. |
| Rotas | `src/App.tsx` / `src/main.tsx`. |

Sem serviço local (site estático), as páginas que dependem da API exibem indisponibilidade
explícita em vez de dados simulados.

## `apps/desktop` — Electron

| Arquivo | Responsabilidade |
| --- | --- |
| `src/main.js` | Janela Electron; inicia o serviço local via `utilityProcess` com porta dinâmica em `127.0.0.1` e token em memória; health check; encerramento no `before-quit`. |
| `scripts/prepare-desktop-service.mjs` | Gera `apps/desktop/service` (fora do asar). |
| `electron-builder` config | Empacotamento (fase de distribuição suspensa por diretiva). |

## `apps/android` — app Kotlin

| Arquivo | Responsabilidade |
| --- | --- |
| `MainActivity.kt` | Carrega a WebView com a UI compartilhada; exibe progresso real do provisionamento (etapas e percentual apenas quando mensurável); botão "Tentar novamente"; bridge `BHBusao` com origem e token de sessão; fecha SQLite e servidor no `onDestroy`. |
| `LocalServer.kt` | NanoHTTPD em `127.0.0.1`; valida `Host`/`Origin`; bearer token com escopos; rate limit; `/api/v1/status`, `/lines`, `/stops`, `/stops/:id/departures`, `/plan`, `/vehicles`; fuso `America/Sao_Paulo`; serve ativos Web. |
| `planner/Planner.kt` | `Connection`, `PlannedLeg`, `PlannedJourney`, `PlannerProvider`, `InMemoryPlannerProvider`, `PlanOptions`, `Planner.planJourney` — Dijkstra temporal multi-rótulo com `PriorityQueue`, dominância segura apenas quando a janela do rótulo anterior alcança `windowEnd`, pais por chave de estado, continuidade real da viagem, buffer só na troca. |
| `data/GtfsDatabase.kt` | `GtfsDatabase` (somente leitura): `activeServices(date)`, `connectionsFrom`, `tripConnections`, `departures`, `searchLines`, `searchStops`, `tripRoute`, `stopName`, `integrityOk`, `counts`; `PlannerSqliteProvider`. |
| `data/GtfsProvisioner.kt` | Download HTTPS do `GTFSBHTRANS.zip`, SHA-256, validação ZIP, importação streaming para SQLite temporário, `connections`/`departures` com SQL portátil, índices, `ANALYZE`, `VACUUM`, `integrity_check`, troca atômica com backup/rollback, recuperação de interrupção, metadados de proveniência; `parseCsvLine`, `parseGtfsTime`. |
| `data/TransportRepository.kt` | Cache local de veículos e `bhtrans_bdlinha` (`Context.filesDir/pbh`), atualização atômica sem destruir o último válido; `lineMap()`. |
| `data/VehicleFeed.kt` | Normalização do feed PBH para o mapa: filtro BH, janela de 10 min, registro mais recente por veículo, `NL`→linha, idade e `freshness` (`current`/`delayed`/`stale`/`unavailable`). |
| `security/` | `TokenStore` (32 bytes `SecureRandom`, escopos, TTL, renovação, revogação), `Scope`, `RateLimiter`. |
| `src/test/.../planner/PlannerTest.kt` | Fixtures compartilhadas + regressões de `maxWait`/multi-rótulo. |
| `src/test/.../data/GtfsProvisionerTest.kt`, `VehicleFeedTest.kt` | Parsers CSV/tempo, `parseHr`, frescor. |
| `src/androidTest/.../data/GtfsDatabaseTest.kt` | Provider SQLite no motor Android (calendário/exceções, consultas indexadas, catálogo). |
| `src/androidTest/.../TripEndToEndTest.kt` | ZIP GTFS → `GtfsProvisioner` → SQLite → `Planner` → `/api/v1/plan`. |
| `src/androidTest/.../WebViewEndToEndTest.kt` | Abre `MainActivity` real e executa `/api/v1/plan` pelo contexto JS da WebView (bridge → LocalServer → SQLite → Planner). |

## `apps/ios` — app SwiftUI

| Arquivo | Responsabilidade |
| --- | --- |
| `BHBusaoApp.swift` | Ponto de entrada SwiftUI; injeta `AppStore`. |
| `ContentView.swift` | Portão de dados: só mostra abas quando `gtfsState == .ready`; `GtfsBootstrapView` com progresso real, erro e "Tentar novamente"; abas Início, Viagens, Paradas, Linhas, Mapa, Veículos, Favoritos, Ajustes. |
| `Views/TripView.swift` | `StopPicker`, `TripView` (busca de origem/destino em SQLite, data/hora, planejamento no banco real, pernas com linha/sentido/horários/transbordos) e `TripMapView` (MapKit com embarque/desembarque). |
| `Views/StopView.swift` | Busca de parada, identificação, código, coordenadas, próximas partidas por data, aviso de horários programados. |
| `Views/MapTabView.swift` | Mapa MapKit de veículos, frescor por cor, localização, detalhe do veículo; validação de coordenadas dentro de BH. |
| `Views/LinesView.swift`, `VehiclesView.swift`, `FavoritesView.swift`, `SettingsView.swift`, `EmptyStateView.swift` | Catálogo de linhas, veículos, favoritos e ajustes. |
| `Services/PlanCore.swift` | `PlanConnection`, `PlannedLeg`, `PlannedJourney`, `CalendarRow`, `CalendarException`, `PlannerProvider`, `InMemoryPlannerProvider`, `PlanCore.activeServices`, `PlanCore.planJourney` — mesma semântica multi-rótulo de Kotlin/TS, heap binário, pais por estado, continuidade. |
| `Services/GtfsDatabase.swift` | SQLite3 C API com lock: serviços ativos, conexões/sequência/partidas indexadas, catálogo, `stop(id:)`, `schemaIsValid()`, `integrityOk()`, `counts()`; `PlannerSQLiteProvider`. |
| `Services/GtfsProvisioner.swift` | `ZipReader` próprio (Compression), SHA-256 (CryptoKit), download URLSession, importação streaming, materialização, índices, `integrity_check`, `VACUUM`, troca atômica/rollback/recuperação, metadados JSON; `parseCsvLine`, `parseGtfsTime`. |
| `Services/AppStore.swift` | Ciclo da base (`GtfsState`), `bootstrapGtfs`, abertura/validação do SQLite, `planTrip`, `nextDepartures`, `searchStops`, helpers de data/hora `America/Sao_Paulo`; veículos/linhas/favoritos e cache. |
| `Services/Models.swift`, `ApiClient.swift`, `PlanCore.swift` | Modelos do feed PBH, cliente HTTP e planejador. |
| `BHBusaoTests/PlannerFixtureTests.swift`, `GtfsDatabaseTests.swift`, `GtfsProvisionerTests.swift` | Equivalência com fixtures, provider SQLite/calendário/planejamento, parsers CSV/tempo. |

## `site` — portal (Astro)

| Página | Conteúdo |
| --- | --- |
| `index`, `features`, `docs`, `sources`, `security`, `privacy`, `downloads`, `about`, `faq`, `contribute`, `license`, `contact`, `404` | Portal institucional servido pelo GitHub Pages; `docs` e `features` descrevem arquitetura, funcionamento, dados oficiais, planejamento, tempo real, plataformas, privacidade e offline. |

## `docs` — documentação

`ARCHITECTURE.md`, `MODULES.md` (este), `DATA_SOURCES.md`, `DATA_QUALITY.md`,
`ANDROID_SERVER.md`, `ANDROID_LOCAL_SERVER.md`, `PERFORMANCE_BUDGETS.md`, `PRIVACY.md`,
`PROJECT_STATUS.md`, `EXECUTION_LOG.md`, `BUILD.md`, `BRANDING.md`.

## `.github/workflows`

| Workflow | Objetivo |
| --- | --- |
| `ci.yml` | Core, web, site, SBOM e auditoria. |
| `android.yml` | Testes unitários Kotlin + APK/AAB + testes instrumentados no emulador (com build Web embutido). |
| `ios.yml` | XcodeGen + XCTest no simulador + build para dispositivo (sem assinatura). |
| `deploy-site.yml` | Publicação do portal Astro no GitHub Pages. |
| `desktop.yml` | Build Electron por plataforma (empacotamento final suspenso por diretiva). |
