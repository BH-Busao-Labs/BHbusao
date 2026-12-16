# Project Status — BH Busão

Atualizado em 2026-12-16.

| Requisito | Plataforma | Status | Evidência |
|---|---|---|---|
| Núcleo de domínio | Core | APROVADO | `packages/core` build + testes unitários (CI verde) |
| Adaptadores PBH | Core | PARCIALMENTE IMPLEMENTADO | parsing `?param=D`/`?param=C` e `bhtrans_bdlinha.csv`; acesso real bloqueado por WAF no ambiente |
| Web app | Web | APROVADO | `apps/web` build + typecheck (CI verde) |
| Portal institucional | Web (Pages) | APROVADO | https://bh-busao-labs.github.io/BHbusao/ |
| CI/CD | GitHub | APROVADO | workflows `ci`, `deploy-site`, `desktop`, `android`, `ios` |
| SBOM CycloneDX | Cross | APROVADO | job `sbom` no CI (artefato `sbom-cyclonedx`) |
| Identidade visual | Cross | APROVADO | `assets/brand/logo.png`, `tokens.json`, ícones Web/Android/iOS |
| Desktop Linux AppImage/DEB/RPM x64+ARM64 | Linux | APROVADO (build + smoke AppImage) | `desktop.yml`; AppImage executado sob Xvfb |
| Desktop Windows NSIS x64+ARM64 | Windows | APROVADO (build + instalação silenciosa/desinstalação) | `desktop.yml` |
| Desktop macOS Intel+ARM64 | macOS | APROVADO (build + verificação de bundle/lipo) | `desktop.yml` |
| Android APK debug/release + AAB | Android | APROVADO (build; release não assinado) | `android.yml` artefatos |
| Android servidor local | Android | APROVADO (testes unitários + 11 testes instrumentados em emulador) | `TokenStoreTest`, `RateLimiterTest`, `LocalServerInstrumentedTest` |
| Android assinatura de release | Android | BLOQUEADO POR DEPENDÊNCIA EXTERNA | keystore não fornecido |
| iOS/iPadOS nativo | iOS | APROVADO (compilação simulador+dispositivo e 4 XCTest) | `ios.yml` |
| iOS IPA/assinatura/App Store | iOS | BLOQUEADO POR DEPENDÊNCIA EXTERNA | conta Apple Developer |
| IA local | Cross | PARCIALMENTE IMPLEMENTADO | — |
| iOS MapKit map | iOS | PARCIALMENTE IMPLEMENTADO | apps/ios/BHBusao/Views/MapTabView.swift (build pendente) |
| Release v0.1.0-alpha | Distribuição | PARCIALMENTE IMPLEMENTADO | https://github.com/BH-Busao-Labs/BHbusao/releases/tag/v0.1.0-alpha |

## Bloqueios externos
- Credenciais de assinatura (Android keystore, Apple Developer, Windows/macOS code signing).
- Acesso autorizado às fontes PBH/SUMOB para validação real (WAF GoCache).
- Runners macOS com fila longa/intermitente no GitHub-hosted.

## Próximas tarefas
- Testes de instalação/execução em hardware real (Android, iOS, desktop).
- Integração completa das UIs com o core compartilhado.
- Validação PBH quando houver acesso.
- Assinatura e publicação nas lojas quando houver credenciais.
