package com.bhbusao.app.security

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TokenStoreTest {

    private var now = 1_000_000L
    private val store = TokenStore(clock = { now }, ttlMs = 60_000)

    @Test
    fun issuedTokenIsValidForItsScope() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertNotNull(store.validate(t.value, Scope.TRANSPORT_READ))
    }

    @Test
    fun tokenWithoutScopeIsRejected() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertNull(store.validate(t.value, Scope.ADMIN))
    }

    @Test
    fun expiredTokenIsRejected() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        now += 60_001
        assertNull(store.validate(t.value, Scope.TRANSPORT_READ))
    }

    @Test
    fun revokedTokenIsRejected() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertTrue(store.revoke(t.value))
        assertNull(store.validate(t.value, Scope.TRANSPORT_READ))
    }

    @Test
    fun revokeAllInvalidatesEverything() {
        val a = store.issue(setOf(Scope.TRANSPORT_READ))
        val b = store.issue(setOf(Scope.ADMIN))
        store.revokeAll()
        assertNull(store.validate(a.value, null))
        assertNull(store.validate(b.value, null))
    }

    @Test
    fun renewalInvalidatesOldTokenAndKeepsScopes() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ, Scope.TRIP_PLAN))
        val renewed = store.renew(t.value)
        assertNotNull(renewed)
        assertNull(store.validate(t.value, null))
        assertNotNull(store.validate(renewed!!.value, Scope.TRIP_PLAN))
        assertTrue(renewed.value != t.value)
    }

    @Test
    fun unknownAndBlankTokensAreRejected() {
        assertNull(store.validate(null, null))
        assertNull(store.validate("", null))
        assertNull(store.validate("not-a-real-token", null))
    }

    @Test
    fun tokensAreRandomAndSufficientlyLong() {
        val a = store.issue(setOf(Scope.TRANSPORT_READ))
        val b = store.issue(setOf(Scope.TRANSPORT_READ))
        assertFalse(a.value == b.value)
        assertTrue(a.value.length >= 43) // 32 bytes base64url without padding
    }
}
