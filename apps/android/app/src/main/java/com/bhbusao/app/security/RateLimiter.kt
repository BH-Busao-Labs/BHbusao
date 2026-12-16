package com.bhbusao.app.security

import java.util.concurrent.ConcurrentHashMap

/** Sliding-window rate limiter keyed by client (IP or endpoint). */
class RateLimiter(
    private val maxRequests: Int = 120,
    private val windowMs: Long = 60_000,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val buckets = ConcurrentHashMap<String, MutableList<Long>>()

    fun allow(key: String): Boolean {
        val now = clock()
        val list = buckets.getOrPut(key) { mutableListOf() }
        synchronized(list) {
            list.removeAll { now - it > windowMs }
            if (list.size >= maxRequests) return false
            list.add(now)
            return true
        }
    }
}
