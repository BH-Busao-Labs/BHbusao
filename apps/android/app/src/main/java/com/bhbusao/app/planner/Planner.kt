package com.bhbusao.app.planner

import java.util.PriorityQueue

data class Connection(val tripId: String, val fromStop: String, val toStop: String, val dep: Int, val arr: Int)

data class PlannedLeg(
    val tripId: String,
    val boardStop: String,
    val alightStop: String,
    val dep: Int,
    val arr: Int,
)

data class PlannedJourney(
    val legs: List<PlannedLeg>,
    val arrivalSec: Int,
    val rides: Int,
    val transfers: Int,
)

/**
 * On-demand data source for the planner. Implementations must not load the
 * whole GTFS base into memory: [connectionsFrom] and [tripConnections] are
 * expected to be backed by indexed queries (SQLite on Android/iOS, in-memory
 * lists only for tests).
 */
interface PlannerProvider {
    /** Connections departing [stop] with dep in [afterSec, maxDepSec], ascending by dep. */
    fun connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int): List<Connection>

    /** Remaining connections of [tripId] with dep >= [minDep], ascending by dep. */
    fun tripConnections(tripId: String, minDep: Int): List<Connection>
}

/** Test/small-input provider. Production code uses the SQLite provider. */
class InMemoryPlannerProvider(connections: List<Connection>) : PlannerProvider {
    private val byFrom: Map<String, List<Connection>> =
        connections.sortedWith(compareBy({ it.dep }, { it.arr })).groupBy { it.fromStop }
    private val byTrip: Map<String, List<Connection>> =
        connections.groupBy { it.tripId }.mapValues { (_, v) -> v.sortedBy { it.dep } }

    override fun connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int): List<Connection> =
        (byFrom[stop] ?: emptyList()).filter { it.dep >= afterSec && it.dep <= maxDepSec }

    override fun tripConnections(tripId: String, minDep: Int): List<Connection> =
        (byTrip[tripId] ?: emptyList()).filter { it.dep >= minDep }
}

data class PlanOptions(
    val origin: String,
    val destination: String,
    val departureSec: Int,
    val maxRides: Int = 4,
    val windowSec: Int = 4 * 3600,
    val maxWaitSec: Int = 3600,
    val transferBufferSec: Int = 120,
)

/**
 * Temporal Dijkstra (earliest arrival) over GTFS connections.
 *
 * State = (stop, rides) with MULTIPLE labels per state: with [PlanOptions.maxWaitSec]
 * the boarding window of a label t is [t + buffer, t + maxWait]. An earlier arrival
 * cannot catch late departures and a later arrival cannot catch early ones, so
 * neither dominates the other in general; keeping only the minimum arrival per
 * (stop, rides) would hide valid journeys. The only safe dominance is when the
 * earlier label's window already reaches windowEnd (both are then capped there).
 * Parents are keyed by the full state key, never by stop alone.
 *
 * Trip expansion walks the real connection sequence of the trip and stops at the
 * first discontinuity: no stop is ever skipped without a proven sequence.
 */
object Planner {
    private data class State(val stop: String, val t: Int, val rides: Int, val key: String)

    fun planJourney(provider: PlannerProvider, opts: PlanOptions): PlannedJourney? {
        val windowEnd = opts.departureSec + opts.windowSec
        val labels = HashMap<String, MutableList<Pair<Int, String>>>()
        val parent = HashMap<String, Pair<String, PlannedLeg>>()
        val expanded = HashSet<String>()
        var labelSeq = 0

        val heap = PriorityQueue(compareBy<State>({ it.t }, { it.stop }, { it.rides }, { it.key }))

        fun addLabel(stop: String, t: Int, rides: Int, fromKey: String?, leg: PlannedLeg?) {
            val group = "$stop|$rides"
            val list = labels[group]
            if (list != null) {
                for ((t1, _) in list) {
                    if (t1 == t) return // identical arrival: same future
                    // Safe dominance: t1 catches everything t catches only when the
                    // earlier label's window already reaches windowEnd.
                    if (t1 <= t && t1 + opts.maxWaitSec >= windowEnd) return
                }
            }
            val key = "$group#${labelSeq++}"
            val kept = ArrayList<Pair<Int, String>>((list?.size ?: 0) + 1)
            if (list != null) kept.addAll(list)
            kept.add(t to key)
            labels[group] = kept
            if (fromKey != null && leg != null) parent[key] = fromKey to leg
            heap.add(State(stop, t, rides, key))
        }

        addLabel(opts.origin, opts.departureSec, 0, null, null)
        var found: State? = null

        while (heap.isNotEmpty()) {
            val st = heap.poll()
            val group = "${st.stop}|${st.rides}"
            if (labels[group]?.any { it.second == st.key } != true) continue // stale entry
            if (st.t > windowEnd) break
            if (st.stop == opts.destination) { found = st; break }
            if (st.rides >= opts.maxRides) continue

            val firstBoard = st.rides == 0 && st.t == opts.departureSec
            val boardAfter = if (firstBoard) st.t else st.t + opts.transferBufferSec
            val maxDep = minOf(windowEnd, st.t + opts.maxWaitSec)
            for (c in provider.connectionsFrom(st.stop, boardAfter, maxDep)) {
                if (!expanded.add("${c.tripId}|${st.key}")) continue
                var expected = c.fromStop
                for (leg in provider.tripConnections(c.tripId, c.dep)) {
                    if (leg.fromStop != expected) break // discontinuous sequence: never invent a jump
                    expected = leg.toStop
                    if (leg.arr > windowEnd) break
                    addLabel(
                        leg.toStop, leg.arr, st.rides + 1, st.key,
                        PlannedLeg(c.tripId, st.stop, leg.toStop, c.dep, leg.arr),
                    )
                }
            }
        }

        val dest = found ?: return null
        val legs = ArrayList<PlannedLeg>()
        var curKey = dest.key
        val seen = HashSet<String>()
        while (parent.containsKey(curKey) && seen.add(curKey)) {
            val (fromKey, leg) = parent[curKey]!!
            legs.add(0, leg)
            curKey = fromKey
        }
        val merged = ArrayList<PlannedLeg>()
        for (l in legs) {
            val last = merged.lastOrNull()
            if (last != null && last.tripId == l.tripId) {
                merged[merged.size - 1] = last.copy(alightStop = l.alightStop, arr = l.arr)
            } else {
                merged.add(l)
            }
        }
        return PlannedJourney(merged, dest.t, dest.rides, maxOf(0, merged.size - 1))
    }
}
