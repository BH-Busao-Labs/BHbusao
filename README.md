# BH Busão

Plataforma open source, local-first, de mobilidade urbana para Belo Horizonte/MG. Transporte público em tempo real, mapas, planejamento de viagens e IA local.

- Repositório: https://github.com/BH-Busao-Labs/BHbusao
- Licença: MIT
- Escopo: exclusivamente Belo Horizonte/MG

## Estrutura

- `packages/core` — núcleo de domínio, dados, transporte, geo
- `apps/web` — aplicação web/PWA
- `site` — portal institucional (GitHub Pages)
- `docs` — documentação

## Desenvolvimento

```bash
npm install
npm run build
```

## Fontes de dados

PBH/SUMOB: portal de dados abertos (tempo real de ônibus), horários e itinerários. Ver docs/DATA_SOURCES.md.
EOF