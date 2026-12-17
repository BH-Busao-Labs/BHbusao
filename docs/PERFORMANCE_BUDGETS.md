# Performance budgets e medições

## Metas (Prompt Mestre)
- Inicialização a frio ≤ 3 s · telas ≤ 1 s · consultas locais ≤ 200 ms · interações ≤ 100 ms · RAM Android ≤ 200/300 MB · perda da base válida = 0.

## Medições reproduzíveis — planejador sobre GTFS oficial (2026-12-17)

Ambiente: Linux x86-64, Node.js 22.24.0 (`node:sqlite`), banco `bhbusao-full.sqlite` (675 MB: 326 rotas, 9.926 paradas, 113.808 viagens, 6.698.135 stop_times, 6.584.327 conexões materializadas).
Ferramentas: `scripts/plan-fast.mjs` (A* time-dependent sobre conexões indexadas por `from_stop`), `scripts/next-departures.mjs`.
Data consultada: 2026-12-16 (quarta-feira) 08:00, Belo Horizonte.

| Consulta | n | min (ms) | média | p50 | p95 | máx |
|---|---|---|---|---|---|---|
| Viagem direta (15140072 → 14793236, linha 326, 0 transbordo) | 15 | 8 | 13 | 10 | 14 | 66 |
| Viagem com 2 transbordos (14784937 → 14789441) | 15 | 304 | 604 | 432 | 1302 | 1514 |
| Próximas partidas por parada (limite 12) | 1 | — | — | 9,5 | — | — |

- Importação GTFS → SQLite completa (inclui materialização de conexões e partidas): 2 min 30 s (Node 22, streaming de `stop_times.txt`).
- Varredura CSA completa da rede (`scripts/plan-trip.mjs`, uma amostra): ~6,7 s — não usado na interface; mantido como referência de corretude.
- Cada percurso retornado é validado contra a sequência real de `stop_times` (consulta SQL independente).

## Pendências
- Benchmarks em Android/iOS/desktop reais, memória e consumo energético.
- Medições de inicialização e renderização de mapas por plataforma.
