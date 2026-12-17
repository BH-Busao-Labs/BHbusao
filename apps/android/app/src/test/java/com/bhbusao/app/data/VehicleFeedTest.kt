package com.bhbusao.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class VehicleFeedTest {

    @Test fun parseHrFromRealFeedTimestamp() {
        val cal = Calendar.getInstance(TimeZone.getTimeZone("GMT-3"))
        cal.clear()
        cal.set(2026, 11, 17, 18, 51, 54) // 2026-12-17 18:51:54 BRT
        assertEquals(cal.timeInMillis, VehicleFeed.parseHr("20261217185154"))
    }

    @Test fun parseHrRejectsInvalid() {
        assertNull(VehicleFeed.parseHr(null))
        assertNull(VehicleFeed.parseHr(""))
        assertNull(VehicleFeed.parseHr("2026-12-17 18:51:54"))
        assertNull(VehicleFeed.parseHr("2026121718515"))
    }

    @Test fun freshnessThresholds() {
        assertEquals("current", VehicleFeed.freshnessFor(0))
        assertEquals("current", VehicleFeed.freshnessFor(2 * 60_000L))
        assertEquals("delayed", VehicleFeed.freshnessFor(2 * 60_000L + 1))
        assertEquals("delayed", VehicleFeed.freshnessFor(5 * 60_000L))
        assertEquals("stale", VehicleFeed.freshnessFor(5 * 60_000L + 1))
        assertEquals("unavailable", VehicleFeed.freshnessFor(10 * 60_000L + 1))
        assertEquals("invalid", VehicleFeed.freshnessFor(-1))
    }
}
