package com.bhbusao.app

import com.bhbusao.app.data.TransportRepository
import com.bhbusao.app.security.RateLimiter
import com.bhbusao.app.security.Scope
import com.bhbusao.app.security.TokenStore
import fi.iki.elonen.NanoHTTPD
import java.io.IOException

/**
 * Embedded HTTP server bound exclusively to 127.0.0.1.
 *
 * Security model:
 *  - Host header must match the actual loopback authority.
 *  - Origin, when present, must be the loopback origin (the WebView).
 *  - Bearer tokens with scopes, expiry, renewal and revocation.
 *  - Per-client rate limiting and request size limits.
 *  - Per-endpoint authorization.
 */
class LocalServer(
    port: Int = 0,
    private val tokenStore: TokenStore,
    private val rateLimiter: RateLimiter = RateLimiter(),
    private val repository: TransportRepository? = null,
    private val assetLoader: ((String) -> ByteArray?)? = null,
) : NanoHTTPD("127.0.0.1", port) {

    val boundPort: Int get() = listeningPort

    val loopbackOrigin: String get() = "http://127.0.0.1:$boundPort"

    @Suppress("DEPRECATION")
    override fun serve(session: IHTTPSession): Response {
        val expectedHost = "127.0.0.1:$boundPort"
        if (session.headers["host"] != expectedHost) {
            return error(Response.Status.FORBIDDEN, "invalid_host")
        }
        val origin = session.headers["origin"]
        if (origin != null && origin != loopbackOrigin) {
            return error(Response.Status.FORBIDDEN, "invalid_origin")
        }
        if (!rateLimiter.allow(session.remoteIpAddress ?: "unknown")) {
            return error(Response.Status.TOO_MANY_REQUESTS, "rate_limited")
        }
        if (session.method == Method.OPTIONS) {
            return addCors(newFixedLengthResponse(Response.Status.NO_CONTENT, "text/plain", ""))
        }
        val length = session.headers["content-length"]?.toLongOrNull() ?: 0
        if (length > MAX_BODY_BYTES) {
            return error(Response.Status.PAYLOAD_TOO_LARGE, "payload_too_large")
        }
        // Only bodies need a media type; bodyless POSTs are allowed.
        val contentType = session.headers["content-type"]
        if (length > 0 && (contentType == null || !contentType.startsWith("application/json"))) {
            return error(Response.Status.UNSUPPORTED_MEDIA_TYPE, "invalid_content_type")
        }

        // Unauthenticated, non-sensitive endpoint.
        if (session.uri == "/health" && session.method == Method.GET) {
            return json(Response.Status.OK, """{"status":"ok"}""")
        }

        // Static UI assets (public app files, never data). Path traversal is rejected.
        if (session.method == Method.GET && assetLoader != null && !session.uri.startsWith("/transport") &&
            !session.uri.startsWith("/geo") && !session.uri.startsWith("/trip") && !session.uri.startsWith("/admin")
        ) {
            val path = if (session.uri == "/") "/index.html" else session.uri
            if (!path.contains("..")) {
                assetLoader.invoke(path)?.let { bytes ->
                    return newFixedLengthResponse(
                        Response.Status.OK,
                        mimeFor(path),
                        java.io.ByteArrayInputStream(bytes),
                        bytes.size.toLong(),
                    ).addSecurityHeaders()
                }
            }
            return error(Response.Status.NOT_FOUND, "not_found")
        }

        val bearer = session.headers["authorization"]
            ?.takeIf { it.startsWith("Bearer ") }
            ?.removePrefix("Bearer ")
            ?.trim()

        return when {
            session.uri == "/transport/lines" && session.method == Method.GET ->
                authorized(bearer, Scope.TRANSPORT_READ) {
                    json(Response.Status.OK, repository?.lines() ?: """{"source":"none","data":[]}""")
                }
            session.uri == "/transport/vehicles" && session.method == Method.GET ->
                authorized(bearer, Scope.TRANSPORT_READ) {
                    json(Response.Status.OK, repository?.vehicles() ?: """{"source":"none","data":[]}""")
                }
            session.uri == "/transport/stops" && session.method == Method.GET ->
                authorized(bearer, Scope.TRANSPORT_READ) { json(Response.Status.OK, """{"stops":[]}""") }
            session.uri == "/geo/reverse" && session.method == Method.GET ->
                authorized(bearer, Scope.GEO_READ) { json(Response.Status.OK, """{"address":null}""") }
            session.uri == "/trip/plan" && session.method == Method.POST ->
                authorized(bearer, Scope.TRIP_PLAN) { json(Response.Status.OK, """{"alternatives":[]}""") }
            session.uri == "/admin/rotate" && session.method == Method.POST ->
                authorized(bearer, Scope.ADMIN) {
                    val renewed = tokenStore.renew(bearer!!)
                    if (renewed == null) error(Response.Status.UNAUTHORIZED, "invalid_token")
                    else json(Response.Status.OK, """{"expiresAt":${renewed.expiresAt}}""")
                }
            session.uri == "/admin/revoke" && session.method == Method.POST ->
                authorized(bearer, Scope.ADMIN) {
                    tokenStore.revokeAll()
                    json(Response.Status.OK, """{"revoked":true}""")
                }
            else -> error(Response.Status.NOT_FOUND, "not_found")
        }
    }

    private fun authorized(
        bearer: String?,
        scope: Scope,
        handler: () -> Response,
    ): Response {
        val token = tokenStore.validate(bearer, scope)
            ?: return error(Response.Status.UNAUTHORIZED, "unauthorized")
        return handler().also { it.addHeader("X-Token-Expires-At", token.expiresAt.toString()) }
    }

    private fun json(status: Response.Status, body: String): Response =
        addCors(newFixedLengthResponse(status, "application/json", body))

    private fun error(status: Response.Status, code: String): Response =
        json(status, """{"error":"$code"}""")

    private fun mimeFor(path: String): String = when (path.substringAfterLast('.', "")) {
        "html" -> "text/html"
        "js" -> "text/javascript"
        "css" -> "text/css"
        "json", "map" -> "application/json"
        "png" -> "image/png"
        "svg" -> "image/svg+xml"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        else -> "application/octet-stream"
    }

    private fun Response.addSecurityHeaders(): Response {
        addHeader("X-Content-Type-Options", "nosniff")
        addHeader("Referrer-Policy", "no-referrer")
        addHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data: https://*.tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; connect-src 'self'")
        return this
    }

    private fun addCors(response: Response): Response {
        response.addHeader("Access-Control-Allow-Origin", loopbackOrigin)
        response.addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        response.addHeader("Access-Control-Allow-Headers", "Authorization, Content-Type")
        response.addHeader("Access-Control-Max-Age", "600")
        response.addHeader("Vary", "Origin")
        response.addHeader("X-Content-Type-Options", "nosniff")
        response.addHeader("Cache-Control", "no-store")
        return response
    }

    fun startServer() {
        try {
            start(SOCKET_READ_TIMEOUT, true)
        } catch (e: IOException) {
            throw IllegalStateException("Failed to start local server", e)
        }
    }

    fun stopServer() = stop()

    companion object {
        const val MAX_BODY_BYTES = 64 * 1024L
    }
}
