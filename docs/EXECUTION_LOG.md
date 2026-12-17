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
