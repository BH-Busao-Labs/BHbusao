package com.bhbusao.app

import com.bhbusao.app.data.GtfsDatabase
import com.bhbusao.app.data.PlannerSqliteProvider
import com.bhbusao.app.data.TransportRepository
import com.bhbusao.app.data.VehicleFeed
import com.bhbusao.app.planner.PlanOptions
import com.bhbusao.app.planner.Planner
import com.bhbusao.app.security.RateLimiter
import com.bhbusao.app.security.Scope
import com.bhbusao.app.security.TokenStore
import fi.iki.elonen.NanoHTTPD
import java.io.IOException
import java.net.URLDecoder
import java.util.Calendar
import java.util.TimeZone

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
    private val gtfsProvider: (() -> GtfsDatabase?)? = null,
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
        val contentType = session.headers["content-type"]
        if (length > 0 && (contentType == null || !contentType.startsWith("application/json"))) {
            return error(Response.Status.UNSUPPORTED_MEDIA_TYPE, "invalid_content_type")
        }

        // Unauthenticated, non-sensitive endpoint.
        if (session.uri == "/health" && session.method == Method.GET) {
            return json(Response.Status.OK, """{"status":"ok"}""")
        }

        val bearer = session.headers["authorization"]
            ?.takeIf { it.startsWith("Bearer ") }
            ?.removePrefix("Bearer ")
            ?.trim()

        // Local data API consumed by the shared Web UI (same contract as scripts/local-api.mjs).
        if (session.uri.startsWith("/api/v1/")) return serveApi(session, bearer)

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

    /**
     * Data endpoints backed by the on-device GTFS SQLite base. All planning and
     * departures queries use the same active-service calendar rules.
     */
    private fun serveApi(session: IHTTPSession, bearer: String?): Response {
        val uri = session.uri
        val method = session.method
        val g = gtfsProvider?.invoke()
        return when {
            uri == "/api/v1/status" && method == Method.GET ->
                authorized(bearer, Scope.TRANSPORT_READ) {
                    if (g == null) noDatabase()
                    else {
                        val counts = g.counts().entries.joinToString(",") { "${str(it.key)}:${it.value}" }
                        json(
                            Response.Status.OK,
                            """{"version":"1","source":"pbh-gtfs","dataVersion":${g.file?.lastModified() ?: 0},"counts":{$counts}}""",
                        )
                    }
                }
            uri == "/api/v1/vehicles" && method == Method.GET ->
                authorized(bearer, Scope.TRANSPORT_READ) {
                    val repo = repository
                    if (repo == null) {
                        json(Response.Status.SERVICE_UNAVAILABLE, """{"error":"source_unavailable"}""")
                    } else {
                        val feed = VehicleFeed.normalize(repo.vehicles(), repo.lineMap(), System.currentTimeMillis())
                        json(
                            if (feed.available) Response.Status.OK else Response.Status.SERVICE_UNAVAILABLE,
                            feed.toJson(),
                        )
                    }
                }
            uri == "/api/v1/lines" && method == Method.GET ->
                authorized(bearer, Scope.TRANSPORT_READ) {
                    if (g == null) noDatabase()
                    else {
                        val q = query(session, "q")?.trim().orEmpty()
                        val rows = g.searchLines(q, 100).joinToString(",") { r ->
                            """{"route_id":${str(r.routeId)},"short_name":${r.shortName?.let { str(it) } ?: "null"},"long_name":${r.longName?.let { str(it) } ?: "null"}}"""
                        }
                        json(Response.Status.OK, """{"rows":[$rows]}""")
                    }
                }
            uri == "/api/v1/stops" && method == Method.GET ->
                authorized(bearer, Scope.TRANSPORT_READ) {
                    if (g == null) noDatabase()
                    else {
                        val q = query(session, "q")?.trim().orEmpty()
                        val rows = g.searchStops(q, 100).joinToString(",") { r ->
                            """{"stop_id":${str(r.stopId)},"code":${r.code?.let { str(it) } ?: "null"},"name":${str(r.name)},"lat":${r.lat ?: "null"},"lon":${r.lon ?: "null"}}"""
                        }
                        json(Response.Status.OK, """{"rows":[$rows]}""")
                    }
                }
            uri.startsWith("/api/v1/stops/") && uri.endsWith("/departures") && method == Method.GET -> {
                val stopId = URLDecoder.decode(
                    uri.removePrefix("/api/v1/stops/").removeSuffix("/departures"), "UTF-8",
                )
                authorized(bearer, Scope.TRANSPORT_READ) {
                    if (g == null) noDatabase()
                    else {
                        val now = brtNow()
                        val date = query(session, "date") ?: now.date
                        val time = query(session, "time") ?: now.time
                        val sec = parseSec(date, time)
                            ?: return@authorized error(Response.Status.BAD_REQUEST, "invalid_datetime")
                        val limit = query(session, "limit")?.toIntOrNull() ?: 12
                        val services = g.activeServices(date)
                        if (services.isEmpty()) {
                            json(Response.Status.OK, """{"error":"no_service"}""")
                        } else {
                            val rows = g.departures(stopId, sec, services, limit).joinToString(",") { d ->
                                """{"dep":${d.dep},"trip_id":${str(d.tripId)},"direction":${d.direction},"headsign":${d.headsign?.let { str(it) } ?: "null"},"route_id":${str(d.routeId)},"short_name":${d.shortName?.let { str(it) } ?: "null"},"long_name":${d.longName?.let { str(it) } ?: "null"}}"""
                            }
                            val svc = services.sorted().joinToString(",") { str(it) }
                            json(Response.Status.OK, """{"rows":[$rows],"services":[$svc]}""")
                        }
                    }
                }
            }
            uri == "/api/v1/plan" && method == Method.GET ->
                authorized(bearer, Scope.TRIP_PLAN) {
                    if (g == null) noDatabase()
                    else {
                        val origin = query(session, "origin")?.trim().orEmpty()
                        val dest = query(session, "dest")?.trim().orEmpty()
                        if (origin.isEmpty() || dest.isEmpty()) {
                            return@authorized error(Response.Status.BAD_REQUEST, "missing_origin_or_dest")
                        }
                        val now = brtNow()
                        val date = query(session, "date") ?: now.date
                        val time = query(session, "time") ?: now.time
                        val sec = parseSec(date, time)
                            ?: return@authorized error(Response.Status.BAD_REQUEST, "invalid_datetime")
                        val maxRides = (query(session, "maxRides")?.toIntOrNull() ?: 4).coerceIn(1, 6)
                        val services = g.activeServices(date)
                        if (services.isEmpty()) {
                            json(Response.Status.OK, """{"error":"no_service"}""")
                        } else {
                            val started = System.currentTimeMillis()
                            val journey = Planner.planJourney(
                                PlannerSqliteProvider(g, services),
                                PlanOptions(origin, dest, sec, maxRides),
                            )
                            val elapsed = System.currentTimeMillis() - started
                            if (journey == null) {
                                json(Response.Status.OK, """{"journey":null,"elapsedMs":$elapsed}""")
                            } else {
                                val legs = journey.legs.joinToString(",") { l ->
                                    val r = g.tripRoute(l.tripId)
                                    val route = if (r == null) "null" else
                                        """{"route_id":${str(r.routeId)},"short_name":${r.shortName?.let { str(it) } ?: "null"},"long_name":${r.longName?.let { str(it) } ?: "null"},"direction":${r.direction}}"""
                                    val bn = g.stopName(l.boardStop)
                                    val an = g.stopName(l.alightStop)
                                    """{"tripId":${str(l.tripId)},"boardStop":${str(l.boardStop)},"alightStop":${str(l.alightStop)},"dep":${l.dep},"arr":${l.arr},"route":$route,"boardStopName":${bn?.let { str(it) } ?: "null"},"alightStopName":${an?.let { str(it) } ?: "null"}}"""
                                }
                                json(
                                    Response.Status.OK,
                                    """{"journey":{"legs":[$legs],"arrivalSec":${journey.arrivalSec},"rides":${journey.rides},"transfers":${journey.transfers}},"elapsedMs":$elapsed}""",
                                )
                            }
                        }
                    }
                }
            else -> error(Response.Status.NOT_FOUND, "not_found")
        }
    }

    private fun noDatabase(): Response =
        json(Response.Status.SERVICE_UNAVAILABLE, """{"error":"no_database"}""")

    private fun query(session: IHTTPSession, name: String): String? =
        session.parameters[name]?.firstOrNull()

    private data class BrtNow(val date: String, val time: String)

    private fun brtNow(): BrtNow {
        val cal = Calendar.getInstance(TimeZone.getTimeZone("America/Sao_Paulo"))
        return BrtNow(
            "%04d%02d%02d".format(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH)),
            "%02d:%02d".format(cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE)),
        )
    }

    private fun parseSec(date: String, time: String): Int? {
        if (!Regex("""\d{8}""").matches(date) || !Regex("""\d{2}:\d{2}""").matches(time)) return null
        val h = time.substring(0, 2).toInt()
        val m = time.substring(3, 5).toInt()
        if (h > 23 || m > 59) return null
        return h * 3600 + m * 60
    }

    /** Minimal JSON string encoder (no external dependency, testable on the JVM). */
    private fun str(s: String): String {
        val sb = StringBuilder(s.length + 2)
        sb.append('"')
        for (ch in s) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch < ' ') sb.append("\\u%04x".format(ch.code)) else sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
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
