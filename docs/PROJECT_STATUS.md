# Project Status — BH Busão

Atualizado em 2026-12-17.

| Requisito | Plataforma | Status | Evidência |
|---|---|---|---|
| Núcleo de domínio | Core | APROVADO | `packages/core` build + testes unitários (CI verde) |
| Adaptadores PBH | Core | PARCIALMENTE IMPLEMENTADO | GTFS oficial (52 MB) e bdlinha (2.772 linhas) baixados e processados; feed de coordenadas bloqueado por WAF no ambiente |
| GTFS oficial importado | Core | APROVADO | 325 rotas, 9.925 paradas, 113.807 viagens, 6,7M stop_times; cobertura em docs/DATA_SOURCES.md |
| Planejador CSA + calendários (core) | Core | APROVADO (testes + dados reais) | `csa.ts`, `calendar.ts`; 30 consultas benchmark p50 10ms/432ms |
| Planejador na interface Web/Android/iOS | Cross | PARCIALMENTE IMPLEMENTADO | página Viagens ainda não chama o CSA sobre o SQLite |
| Serviço local HTTP (API tipada) | Desktop/Android-style | APROVADO (teste manual) | `scripts/local-api.mjs` 127.0.0.1 + Bearer + Host/Origin |
| Página Viagens com planejador real | Web (serviço local) | APROVADO (manual, 1 caso) | chama `/api/v1/plan`, desenha percurso; no host estático mostra indisponível |
| Próximas partidas na página Parada | Web (serviço local) | APROVADO (manual) | `/api/v1/stops/:id/departures` |
| Integração do serviço local em Electron/Android | Desktop/Android | NÃO TESTADO | serviço existe; empacotamento no app pendente |
| Testes E2E de UI e testes de geometria | Cross | NÃO TESTADO | pendente |
| Próximas partidas por parada (script) | Core | APROVADO (script) | `scripts/next-departures.mjs` 9,5 ms |
| Próximas partidas na interface | Web/Android/iOS | NÃO TESTADO | pendente |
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
| iOS/iPadOS nativo | iOS | APROVADO (compilação simulador+dispositivo e 5 XCTest) | `ios.yml` |
| iOS MapKit | iOS | APROVADO (compilação+testes) | `MapTabView.swift` |
| iOS IPA/assinatura/App Store | iOS | BLOQUEADO POR DEPENDÊNCIA EXTERNA | conta Apple Developer |
| IA local | Cross | PARCIALMENTE IMPLEMENTADO | — |
| Release v0.1.0-alpha | Distribuição | PARCIALMENTE IMPLEMENTADO | https://github.com/BH-Busao-Labs/BHbusao/releases/tag/v0.1.0-alpha |

## Legenda
- APROVADO: implementado e evidenciado.
- PARCIALMENTE IMPLEMENTADO: código existe, mas falta validação ou cobertura.
- NÃO TESTADO: sem evidência de execução.
- BLOQUEADO POR DEPENDÊNCIA EXTERNA: depende de credenciais/acesso do proprietário.

## 2026-12-18 — Estado da integração
- Android: motor, SQLite, provisionamento com progresso, API local e E2E da WebView validados em CI.
- iOS: `PlanCore` multi-rótulo, `GtfsDatabase`, `GtfsProvisioner`, `AppStore` com portão de dados/progresso, telas Viagens e Paradas; XCTest do provider/planejador aprovado no último run iOS com runner disponível. Integração SwiftUI pendente de validação em runner macOS e XCUITest.
- Paridade TS/Kotlin/Swift: correção multi-rótulo aplicada nas três; casos `maxWait` cobertos em TS e Kotlin; ampliação das fixtures compartilhadas pendente.
- Documentação: `docs/ARCHITECTURE.md` e site atualizados nesta data.
