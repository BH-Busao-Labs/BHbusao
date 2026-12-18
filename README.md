# BH Busão

Plataforma open source (MIT), local-first, de mobilidade urbana para Belo Horizonte/MG:
catálogo oficial GTFS (linhas, paradas, itinerários, calendários e horários), planejamento de
viagens com transbordos e calendários reais, próximas partidas, mapas e integração do feed de
veículos PBH com idade e estado das posições. Funciona offline depois da primeira sincronização
dos dados oficiais, sem backend próprio hospedado.

- Repositório: https://github.com/BH-Busao-Labs/BHbusao
- Portal: https://bh-busao-labs.github.io/BHbusao/
- Licença: MIT (dados oficiais CC-BY PBH)
- Escopo: exclusivamente Belo Horizonte/MG

## Estrutura

- `packages/core` — núcleo de domínio, dados (PBH, GTFS), geo, calendário e planejamento (A*/CSA).
- `apps/web` — aplicação Web/PWA (Vite + React + Leaflet).
- `apps/desktop` — Electron com serviço local embutido (`utilityProcess`).
- `apps/android` — app Kotlin (WebView + servidor local + SQLite + provisionador GTFS + Planner).
- `apps/ios` — app SwiftUI (SQLite3 nativo + provisionador GTFS + PlanCore + MapKit).
- `site` — portal institucional (Astro, GitHub Pages).
- `docs` — documentação técnica.
- `tests/fixtures` — fixtures compartilhadas entre TypeScript, Kotlin e Swift.

## Documentação

- [Arquitetura](docs/ARCHITECTURE.md)
- [Referência de módulos](docs/MODULES.md)
- [Fontes de dados](docs/DATA_SOURCES.md)
- [Qualidade dos dados](docs/DATA_QUALITY.md)
- [Servidor local Android](docs/ANDROID_SERVER.md) e [API local](docs/ANDROID_LOCAL_SERVER.md)
- [Privacidade](docs/PRIVACY.md)
- [Desempenho](docs/PERFORMANCE_BUDGETS.md)
- [Estado do projeto](docs/PROJECT_STATUS.md) e [registro de execução](docs/EXECUTION_LOG.md)

## Desenvolvimento

```bash
source ~/.nvm/nvm.sh && nvm use 22
npm install
npm run build
```

### Comandos por workspace

```bash
npm run build -w @bhbusao/core
npm test -w @bhbusao/core
npm run build -w @bhbusao/web
npm run build -w @bhbusao/site
```

### Dados

```bash
# GTFS oficial (ZIP) -> SQLite operacional com connections/departures materializadas
node --experimental-sqlite scripts/gtfs-to-sqlite.mjs <gtfs-dir> <out.sqlite>

# Serviço local de referência (127.0.0.1, token bearer)
node scripts/local-api.mjs
```

### Android / iOS

```bash
# Android (SDK necessário)
cd apps/android && gradle testDebugUnitTest
cd apps/android && gradle connectedDebugAndroidTest

# iOS (macOS + Xcode + XcodeGen)
cd apps/ios && xcodegen generate
xcodebuild -project BHBusao.xcodeproj -scheme BHBusao -destination 'platform=iOS Simulator,name=iPhone 15' test
```

## Fontes de dados

PBH/SUMOB: portal de dados abertos. Endpoints: `https://temporeal.pbh.gov.br/?param=D` (JSON) e
`?param=C` (CSV); GTFS estático `GTFSBHTRANS.zip`; conversão de linhas `bhtrans_bdlinha.csv`.
O parser trata o código interno `NL` como identificador de linha (nunca usa `EV` como fallback).
A validação ao vivo do feed de veículos está bloqueada por WAF no ambiente do projeto; amostras
reais do feed são usadas em fixtures de teste. Ver `docs/DATA_SOURCES.md`.

## Limitações conhecidas

- Feed de coordenadas em tempo real bloqueado por WAF no ambiente de desenvolvimento.
- GTFS suplementar desativado no catálogo oficial no momento.
- Releases, empacotamento final e assinaturas suspensos por diretiva até a conclusão funcional.

---

### ☕ Apoie meus projetos

Gostou do meu trabalho? Sua contribuição ajuda a manter e desenvolver softwares, aplicativos, ferramentas digitais e projetos open source.

<a href="https://www.buymeacoffee.com/jonathandebrito" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" style="height: 60px !important;width: 217px !important;" ></a>

<a href="https://botapix.com/s/jonathandebrito" target="_blank"><img src="./assets/support/pix.png" alt="Apoie com um Pix" style="height: 60px !important; width: 217px !important;" ></a>
