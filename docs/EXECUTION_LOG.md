# Execution log

## 2026-12-17 — Integração CSA + calendários + otimização
- Commit `d720889`: `calendar.ts` (serviços ativos por data/exceções), CSA com entrada streaming, `scripts/plan-trip.mjs`.
- Round atual:
  - `scripts/gtfs-to-sqlite.mjs`: tabelas materializadas `connections` (6.584.327) e `departures` (6.698.135), índices `from_stop/dep`, `service_id/dep`; rebuild do SQLite em 2m30s.
  - `scripts/plan-fast.mjs`: planejador A* time-dependent (rotas ativas do dia, janela 4h, espera máx. 1h, buffer 120s, até 4 viagens), validação de cada trecho contra `stop_times`.
  - `scripts/next-departures.mjs`: próximas partidas programadas por parada/data/hora (9,5 ms).
  - Benchmarks: 30 consultas (15 diretas p50 10 ms; 15 com transbordo p50 432 ms) em `docs/PERFORMANCE_BUDGETS.md`.
- Testes: core (`pbh`, `csa`, `calendar`) verdes; CI/Android verdes no commit anterior.
- Próxima tarefa: expor o planejador e as partidas na interface (servidor local Android/desktop + Web), testes de geometria e integração de UI.
- Pendências externas: feed tempo real (WAF), GTFS suplementar (desativado), assinaturas.

## 2026-12-17 (rodada 2) — Serviço local + UI de planejamento e partidas
- `packages/core/src/transport/astar.ts`: planejador A* reutilizável com `PlannerProvider` + testes comparando com referência exaustiva (`astar.test.mjs`).
- `scripts/local-api.mjs`: serviço HTTP local em `127.0.0.1` com token Bearer, validação de Host/Origin, endpoints `/api/v1/status`, `/lines`, `/stops`, `/stops/:id/departures`, `/plan`; serve o build Web injetando o token apenas no HTML em memória.
- Web: página Viagens chama `/api/v1/plan` e desenha percursos/embarques/desembarques no mapa; página Parada consulta próximas partidas programadas. No site estático sem serviço local, exibe mensagem explícita (sem backend hospedado).
- Teste manual: 401 sem token; plano direto 57 ms; 2 transbordos OK; partidas ordenadas.
- Próximo: empacotar o serviço local no Electron/Android, testes E2E de UI, geometria/partidas no iOS.

## 2026-12-17 (rodada 3) — Electron 45 + serviço embutido e fixtures compartilhadas
- Electron atualizado para ^45.8 (Node moderno com node:sqlite) e `main.js` passa a iniciar o serviço local via `utilityProcess` (127.0.0.1, token em memória, health check, encerramento no before-quit, fallback informativo se a base não estiver instalada).
- `scripts/prepare-desktop-service.mjs` monta o bundle `apps/desktop/service` (local-api + core dist + web build) incluído no pacote.
- Fixtures compartilhadas em `tests/fixtures/planner-fixtures.json` + teste TS (`fixtures.test.mjs`) com 5 casos (direto/transbordo, sem serviço, buffer, pós-meia-noite, inalcançável).
- RPM: script agora extrai do AppImage se unpacked ausente; stderr do rpmbuild visível; validação exige 2 RPMs e confere arquitetura interna.

