# Project Status — BH Busão

Atualizado em 2026-12-16.

| Requisito | Plataforma | Status | Evidência |
|---|---|---|---|
| Núcleo de domínio | Core | APROVADO | packages/core build + tests (CI verde) |
| Adaptadores PBH | Core | PARCIALMENTE IMPLEMENTADO | endpoints bloqueados no ambiente (WAF GoCache) |
| Web app | Web | APROVADO | apps/web build (CI verde) |
| Portal institucional | Web (Pages) | APROVADO | https://bh-busao-labs.github.io/BHbusao/ |
| CI/CD | GitHub | APROVADO | ci, deploy-site, desktop, android workflows |
| Identidade visual | Cross | APROVADO | assets/brand/logo.png, tokens.json, ícones |
| Desktop Linux AppImage/DEB/RPM x64+ARM64 | Linux | APROVADO (build) | desktop.yml artifact desktop-linux |
| Desktop Windows NSIS x64+ARM64 | Windows | APROVADO (build) | desktop.yml artifact desktop-windows |
| Desktop macOS Intel+ARM64 | macOS | APROVADO (build) | desktop.yml artifact desktop-macos |
| Android APK debug | Android | APROVADO (build) | android.yml artifact |
| Android APK release / AAB | Android | PARCIALMENTE IMPLEMENTADO (não assinado) | android.yml artifact android-artifacts |
| Android servidor local (tokens, rate limit, CORS, Host/Origin) | Android | PARCIALMENTE IMPLEMENTADO | TokenStore/RateLimiter com testes unitários; integração em dispositivo NÃO TESTADA |
| iOS/iPadOS nativo | iOS | PARCIALMENTE IMPLEMENTADO | SwiftUI + XcodeGen; build em runner macOS pendente de execução |
| IA local | Cross | PARCIALMENTE IMPLEMENTADO | — |
| Release v0.1.0-alpha | Distribuição | PARCIALMENTE IMPLEMENTADO | https://github.com/BH-Busao-Labs/BHbusao/releases/tag/v0.1.0-alpha |

## Legenda
- APROVADO: implementado e evidenciado.
- PARCIALMENTE IMPLEMENTADO: código existe, mas falta validação ou cobertura.
- NÃO TESTADO: sem evidência de execução.
- BLOQUEADO POR DEPENDÊNCIA EXTERNA: depende de credenciais/acesso do proprietário.
