package com.bhbusao.app.planner

/**
 * Shared planner semantics (mirrors packages/core astar.ts).
 * Pure Kotlin domain logic over GTFS connections; data access stays in repositories.
 */
data class Connection(val tripId: String, val fromStop: String, val toStop: String, val dep: Int, val arr: Int)
data class PlannedLeg(val tripId: String, val boardStop: String, val alightStop: String, val dep: Int, val arr: Int)
data class PlannedJourney(val legs: List<PlannedLeg>, val arrivalSec: Int, val transfers: Int)

object Planner {
    fun planJourney(
        connections: List<Connection>,
        origin: String,
        destination: String,
        departureSec: Int,
        maxRides: Int = 4,
        windowSec: Int = 4 * 3600,
        maxWaitSec: Int = 3600,
        transferBufferSec: Int = 120,
    ): PlannedJourney? {
        val windowEnd = departureSec + windowSec
        val sorted = connections.sortedWith(compareBy({ it.dep }, { it.arr }))
        val byFrom = sorted.groupBy { it.fromStop }
        val byTrip = sorted.groupBy { it.tripId }

        val best = HashMap<String, Pair<Int, Int>>() // stop -> (arrival, rides)
        val parent = HashMap<String, Pair<String, PlannedLeg>>()
        val expandedTrips = HashSet<String>()
        val heap = ArrayList<Triple<String, Int, Int>>() // stop, t, rides
        best[origin] = departureSec to 0
        heap.add(Triple(origin, departureSec, 0))
        var found: Triple<String, Int, Int>? = null

        fun popMin(): Triple<String, Int, Int>? {
            if (heap.isEmpty()) return null
            var mi = 0
            for (i in 1 until heap.size) if (heap[i].second < heap[mi].second) mi = i
            return heap.removeAt(mi)
        }

        while (true) {
            val st = popMin() ?: break
            val b = best[st.first]
            if (b == null || b.first != st.second) continue
            if (st.second > windowEnd) break
            if (st.first == destination) { found = st; break }
            if (st.third >= maxRides) continue
            val firstBoard = st.third == 0 && st.second == departureSec
            val boardAfter = if (firstBoard) st.second else st.second + transferBufferSec
            val maxDep = minOf(windowEnd, st.second + maxWaitSec)
            for (c in byFrom[st.first] ?: emptyList()) {
                if (c.dep < boardAfter || c.dep > maxDep) continue
                if (!expandedTrips.add(c.tripId)) continue
                for (leg in byTrip[c.tripId] ?: emptyList()) {
                    if (leg.dep < c.dep) continue
                    if (leg.arr > windowEnd) break
                    val nrides = st.third + 1
                    val cur = best[leg.toStop]
                    if (cur != null && leg.arr >= cur.first) continue
                    best[leg.toStop] = leg.arr to nrides
                    parent[leg.toStop] = st.first to PlannedLeg(c.tripId, st.first, leg.toStop, c.dep, leg.arr)
                    heap.add(Triple(leg.toStop, leg.arr, nrides))
                }
            }
        }
        val f = found ?: return null
        val legs = ArrayList<PlannedLeg>()
        var cur = f.first
        val seen = HashSet<String>()
        while (cur != origin && seen.add(cur)) {
            val p = parent[cur] ?: break
            legs.add(0, p.second)
            cur = p.first
        }
        val merged = ArrayList<PlannedLeg>()
        for (l in legs) {
            val last = merged.lastOrNull()
            if (last != null && last.tripId == l.tripId) {
                merged[merged.size - 1] = last.copy(alightStop = l.alightStop, arr = l.arr)
            } else merged.add(l)
        }
        return PlannedJourney(merged, f.second, maxOf(0, merged.size - 1))
    }
}
