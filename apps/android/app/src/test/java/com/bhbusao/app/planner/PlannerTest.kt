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
        Planner.planJourney(
            InMemoryPlannerProvider(connections),
            PlanOptions(origin, dest, dep, maxRides = 4, windowSec = 86400, maxWaitSec = 86400, transferBufferSec = buffer),
        )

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

/**
 * maxWait dominance regression: two labels at the SAME (stop, rides) pair.
 * The earlier one (36080 at B) has already waited past maxWait and cannot board G,
 * while the later one (36700 at B, produced by the long ride Y2) can.
 * Keeping only the minimum arrival per (stop, rides) returns null here.
 */
class PlannerMaxWaitTest {
    private val connections = listOf(
        Connection("X", "A", "C", 36000, 36010),
        Connection("Y1", "C", "B", 36020, 36080),
        Connection("Y2", "C", "B", 36050, 36700),
        Connection("G", "B", "D", 36700, 37000),
    )

    @Test fun laterArrivalWithSameRidesStillCatchesDeparture() {
        val j = Planner.planJourney(
            InMemoryPlannerProvider(connections),
            PlanOptions("A", "D", 36000, maxRides = 4, windowSec = 86400, maxWaitSec = 60, transferBufferSec = 0),
        )!!
        assertEquals(37000, j.arrivalSec)
        assertEquals(listOf("X", "Y2", "G"), j.legs.map { it.tripId })
        assertEquals(2, j.transfers)
    }
}

/**
 * A later label is NOT dominated just because it is within maxWait of an earlier
 * one: the earlier label's boarding window ends at t1+maxWait, the later one's at
 * t2+maxWait. Here Q departs after P1's window but inside P2's.
 */
class PlannerMaxWaitWindowTest {
    private val connections = listOf(
        Connection("P1", "A", "C", 36000, 36300), // at C 36300: can board until 39900
        Connection("P2", "A", "C", 36500, 37000), // at C 37000: can board until 40600
        Connection("Q", "C", "D", 40000, 40500), // only reachable from P2
    )

    @Test fun laterLabelInsideEarlierWindowStillNeeded() {
        val j = Planner.planJourney(
            InMemoryPlannerProvider(connections),
            PlanOptions("A", "D", 36000, maxRides = 4, windowSec = 86400, maxWaitSec = 3600, transferBufferSec = 0),
        )!!
        assertEquals(40500, j.arrivalSec)
        assertEquals(listOf("P2", "Q"), j.legs.map { it.tripId })
    }
}
