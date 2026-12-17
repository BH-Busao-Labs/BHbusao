# Arquitetura — BH Busão

## Visão geral

Monorepo npm workspaces:

- `packages/core` — núcleo compartilhado de domínio, dados (PBH, GTFS), geo, transporte/planejamento.
- `apps/web` — aplicação Web/PWA (Vite + React + Leaflet), consome `@bhbusao/core`.
- `apps/desktop` — Electron empacotando o build do web app.
- `apps/android` — app Android nativo (Kotlin) com servidor HTTP local, WebView e cache offline.
- `apps/ios` — app nativo SwiftUI com cache offline e MapKit.
- `site` — portal institucional (Astro, GitHub Pages).

## Núcleo compartilhado (`packages/core`)

- `domain/models.ts` — modelos canônicos: `Line`, `Stop`, `Itinerary`, `Schedule`, `VehiclePosition`, `Alert`, `TripPlan`, `Favorite`, `HistoryEntry`, `AppSettings`.
- `geo/geo.ts` — `haversineMeters`, `bearingDeg`, `BH_BOUNDS`, `withinBH`, `normalizeText`, `dataFreshness`.
- `data/pbh.ts` — adaptadores PBH: `parseJsonFeed`, `parseCsvFeed`, `parseLineConversionCsv`, `toVehiclePosition`, `freshnessFor`.
- `data/gtfs.ts` — parsing CSV GTFS (`parseCsv`, `parseGtfsTime`).
- `transport/planner.ts` — `nearestStops`, `buildGraph`, `planTrip` (Dijkstra com penalidade de transbordo).

## Contratos entre plataformas

Os modelos TypeScript do core são a fonte de verdade para Web e desktop. Android e iOS re-implementam os mesmos contratos em Kotlin/Swift (mesmas chaves JSON: `NV`, `NL`, `HR`, `LT`, `LG`, `VL`, `SV`, `DT`) e aplicam as mesmas validações (BH bounds, freshness, normalização). A tabela `bhtrans_bdlinha.csv` (`NumeroLinha;Linha;Nome`) é consumida por todas as plataformas.

## Fluxo de dados (tempo real)

PBH `?param=D` (JSON) / `?param=C` (CSV) → adaptador → `VehiclePosition` → cache local → UI. A última base válida é preservada em caso de falha.

## Servidor Android

Bind exclusivo em `127.0.0.1`, autenticação por bearer token (32 bytes `SecureRandom`), escopos, TTL, renovação, revogação, validação de Host/Origin, CORS restrito, rate limit 120/min, limite de 64 KiB. Credencial entregue à WebView via `JavascriptInterface`. Ver `docs/ANDROID_SERVER.md`.

## Mapas

- Web: Leaflet + OpenStreetMap.
- iOS: MapKit.
- Android: não implementado (PARCIALMENTE IMPLEMENTADO).
- Desktop: web app embutido.

## Planejamento

Dijkstra sobre grafo de paradas (rides ao longo de itinerários + caminhada ≤400m) com penalidade de transbordo. Web ainda exibe stub de UX; core possui `planTrip`.

## Funcionamento offline

- Web: cache em memória/IndexedDB (pendente).
- Android: arquivos em `Context.filesDir/pbh`.
- iOS: Application Support (`CacheStore`).
- Desktop: web build embutido.

## CI/CD

GitHub Actions: `ci.yml` (core, web, site, SBOM, audit), `deploy-site.yml` (Pages), `desktop.yml` (Linux/Windows/macOS), `android.yml` (unit + instrumented + release), `ios.yml` (XcodeGen + XCTest + build).
