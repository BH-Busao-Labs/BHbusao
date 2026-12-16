# Servidor HTTP local do Android

Implementado em `apps/android` (Kotlin + NanoHTTPD), bind exclusivo em `127.0.0.1` (porta efêmera).

## Modelo de segurança

- **Host**: cabeçalho `Host` deve ser exatamente `127.0.0.1:<porta>`.
- **Origin**: quando presente, deve ser `http://127.0.0.1:<porta>` (a WebView legítima).
- **Tokens**: 32 bytes de `SecureRandom`, Base64URL, com escopos (`transport:read`, `geo:read`, `trip:plan`, `admin`), validade (15 min), renovação (`/admin/rotate`) e revogação (`/admin/revoke`, `revokeAll` no `onDestroy`).
- **Rate limiting**: janela deslizante por IP cliente (120 req/min).
- **Limites**: corpo máximo 64 KiB; `Content-Type` JSON obrigatório quando presente.
- **CORS**: restrito à origem loopback; `Vary: Origin`; `Cache-Control: no-store`; `X-Content-Type-Options: nosniff`.
- **Autorização por endpoint**.
- **WebView**: `file:///android_asset/` e loopback permitidos; navegação externa bloqueada; token entregue via `JavascriptInterface` (nunca em URL); `allowFileAccess=false`, `allowContentAccess=false`.
- **Rede**: `network_security_config` permite cleartext somente para `127.0.0.1`.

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

Testes unitários JVM: `TokenStoreTest`, `RateLimiterTest` (executados no CI, `gradle testDebugUnitTest`).

Pendente: testes instrumentados em dispositivo/emulador (acesso de outras apps, portas, WebView, ciclo de vida) a executar em ambiente Android real.
