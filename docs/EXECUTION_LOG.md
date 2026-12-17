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

## 2026-12-17 (rodada 2) — Serviço local + UI de planejamento e partidas
- `packages/core/src/transport/astar.ts`: planejador A* reutilizável com `PlannerProvider` + testes comparando com referência exaustiva (`astar.test.mjs`).
- `scripts/local-api.mjs`: serviço HTTP local em `127.0.0.1` com token Bearer, validação de Host/Origin, endpoints `/api/v1/status`, `/lines`, `/stops`, `/stops/:id/departures`, `/plan`; serve o build Web injetando o token apenas no HTML em memória.
- Web: página Viagens chama `/api/v1/plan` e desenha percursos/embarques/desembarques no mapa; página Parada consulta próximas partidas programadas. No site estático sem serviço local, exibe mensagem explícita (sem backend hospedado).
- Teste manual: 401 sem token; plano direto 57 ms; 2 transbordos OK; partidas ordenadas.
- Próximo: empacotar o serviço local no Electron/Android, testes E2E de UI, geometria/partidas no iOS.
