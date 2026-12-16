package com.bhbusao.app.security

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RateLimiterTest {

    private var now = 0L
    private val limiter = RateLimiter(maxRequests = 3, windowMs = 1_000, clock = { now })

    @Test
    fun allowsUpToLimitThenBlocks() {
        assertTrue(limiter.allow("a"))
        assertTrue(limiter.allow("a"))
        assertTrue(limiter.allow("a"))
        assertFalse(limiter.allow("a"))
    }

    @Test
    fun windowSlides() {
        repeat(3) { limiter.allow("a") }
        assertFalse(limiter.allow("a"))
        now += 1_001
        assertTrue(limiter.allow("a"))
    }

    @Test
    fun keysAreIndependent() {
        repeat(3) { limiter.allow("a") }
        assertFalse(limiter.allow("a"))
        assertTrue(limiter.allow("b"))
    }
}
