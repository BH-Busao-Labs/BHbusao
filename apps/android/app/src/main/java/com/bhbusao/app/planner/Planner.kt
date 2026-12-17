package com.bhbusao.app.planner

/**
 * Temporal Dijkstra (earliest arrival) over GTFS connections — same semantics as
 * packages/core/src/transport/astar.ts (which applies an admissible straight-line
 * heuristic when stop coordinates are available; without coordinates it is exactly
 * Dijkstra). State = (stop, rides): a later arrival with fewer rides is preserved
 * because it is NOT dominated by an earlier arrival with more rides.
 */
data class Connection(val tripId: String, val fromStop: String, val toStop: String, val dep: Int, val arr: Int)
data class PlannedLeg(val tripId: String, val boardStop: String, val alightStop: String, val dep: Int, val arr: Int)
data class PlannedJourney(val legs: List<PlannedLeg>, val arrivalSec: Int, val transfers: Int)

object Planner {
    private fun key(stop: String, rides: Int) = "$stop|$rides"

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
        val byTrip = sorted.groupBy { it.tripId }.mapValues { (_, v) -> v.sortedBy { it.dep } }

        val best = HashMap<String, Int>() // key(stop, rides) -> arrival
        val parent = HashMap<String, Pair<String, PlannedLeg>>()
        val heap = ArrayList<Triple<String, Int, Int>>() // (stop, arrival, rides)
        val expanded = HashSet<String>() // trip|rides — one expansion per (trip, rides)

        fun push(stop: String, t: Int, rides: Int) {
            val k = key(stop, rides)
            val cur = best[k]
            if (cur != null && t >= cur) return
            best[k] = t
            heap.add(Triple(stop, t, rides))
        }

        push(origin, departureSec, 0)
        var found: Pair<String, Int>? = null

        fun popMin(): Triple<String, Int, Int>? {
            if (heap.isEmpty()) return null
            var mi = 0
            for (i in 1 until heap.size) if (heap[i].second < heap[mi].second) mi = i
            return heap.removeAt(mi)
        }

        while (true) {
            val st = popMin() ?: break
            if (best[key(st.first, st.third)] != st.second) continue // stale entry
            if (st.second > windowEnd) break
            if (st.first == destination) { found = st.first to st.third; break }
            if (st.third >= maxRides) continue
            val firstBoard = st.third == 0 && st.second == departureSec
            val boardAfter = if (firstBoard) st.second else st.second + transferBufferSec
            val maxDep = minOf(windowEnd, st.second + maxWaitSec)
            for (c in byFrom[st.first] ?: emptyList()) {
                if (c.dep < boardAfter || c.dep > maxDep) continue
                if (!expanded.add("${c.tripId}|${st.third}")) continue
                for (leg in byTrip[c.tripId] ?: emptyList()) {
                    if (leg.dep < c.dep) continue // continuity: follow the trip order
                    if (leg.arr > windowEnd) break
                    val nrides = st.third + 1
                    val k = key(leg.toStop, nrides)
                    val cur = best[k]
                    if (cur != null && leg.arr >= cur) continue
                    best[k] = leg.arr
                    parent[k] = Pair(key(st.first, st.third), PlannedLeg(c.tripId, st.first, leg.toStop, c.dep, leg.arr))
                    heap.add(Triple(leg.toStop, leg.arr, nrides))
                }
            }
        }
        val (destStop, destRides) = found ?: return null

        val legs = ArrayList<PlannedLeg>()
        var curKey = key(destStop, destRides)
        val seen = HashSet<String>()
        while (curKey != key(origin, 0) && seen.add(curKey)) {
            val p = parent[curKey] ?: break
            legs.add(0, p.second)
            curKey = p.first
        }
        val merged = ArrayList<PlannedLeg>()
        for (l in legs) {
            val last = merged.lastOrNull()
            if (last != null && last.tripId == l.tripId) {
                merged[merged.size - 1] = last.copy(alightStop = l.alightStop, arr = l.arr)
            } else merged.add(l)
        }
        return PlannedJourney(merged, best[key(destStop, destRides)] ?: 0, maxOf(0, merged.size - 1))
    }
}
