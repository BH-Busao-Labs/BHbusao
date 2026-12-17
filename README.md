# BH Busão

Plataforma open source (MIT), local-first, de mobilidade urbana para Belo Horizonte/MG. Catálogo oficial GTFS (linhas, paradas, itinerários e horários), planejamento de viagens com calendários reais e mapas. O rastreamento de veículos em tempo real está implementado nos adaptadores, mas a validação com o feed oficial PBH está bloqueada por WAF no ambiente do projeto.

- Repositório: https://github.com/BH-Busao-Labs/BHbusao
- Portal: https://bh-busao-labs.github.io/BHbusao/
- Licença: MIT
- Escopo: exclusivamente Belo Horizonte/MG

## Estrutura

- `packages/core` — núcleo de domínio, dados (PBH, GTFS), geo, transporte
- `apps/web` — aplicação Web/PWA (Vite + React + Leaflet)
- `apps/desktop` — Electron (AppImage, DEB, RPM, NSIS, zip)
- `apps/android` — app Android nativo (Kotlin, servidor HTTP local)
- `apps/ios` — app iOS nativo (SwiftUI, MapKit)
- `site` — portal institucional (Astro, GitHub Pages)
- `docs` — documentação

## Desenvolvimento

```bash
source ~/.nvm/nvm.sh && nvm use 22
npm install
npm run build
```

## Comandos por workspace

```bash
npm run build -w @bhbusao/core
npm test -w @bhbusao/core
npm run build -w @bhbusao/web
npm run build -w @bhbusao/site
```

## Fontes de dados

PBH/SUMOB: portal de dados abertos (tempo real de ônibus), horários e itinerários. Endpoints: `https://temporeal.pbh.gov.br/?param=D` (JSON) e `?param=C` (CSV). Conversão de linhas: `bhtrans_bdlinha.csv`. O feed de coordenadas em tempo real ainda não foi validado com dados reais. Ver `docs/DATA_SOURCES.md`.

## Limitações conhecidas

- Validação real dos endpoints PBH bloqueada por WAF no ambiente do projeto.
- Android/iOS builds dependem de SDKs (CI).
- Pacotes não assinados com certificados de produção.

---

### ☕ Apoie meus projetos

Gostou do meu trabalho? Sua contribuição ajuda a manter e desenvolver softwares, aplicativos, ferramentas digitais e projetos open source.

<a href="https://www.buymeacoffee.com/jonathandebrito" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" style="height: 60px !important;width: 217px !important;" ></a>

<a href="https://botapix.com/s/jonathandebrito" target="_blank"><img src="./assets/support/pix.png" alt="Apoie com um Pix" style="height: 60px !important; width: 217px !important;" ></a>
