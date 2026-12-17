# Qualidade dos dados

## Base GTFS oficial (PBH)

Gerada a partir de `GTFSBHTRANS.zip` (obtido 2026-12-17, SHA-256 registrado em `../BHbusao-work/source-data/manifests/`).

| Métrica | Valor |
|---|---|
| Agências | 2 |
| Rotas | 326 |
| Paradas | 9.926 |
| Viagens | 113.808 |
| stop_times | 6.698.135 |
| Pontos de geometria (shapes) | 259.408 |
| Serviços no calendário | 14 |
| Exceções de calendário | 67 |

Banco SQLite de referência: `bhbusao-full.sqlite` (675 MB, fora do Git), construído por `scripts/gtfs-to-sqlite.mjs` (Node 22, `node:sqlite`, streaming de `stop_times.txt`). Índices por rota, serviço, viagem, parada e geometria.

## Divergências bdlinha × GTFS

- `bdlinha`: 2.772 entradas (sublinhas), 1.807 com rota GTFS correspondente.
- 965 entradas sem correspondência, agregadas em 319 bases distintas (`0100`, `1030`, `1120A`...).
- Essas 319 bases nunca aparecem no GTFS convencional; hipótese com evidência parcial: pertencem ao sistema suplementar (GTFS suplementar está desativado no catálogo) ou a linhas desativadas.
- Todas as rotas GTFS têm entrada no `bdlinha` (0 sem correspondência).

Classificação: PARCIALMENTE IMPLEMENTADO (investigação adicional depende do GTFS suplementar).

## Fixtures

Fixtures de teste estão identificadas nos testes unitários. Nenhum dado real é apresentado como fixture.
