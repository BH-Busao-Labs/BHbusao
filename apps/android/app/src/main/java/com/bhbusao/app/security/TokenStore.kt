package com.bhbusao.app.security

import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap

enum class Scope(val value: String) {
    TRANSPORT_READ("transport:read"),
    GEO_READ("geo:read"),
    TRIP_PLAN("trip:plan"),
    ADMIN("admin"),
}

data class Token(
    val value: String,
    val scopes: Set<Scope>,
    val issuedAt: Long,
    val expiresAt: Long,
    @Volatile var revoked: Boolean = false,
) {
    fun isValid(now: Long): Boolean = !revoked && now < expiresAt
    fun hasScope(scope: Scope): Boolean = scopes.contains(scope)
}

/**
 * In-memory store of cryptographically random bearer tokens with scopes,
 * expiry, renewal and revocation. Tokens are never persisted to disk.
 */
class TokenStore(
    private val clock: () -> Long = System::currentTimeMillis,
    private val ttlMs: Long = DEFAULT_TTL_MS,
) {
    private val random = SecureRandom()
    private val tokens = ConcurrentHashMap<String, Token>()

    fun issue(scopes: Set<Scope>): Token {
        val bytes = ByteArray(TOKEN_BYTES)
        random.nextBytes(bytes)
        val value = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
        val now = clock()
        val token = Token(value, scopes.toSet(), now, now + ttlMs)
        tokens[value] = token
        return token
    }

    /** Returns the token only when present, unexpired, not revoked and holding [scope]. */
    fun validate(value: String?, scope: Scope?): Token? {
        if (value.isNullOrBlank()) return null
        val token = tokens[value] ?: return null
        if (!token.isValid(clock())) return null
        if (scope != null && !token.hasScope(scope)) return null
        return token
    }

    /** Invalidates the old token and issues a new one with the same scopes. */
    fun renew(value: String): Token? {
        val token = validate(value, null) ?: return null
        token.revoked = true
        return issue(token.scopes)
    }

    fun revoke(value: String): Boolean {
        val token = tokens[value] ?: return false
        token.revoked = true
        return true
    }

    fun revokeAll() {
        tokens.values.forEach { it.revoked = true }
    }

    fun prune() {
        val now = clock()
        tokens.entries.removeIf { !it.value.isValid(now) }
    }

    companion object {
        const val TOKEN_BYTES = 32
        const val DEFAULT_TTL_MS = 15 * 60_000L
    }
}
