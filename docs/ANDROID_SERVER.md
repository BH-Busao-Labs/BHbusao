# Servidor HTTP local do Android

Implementado em `apps/android` (Kotlin + NanoHTTPD), bind exclusivo em `127.0.0.1` (porta efêmera).

## Modelo de segurança

- **Host**: cabeçalho `Host` deve ser exatamente `127.0.0.1:<porta>`.
- **Origin**: quando presente, deve ser `http://127.0.0.1:<porta>` (a WebView legítima).
- **Tokens**: 32 bytes de `SecureRandom`, Base64URL, com escopos (`transport:read`, `geo:read`, `trip:plan`, `admin`), validade (15 min), renovação (`/admin/rotate`) e revogação (`/admin/revoke`, `revokeAll` no `onDestroy`).
- **Rate limiting**: janela deslizante por IP cliente (120 req/min).
- **Limites**: corpo máximo 64 KiB; `Content-Type` JSON obrigatório quando houver corpo.
- **CORS**: restrito à origem loopback; `Vary: Origin`; `Cache-Control: no-store`; `X-Content-Type-Options: nosniff`.
- **Autorização por endpoint**.
- **WebView**: apenas `file:///android_asset/` e loopback; navegação externa bloqueada; token entregue via `JavascriptInterface` (nunca em URL); `allowFileAccess=false`, `allowContentAccess=false`.
- **Rede**: `network_security_config` permite cleartext somente para `127.0.0.1`.

## Arquitetura da interface

A WebView carrega a interface compartilhada (build de `apps/web`) diretamente do servidor local em `http://127.0.0.1:<porta>/index.html`. O servidor entrega apenas ativos estáticos públicos (com proteção contra path traversal e CSP), nunca dados. A origem da página coincide com a origem da API (`127.0.0.1`), garantindo validação de Origin sem exceções.

Os endpoints `/transport/*` são servidos por `TransportRepository`, que consulta a PBH, converte e mantém a última base válida em disco (`filesDir/pbh`), retornando `{source, url, fetchedAt, stale, data}`.

## Endpoints

| Método | Caminho | Escopo |
|---|---|---|
| GET | /health | público (sem dados) |
| GET | /transport/lines | transport:read |
| GET | /transport/vehicles | transport:read |
| GET | /transport/stops | transport:read |
| GET | /geo/reverse | geo:read |
| POST | /trip/plan | trip:plan |
| POST | /admin/rotate | admin |
| POST | /admin/revoke | admin |

## Testes

- Unitários JVM: `TokenStoreTest` (8), `RateLimiterTest` (3) — verdes no CI.
- Instrumentados em emulador API 29: `LocalServerInstrumentedTest` (11 casos) — verdes no CI.
- Pendente: testes em dispositivo físico (acesso de outras apps, portas, ciclo de vida).