## 2026-12-17 (rodada 4) — Planejador Android ligado ao SQLite, à API local e ao app
- `Planner.kt` (Android): refatorado para `PlannerProvider` sob demanda + `PriorityQueue`. Multi-rótulo por `(stop, rides)` corrigido: com `maxWait`, a janela de embarque é `[t+buffer, t+maxWait]` e um rótulo posterior NÃO é dominado por um anterior (regressão coberta em `PlannerMaxWaitWindowTest`; a única poda segura é quando a janela do rótulo anterior já alcança `windowEnd`). Pais por chave de estado; continuidade real da viagem; sem heurística arbitrária (Dijkstra temporal).
- `GtfsDatabase.kt` (Android): acesso somente-leitura à base operacional real (esquema do importador), com `activeServices(date)` (calendar + calendar_dates), conexões/sequência/partidas indexadas sob demanda, catálogo e `PlannerSqliteProvider`. Nenhuma consulta carrega as tabelas completas.
- `GtfsProvisioner.kt` (Android): aquisição automática do GTFS oficial (`GTFSBHTRANS.zip`), importação streaming para SQLite temporário, materialização de `connections`/`departures` com SQL portátil (sem window functions), índices, `integrity_check`, SHA-256, troca atômica com backup/rollback e recuperação de interrupção. O APK não embute o banco.
- Validação: SQL portátil comparado com a base real (400 viagens, 17.965 conexões, 0 diferenças); algoritmo multi-rótulo espelhado em Node com os 7 cenários dos testes Kotlin (todos batem).
- `LocalServer.kt` (Android): `/api/v1/{status,lines,stops,stops/:id/departures,plan,vehicles}` compatíveis com `scripts/local-api.mjs`, usando a base SQLite e o planner Kotlin; autenticação/escopos/Host/Origin/127.0.0.1 preservados. `VehicleFeed.kt` normaliza o feed PBH (NL via bdlinha, idade/estado, janela de 10 min, limites de BH).
- Testes: JVM puros (`GtfsProvisionerTest`, `VehicleFeedTest`) + instrumentado `GtfsDatabaseTest` (esquema real, calendário/exceções, consultas indexadas, catálogo).
- CI: `scripts/gradle-ci-retry.sh` repete apenas falhas transitórias de resolução (Maven Central 429), sem mascarar falhas reais.
- Próximo: validar o run Android, portar a correção multi-rótulo para `astar.ts` com as mesmas fixtures compartilhadas e concluir provisionamento/UI de progresso; depois iOS (PlanCore + SQLite + SwiftUI).
- Validação final: CI Android verde em `cdb686b` (unit + instrumentado). E2E `TripEndToEndTest` comprova ZIP GTFS → `GtfsProvisioner` → SQLite → Planner → `/api/v1/plan` no emulador. Causas raiz corrigidas no caminho: referência a função local Kotlin; `execSQL` do Android rejeita statements com colunas (pragmas via `rawQuery`) e executa só o primeiro comando de strings multi-statement (DDL/DML separados).
- Próxima etapa (iOS): ligar `PlanCore.swift` a um provider SQLite sob demanda, telas SwiftUI de Viagens/Parada/Mapa, próximas partidas, provisionamento inicial e XCTest com as mesmas fixtures compartilhadas.

## 2026-12-18 (rodada 5) — Android na interface + iOS: provider SQLite e provisionamento
- Android: `MainActivity` agora exibe progresso real do `GtfsProvisioner` (download, validação, importação, materialização, verificação, conclusão) com recuperação por "Tentar novamente"; E2E `WebViewEndToEndTest` abre a `MainActivity` real, espera a UI compartilhada e executa `/api/v1/plan` a partir do contexto JavaScript da própria WebView (bridge de token → LocalServer → SQLite → Planner), sem simular a API. CI Android verde (build + instrumentado).
- iOS: `PlanCore.swift` portado para multi-rótulo com `PlannerProvider` (mesma semântica de Kotlin/TS, `maxWait`, pais por estado, continuidade de viagem, fila binária) e fuso fixo no calendário; `GtfsDatabase.swift` (SQLite3 C API) com serviços ativos, conexões/sequência/partidas indexadas sob demanda, catálogo e `PlannerSQLiteProvider`; `GtfsProvisioner.swift` com leitor ZIP próprio (Compression), SHA-256 (CryptoKit), importação streaming, materialização portátil, índices, `integrity_check`, VACUUM, troca atômica/rollback/recuperação e metadados de proveniência; testes XCTest do provider, do planner via SQLite e dos parsers CSV/tempo.
- Estado: runs iOS anteriores falharam por capacidade de runner macOS (infra) e por erros de compilação Swift já corrigidos (`TimeZone` opcional, ponteiros de `compression_stream`); validação do run final pendente por fila do runner.
- Próximo: ligar `GtfsProvisioner`/`GtfsDatabase` ao `AppStore` e às telas SwiftUI (Viagens, Parada, Mapa), XCUITest e paridade Android/iOS.

