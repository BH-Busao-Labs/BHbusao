package com.bhbusao.app.planner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Same synthetic cases as tests/fixtures/planner-fixtures.json (shared across TS/Kotlin/Swift). */
class PlannerTest {
    private val connections = listOf(
        Connection("T1", "A", "B", 36000, 36300),
        Connection("T1", "B", "C", 36420, 36900),
        Connection("T2", "A", "X", 36100, 36800),
        Connection("T2", "X", "D", 36900, 37400),
        Connection("T3", "B", "D", 36600, 37200),
        Connection("T4", "C", "D", 87000, 87600),
    )

    private fun plan(origin: String, dest: String, dep: Int, buffer: Int = 0): PlannedJourney? =
        Planner.planJourney(connections, origin, dest, dep, 4, 86400, 86400, buffer)

    @Test fun directAndTransfer() {
        val j = plan("A", "D", 35900)!!
        assertEquals(37200, j.arrivalSec)
        assertEquals(listOf("T1", "T3"), j.legs.map { it.tripId })
        assertEquals(1, j.transfers)
    }

    @Test fun lateDepartureHasNoService() {
        assertNull(plan("A", "D", 36500))
    }

    @Test fun transferBufferSelectsSingleTrip() {
        val j = plan("A", "D", 35900, 400)!!
        assertEquals(37400, j.arrivalSec)
        assertEquals(listOf("T2"), j.legs.map { it.tripId })
    }

    @Test fun afterMidnightTimesOver24h() {
        val j = plan("C", "D", 86000)!!
        assertEquals(87600, j.arrivalSec)
        assertEquals(listOf("T4"), j.legs.map { it.tripId })
    }

    @Test fun unreachableDestinationReturnsNull() {
        assertNull(plan("A", "Z", 35900))
    }
}
