# Paridade do planejador — TypeScript, Kotlin e Swift

O planejamento de viagens existe em três implementações independentes que precisam devolver
o mesmo resultado para as mesmas entradas:

| Plataforma | Arquivo | Consumidor |
| --- | --- | --- |
| TypeScript | `packages/core/src/transport/astar.ts` (`planJourney`) | Web, Electron, serviço local de referência |
| Kotlin | `apps/android/app/src/main/java/com/bhbusao/app/planner/Planner.kt` | Android (via `PlannerSqliteProvider` e `/api/v1/plan`) |
| Swift | `apps/ios/BHBusao/Services/PlanCore.swift` (`PlanCore.planJourney`) | iOS (via `PlannerSQLiteProvider`) |

As três implementações seguem a mesma semântica. Este documento é a especificação de
referência usada para revisar qualquer divergência.

## Entrada

```ts
interface PlanOptions {
  fromStopId: string;
  toStopId: string;
  departAfter: number;      // segundos desde a meia-noite do dia de serviço
  date: string;             // YYYY-MM-DD (America/Sao_Paulo)
  maxWaitSec?: number;      // espera máxima no embarque
  transferBufferSec?: number;
  windowSec?: number;
  maxRides?: number;
}
```

- `departAfter` é segundos desde a meia-noite e aceita valores ≥ 24h (serviço noturno).
- A data seleciona os serviços ativos via `calendar` + `calendar_dates`.
- `maxWaitSec` limita a janela de embarque; `transferBufferSec` é aplicado **somente** na
  troca de veículo; `windowSec` limita a duração total; `maxRides` limita transbordos.

## Contrato do provedor

O planejador não conhece SQLite. Ele consulta um `PlannerProvider` sob demanda:

| Operação | Contrato |
| --- | --- |
| `activeServices(date)` | Serviços ativos na data (calendário + exceções). |
| `connectionsFrom(stopId, after, until)` | Conexões saindo da parada na janela. |
| `tripConnections(tripId)` | Sequência real de conexões da viagem. |

TS: `PlannerProvider` em `astar.ts`; Kotlin: `PlannerProvider` em `Planner.kt`; Swift:
`PlannerProvider` em `PlanCore.swift`. SQLite: `PlannerSqliteProvider` em
`apps/android/.../data/GtfsDatabase.kt` e `apps/ios/BHBusao/Services/GtfsDatabase.swift`.

## Algoritmo

Dijkstra temporal (sem heurística arbitrária) sobre estados `(parada, número de viagens)`.
O rótulo é multi-rótulo: uma chegada posterior pode ser mantida se abre uma janela de embarque
diferente (por exemplo, chegar antes de uma partida que a chegada anterior não alcança).

### Regras verificadas por teste

1. **Janela de embarque**: com `maxWaitSec`, o embarque em `t` é permitido em
   `[t + buffer, t + maxWait]`. Sem `maxWaitSec`, o limite é o fim da janela/busca.
2. **Dominância segura**: um rótulo só é descartado quando o anterior chega antes (ou no
   mesmo instante) e a janela do anterior já alcança o fim da janela do novo. Assim, uma
   chegada mais tarde com janela deslocada não é eliminada.
3. **Buffer**: aplicado apenas quando a conexão inicia uma nova viagem (troca de veículo),
   nunca na continuação da mesma viagem.
4. **Continuidade real**: a expansão de uma viagem segue a sequência real de conexões e
   para na primeira descontinuidade (não inventa trechos).
5. **Pais**: o caminho é reconstruído por chave completa de estado, não por parada, evitando
   perna incorreta quando a mesma parada aparece em rótulos diferentes.
6. **Fusão de pernas**: pernas consecutivas da mesma viagem são unidas.
7. **Horários > 24h**: tratados como segundos contínuos.
8. **Destino inalcançável**: retorna ausência de viagem (não lança exceção).

## Resultado

Cada viagem devolve serviços, viagens, linhas, sentidos, pernas com paradas de embarque e
desembarque, horários, transbordos e chegada final. A comparação entre plataformas usa o
resultado completo, nunca apenas a quantidade de viagens ou o horário final.

## Fixtures compartilhadas

`tests/fixtures/planner-fixtures.json` alimenta as três suítes:

| Consumidor | Suíte |
| --- | --- |
| TypeScript | `packages/core/tests/fixtures.test.mjs` |
| Kotlin | `apps/android/app/src/test/java/com/bhbusao/app/planner/PlannerTest.kt` |
| Swift | `apps/ios/BHBusaoTests/PlannerFixtureTests.swift` |

Casos cobertos atualmente: viagem direta com transbordo, ausência de serviço, buffer de
transbordo, horário após a meia-noite (> 24h), destino inalcançável e cenários adicionais de
espera máxima. A referência exaustiva independente (enumeração de todas as combinações de
embarque) está em `packages/core/tests/astar.test.mjs`, comparada caso a caso contra o
planejador.

## Como adicionar um caso

1. Edite `tests/fixtures/planner-fixtures.json` no formato `{ name, input, expected }`.
2. Rode as três suítes. TS localmente: `npm test -w @bhbusao/core`. Kotlin/Swift dependem de
   SDK Android/Xcode.
3. Se uma plataforma divergir, a fixture é a fonte da verdade: corrija a implementação, não
   a expectativa, exceto quando a referência exaustiva provar que a expectativa está errada.