## 2026-12-18 (rodada 6) — iOS integrado ao AppStore e às telas SwiftUI
- `AppStore.swift`: ciclo único da base local (`GtfsState`: preparando/provisionando(%,etapa)/pronto/falha), abertura do SQLite após validação estrutural, provisionamento automático com progresso real, erro com nova tentativa, e consultas de catálogo (`searchStops`/`stop`), planejamento (`planTrip` → `PlannerSQLiteProvider` + `PlanCore`, com rota/sentido e nomes de paradas) e próximas partidas com as mesmas regras de calendário.
- `ContentView.swift`: a interface só abre quando a base está pronta (portão de dados); tela de bootstrap com etapas reais (sem percentual inventado), mensagem de erro e "Tentar novamente"; novas abas Viagens e Paradas.
- `TripView.swift`: busca/seleção de origem e destino, data/hora, planejamento no SQLite real, pernas com linha/sentido/embarque/desembarque/transbordos e mapa MapKit do itinerário.
- `StopView.swift`: identificação, código, coordenadas, próximas partidas por data, destinos/sentidos e aviso de que são horários programados (não tempo real).
- `GtfsDatabase.swift`: `stop(id:)` e `schemaIsValid()` (checagem estrutural barata) e `StopRow: Identifiable`.
- Estado do CI iOS: runs recentes bloqueados por capacidade de runner macOS ("not acquired by Runner of type hosted") após `aa1ff2e`; validação pendente quando houver runner. Android segue verde (build + instrumentado).
- Próximo: XCTest/XCUITest do fluxo SwiftUI, teste do progresso de provisionamento e paridade de fixtures entre TS/Kotlin/Swift.

## 2026-12-18 (rodada 7) — Documentação e site completos fiéis ao código
- `docs/ARCHITECTURE.md` reescrito por completo: monorepo, núcleo compartilhado, dados oficiais, esquema SQLite, plataformas (Web, Desktop, Android, iOS), contratos, segurança, provisionamento/offline, testes, CI e limitações conhecidas.
- Site (Astro): páginas de Documentação e Funcionalidades ampliadas com o funcionamento real do software, dados oficiais, planejamento, tempo real, plataformas, privacidade e offline.
- Validação: `npm run build -w @bhbusao/site` concluído (13 páginas).
- Pendências registradas: XCUITest iOS, interação de controles no E2E Android, paridade integral das fixtures e validação iOS em runner macOS.

## 2026-12-18 (rodada 8) — Referência de módulos, README e site
- `docs/MODULES.md` criado: referência arquivo a arquivo de `packages/core`, `tests/fixtures`, `scripts`, `apps/web`, `apps/desktop`, `apps/android`, `apps/ios`, `site`, `docs` e workflows, fiel ao código atual.
- `README.md` atualizado (arquitetura, documentação, comandos por workspace, Android/iOS, fontes, limitações).
- Site: `docs.astro` com link para a referência de módulos e correção de URLs; `about.astro` ampliada com a arquitetura em resumo.
- Validação: `npm run build -w @bhbusao/site` concluído (13 páginas).

## 2026-12-18 (rodada 9) — Paridade do planejador, testes e aprofundamento do site
- `docs/PLANNER_PARITY.md` criado: especificação da semântica compartilhada TS/Kotlin/Swift (entrada, contrato do provedor, dominância, janela de embarque, buffer, continuidade, pais por estado, fusão de pernas, fixtures e como adicionar casos).
- `docs/TESTING.md` criado: matriz de suítes por plataforma, cobertura de cada arquivo de teste, CI e convenções.
- Site: `docs.astro` com novos links e cartões de provisionamento (pipeline completo) e segurança/privacidade; `features.astro` detalhando planejamento (continuidade, pais, fusão, 24h, inalcançável) e tempo real (`current`/`delayed`/`stale`/`unavailable`, crosswalk `NL`, última posição conhecida).
- Validação: build Astro do site; docs referenciados existem no repositório.

## 2026-12-18 (rodada 10) — Integração final validada em CI
- Paridade: fixtures compartilhadas agora comparam pernas completas (embarque/desembarque/horários), transbordos e chegada nas três implementações; Kotlin passou a ler o mesmo JSON (org.json em testes). `scripts/generate-planner-random-cases.mjs` gera casos com seed reproduzível a partir de referência exaustiva independente. Commits `f15b278`, `963e2ef`.
- Android: `WebViewEndToEndTest` navega na UI real (Viagens, origem/destino, data/hora, Planejar), valida pernas/transbordo, abre a parada, consulta partidas e relança a activity. Correção da WebView antiga: build Web em `es2017`. Verde em `99cbae4` (run 50331350262) e `f298dc1` (run 50353900074).
- iOS: XCUITest de ponta a ponta com fixture GTFS empacotada; corrigidos diretório de provisionamento, `sqlite3_reset` no reuso de statements e mensagens de erro SQLite. Verde em `f298dc1` (run 50353900085, 92s de UI test).
- Painel de veículo (Web/WebView Android): estado traduzido, idade formatada e aviso de última posição conhecida.
- Web/Electron/geometry/validação visual dos mapas: pendências registradas em `docs/PROJECT_STATUS.md`.
