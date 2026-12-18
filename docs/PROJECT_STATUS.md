# Project Status — BH Busão

Atualizado em 2026-12-18.

| Requisito | Plataforma | Status | Evidência |
|---|---|---|---|
| Núcleo de domínio | Core | APROVADO | `packages/core` build + testes unitários (CI verde) |
| Adaptadores PBH | Core | PARCIALMENTE IMPLEMENTADO | GTFS oficial (52 MB) e bdlinha (2.772 linhas) baixados e processados; feed de coordenadas bloqueado por WAF no ambiente |
| GTFS oficial importado | Core | APROVADO | 325 rotas, 9.925 paradas, 113.807 viagens, 6,7M stop_times; cobertura em docs/DATA_SOURCES.md |
| Planejador CSA + calendários (core) | Core | APROVADO (testes + dados reais) | `csa.ts`, `calendar.ts`; 30 consultas benchmark p50 10ms/432ms |
| Planejador na interface Web/Android/iOS | Cross | APROVADO (Android/iOS E2E; Web com serviço local) | `WebViewEndToEndTest` (Android, run 50331350262) e `TripFlowUITests` (iOS, run 50353900085) planejam pela interface real |
| Serviço local HTTP (API tipada) | Desktop/Android-style | APROVADO (teste manual) | `scripts/local-api.mjs` 127.0.0.1 + Bearer + Host/Origin |
| Página Viagens com planejador real | Web (serviço local) | APROVADO (manual, 1 caso) | chama `/api/v1/plan`, desenha percurso; no host estático mostra indisponível |
| Próximas partidas na página Parada | Web (serviço local) | APROVADO (manual) | `/api/v1/stops/:id/departures` |
| Integração do serviço local em Electron/Android | Desktop/Android | Android APROVADO; Electron PARCIAL | WebView E2E verde no Android; serviço embutido no Electron existe |
| Testes E2E de UI e testes de geometria | Cross | E2E APROVADO; geometria NÃO TESTADA | Android `WebViewEndToEndTest` e iOS `TripFlowUITests` verdes; shapes pendentes |
| Próximas partidas por parada (script) | Core | APROVADO (script) | `scripts/next-departures.mjs` 9,5 ms |
| Próximas partidas na interface | Web/Android/iOS | APROVADO (Android/iOS E2E) | tela de parada consultada nos dois E2E de interface |
| Testes de geometria (shapes inválidos) | Core | NÃO TESTADO | pendente |
| Web app | Web | APROVADO | `apps/web` build + typecheck (CI verde) |
| Portal institucional | Web (Pages) | APROVADO | https://bh-busao-labs.github.io/BHbusao/ |
| CI/CD | GitHub | APROVADO | workflows `ci`, `deploy-site`, `desktop`, `android`, `ios` |
| SBOM CycloneDX | Cross | APROVADO | job `sbom` no CI (artefato `sbom-cyclonedx`) |
| Identidade visual | Cross | APROVADO | `assets/brand/logo.png`, `tokens.json`, ícones |
| Desktop Linux AppImage/DEB/RPM x64+ARM64 | Linux | APROVADO (build + smoke AppImage) | `desktop.yml` artifact desktop-linux |
| Desktop Windows NSIS x64+ARM64 | Windows | APROVADO (build + instalação silenciosa/desinstalação) | `desktop.yml` artifact desktop-windows |
| Desktop macOS Intel+ARM64 | macOS | APROVADO (build + verificação de bundle/lipo) | `desktop.yml` artifact desktop-macos |
| Desktop execução GUI real | Desktop | NÃO TESTADO | smoke AppImage apenas |
| Android APK debug/release + AAB | Android | APROVADO (build; release não assinado) | `android.yml` artefatos |
| Android servidor local (tokens, rate limit, CORS, Host/Origin) | Android | APROVADO (testes unitários + 11 testes instrumentados em emulador) | `TokenStoreTest`, `RateLimiterTest`, `LocalServerInstrumentedTest` |
| Android UI compartilhada via servidor local | Android | APROVADO (build) | WebView carrega `apps/web` servido por `127.0.0.1`; dados PBH via `TransportRepository` com cache |
| Android assinatura de release | Android | BLOQUEADO POR DEPENDÊNCIA EXTERNA | keystore não fornecido |
| Android mapas nativos | Android | NÃO TESTADO | pendente |
| iOS/iPadOS nativo | iOS | APROVADO (compilação + XCTest + XCUITest no simulador) | `ios.yml` run 50353900085 verde |
| iOS MapKit | iOS | APROVADO (XCUITest do itinerário) | `TripMapView` exercitado no `TripFlowUITests` |
| iOS IPA/assinatura/App Store | iOS | BLOQUEADO POR DEPENDÊNCIA EXTERNA | conta Apple Developer |
| IA local | Cross | PARCIALMENTE IMPLEMENTADO | — |
| Release v0.1.0-alpha | Distribuição | PARCIALMENTE IMPLEMENTADO | https://github.com/BH-Busao-Labs/BHbusao/releases/tag/v0.1.0-alpha |

## Legenda
- APROVADO: implementado e evidenciado.
- PARCIALMENTE IMPLEMENTADO: código existe, mas falta validação ou cobertura.
- NÃO TESTADO: sem evidência de execução.
- BLOQUEADO POR DEPENDÊNCIA EXTERNA: depende de credenciais/acesso do proprietário.

## 2026-12-18 — Estado da integração
- **iOS**: compilação, XCTest e **XCUITest de ponta a ponta verdes** (`ios.yml` run 50353900085, commit `f298dc1`). O teste percorre a interface real: provisionamento do GTFS empacotado, busca/seleção de origem e destino, planejamento, pernas/transbordo, mapa do itinerário, próximas partidas por parada, encerramento/relançamento com persistência e repetição do planejamento sem novo download.
- **iOS provisionamento**: corrigidos dois defeitos reais encontrados pelo E2E: diretório de trabalho ausente (fallback para Documents quando Application Support não é gravável) e reuso de statements SQLite sem `sqlite3_reset` (SQLITE_MISUSE quebraria a importação em qualquer dispositivo).
- **Android**: `WebViewEndToEndTest` agora navega pela UI real (link Viagens, campos de origem/destino, data/hora, botão Planejar), verifica pernas/transbordo, abre a parada pelo itinerário, consulta próximas partidas e relança a activity mantendo a base. Verde no commit `99cbae4` (run 50331350262) e no HEAD `f298dc1` (run 50353900074).
- **Web/WebView**: build transpilado para `es2017` (WebView antiga não suportava optional chaining); painel de veículo mostra estado em português, idade formatada e aviso explícito de última posição conhecida.
- **Paridade TS/Kotlin/Swift**: as três implementações consomem a mesma fixture, comparando pernas completas (embarque/desembarque/horários), transbordos e chegada; casos aleatórios com seed reproduzível são gerados por `scripts/generate-planner-random-cases.mjs` a partir de uma referência exaustiva independente. TS verde local; Android (run 50325133219) e iOS (run 50325133030) verdes.
- **Tempo real**: feed oficial PBH continua bloqueado por WAF no ambiente do projeto; parsers, estados `current`/`delayed`/`stale`/`unavailable`, crosswalk `NL` e última posição conhecida permanecem cobertos por testes e fixtures reais.
- **Pendências reais**: testes de geometria de shapes; auditoria funcional Electron; validação visual dos mapas; distribuição/assinaturas suspensas por diretiva.
