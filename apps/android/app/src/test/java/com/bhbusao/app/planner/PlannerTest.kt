package com.bhbusao.app.planner

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/** Shared planner fixture (tests/fixtures/planner-fixtures.json), the same one used by TypeScript and Swift. */
class PlannerTest {
    private val root: JSONObject = JSONObject(fixtureFile().readText())
    private val connections: List<Connection> = root.getJSONArray("connections").let { arr ->
        (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Connection(o.getString("tripId"), o.getString("fromStop"), o.getString("toStop"), o.getInt("dep"), o.getInt("arr"))
        }
    }

    @Test fun sharedFixtureEquivalenceWithTypeScriptAndSwift() {
        val cases = root.getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            val journey = Planner.planJourney(
                InMemoryPlannerProvider(connections),
                PlanOptions(
                    origin = c.getString("origin"),
                    destination = c.getString("destination"),
                    departureSec = c.getInt("departureSec"),
                    maxRides = c.getInt("maxRides"),
                    windowSec = c.getInt("windowSec"),
                    maxWaitSec = c.getInt("maxWaitSec"),
                    transferBufferSec = c.getInt("transferBufferSec"),
                ),
            )
            val expectedArrival: Int? = if (c.isNull("expectedArrivalSec")) null else c.getInt("expectedArrivalSec")
            val expectedLegs = c.getJSONArray("expectedLegs").let { arr ->
                (0 until arr.length()).map { k ->
                    val o = arr.getJSONObject(k)
                    PlannedLeg(o.getString("tripId"), o.getString("boardStop"), o.getString("alightStop"), o.getInt("dep"), o.getInt("arr"))
                }
            }
            assertEquals("arrival for $name", expectedArrival, journey?.arrivalSec)
            assertEquals("legs for $name", expectedLegs, journey?.legs ?: emptyList<PlannedLeg>())
            assertEquals("transfers for $name", c.getInt("expectedTransfers"), journey?.transfers ?: 0)
        }
    }

    private fun fixtureFile(): File {
        var dir = File("").absoluteFile
        while (!File(dir, "tests/fixtures/planner-fixtures.json").exists()) {
            dir = dir.parentFile ?: error("planner fixture not found")
        }
        return File(dir, "tests/fixtures/planner-fixtures.json")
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
