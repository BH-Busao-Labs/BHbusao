# Testes e validação

Matriz dos testes existentes, o que cada suíte cobre e como executá-los. Resultados só são
considerados evidência quando há execução real registrada (local ou CI).

## Visão por plataforma

| Plataforma | Suíte | Onde roda |
| --- | --- | --- |
| TypeScript/core | `npm test -w @bhbusao/core` | Local e `ci.yml` |
| Android (JVM) | `gradle testDebugUnitTest` | Local e `android.yml` |
| Android (instrumentado) | `gradle connectedDebugAndroidTest` | Emulador no `android.yml` |
| iOS (XCTest) | `xcodebuild ... test` | Simulador macOS no `ios.yml` |
| Web | `npm run build -w @bhbusao/web` | Local e `ci.yml` |
| Site | `npm run build -w @bhbusao/site` | Local e `ci.yml` |

## Core TypeScript (`packages/core/tests`)

| Arquivo | Cobertura |
| --- | --- |
| `pbh.test.mjs` | Parsers do feed PBH JSON/CSV/LOG, conversão de linhas, `NL` como linha, `EV` nunca fallback, frescor. |
| `calendar.test.mjs` | Serviços ativos por data com `calendar` + exceções `calendar_dates` (1/2). |
| `csa.test.mjs` | Connection Scan Algorithm. |
| `astar.test.mjs` | Planejador temporal: casos básicos, multirrótulo, espera máxima, buffer, janelas, horários > 24h, referência exaustiva. |
| `fixtures.test.mjs` | Consumo de `tests/fixtures/planner-fixtures.json`. |
| `realtime.test.mjs` | Normalização do feed de veículos e classificação de frescor. |

Ambiente: Node 18+ funciona para os testes; o importador SQLite exige Node ≥ 22.5.

## Android

Unitários JVM (`apps/android/app/src/test`):

- `planner/PlannerTest.kt` — fixtures compartilhadas + regressões de multirrótulo e espera.
- `planner/PlannerMaxWaitTest.kt` / `PlannerMaxWaitWindowTest.kt` — janela de embarque e casos
  em que uma chegada posterior não é dominada.
- `data/GtfsProvisionerTest.kt` — parsers CSV/tempo, `parseHr` e validações do provisionador.
- `data/VehicleFeedTest.kt` — normalização do feed, crosswalk `NL`, idade e estado, usando um
  schema `GtfsDatabase` construído no próprio teste.

Instrumentados (`apps/android/app/src/androidTest`, emulador):

- `data/GtfsDatabaseTest.kt` — provider SQLite no motor Android (calendário/exceções,
  consultas indexadas, catálogo, integridade).
- `TripEndToEndTest.kt` — ZIP GTFS sintético → `GtfsProvisioner` → SQLite → `Planner` →
  `/api/v1/plan` no `LocalServer`.
- `WebViewEndToEndTest.kt` — abre `MainActivity` real e consulta a API pelo contexto JS da
  WebView (bridge → LocalServer → SQLite → Planner).

Observações de ambiente: o CI usa `scripts/gradle-ci-retry.sh`, que repete apenas falhas
transitórias de resolução Maven (HTTP 429). PRAGMAs com retorno de colunas exigem
`rawQuery` no Android (não `execSQL`).

## iOS

XCTest (`apps/ios/BHBusaoTests`):

- `PlannerFixtureTests.swift` — equivalência com as fixtures compartilhadas.
- `GtfsDatabaseTests.swift` — SQLite3 nativo, calendário, consultas e planejamento via
  `PlannerSQLiteProvider`.
- `GtfsProvisionerTests.swift` — parsers CSV/tempo, ZIP, SHA-256 e importação.

XCUITest de ponta a ponta (provisionamento → Viagens → Paradas → mapa → relançamento offline)
ainda **não** existe no repositório; quando criado, entra como target próprio em
`apps/ios/project.yml` e roda no `ios.yml` contra o app real no simulador. Testes de interface
não substituem chamadas diretas ao `PlanCore`/SQLite: precisam interagir com os controles.

## CI (`.github/workflows`)

| Workflow | O que executa |
| --- | --- |
| `ci.yml` | Core (testes), builds Web e Site, SBOM e auditoria. |
| `android.yml` | Unitários Kotlin, APK/AAB e instrumentados no emulador (com build Web embutido). |
| `ios.yml` | XcodeGen, build de todos os targets, XCTest no simulador e build de dispositivo (sem assinatura). |
| `deploy-site.yml` | Publicação do portal Astro no GitHub Pages. |
| `desktop.yml` | Build Electron por plataforma (empacotamento final suspenso por diretiva). |

Ausência de runner macOS não é falha de código, mas também não aprova o que não foi
executado: o estado de cada suíte deve ser registrado em `docs/PROJECT_STATUS.md` e
`docs/EXECUTION_LOG.md` com o commit e o run correspondentes.

## Convenções

- TDD: teste de regressão antes da correção.
- Debugging sistemático: causa raiz antes da solução, sem mascarar falhas.
- Verificação antes de concluir: rodar o comando real e colar a saída relevante.
- Nunca declarar verde sem execução; nunca confundir runner ausente com aprovação.
