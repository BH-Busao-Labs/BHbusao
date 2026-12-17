package com.bhbusao.app.planner

/**
 * Temporal Dijkstra (earliest arrival) over GTFS connections — same semantics as
 * packages/core/src/transport/astar.ts.
 *
 * Dominance: with maxWaitSec, an EARLIER arrival at a stop can be unable to catch a
 * departure that a LATER arrival can (the earlier one already waited past maxWait).
 * Therefore labels are kept per (stop, rides) as a list of non-dominated arrival
 * times, each with its own parent state key. A label t2 > t1 is dropped only when
 * no departure d exists with t1+maxWait < d <= t2+maxWait is possible from that
 * stop at that ride count — checked lazily: t2 is kept whenever t2 - t1 <= maxWait
 * is false AND there might be relevant departures between; to stay correct in the
 * general case we keep t2 unless t2 <= t1 + maxWait (then every connection t2 can
 * catch, t1 can catch too, with smaller arrival).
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
        val byTrip = sorted.groupBy { it.tripId }.mapValues { (_, v) -> v.sortedBy { it.dep } }

        // labels: stop|rides -> list of (arrival, stateKey)
        val labels = HashMap<String, ArrayList<Pair<Int, String>>>()
        val parent = HashMap<String, Pair<String, PlannedLeg>>()
        val expanded = HashSet<String>() // trip|rides|arrivalOfExpansion? -> trip|rides|fromArrival
        val heap = ArrayList<Triple<String, Int, Int>>() // stop, arrival, rides

        fun addLabel(stop: String, rides: Int, t: Int, fromKey: String?, leg: PlannedLeg?) {
            val groupKey = "$stop|$rides"
            val list = labels.getOrPut(groupKey) { ArrayList() }
            // NOTE (correctness first): with maxWaitSec, an earlier label can NOT always
            // catch the same departures as a later one, so no pruning is applied yet.
            // Labels are kept per (stop, rides); production pruning is a TODO.
            list.add(t to "${groupKey}#${list.size}")
            val sk = "${groupKey}#${list.size - 1}"
            if (fromKey != null && leg != null) parent[sk] = fromKey to leg
            heap.add(Triple(stop, t, rides))
        }

        addLabel(origin, 0, departureSec, null, null)
        var found: Pair<String, Int>? = null

        fun popMin(): Triple<String, Int, Int>? {
            if (heap.isEmpty()) return null
            var mi = 0
            for (i in 1 until heap.size) if (heap[i].second < heap[mi].second) mi = i
            return heap.removeAt(mi)
        }

        while (true) {
            val st = popMin() ?: break
            val groupKey = "${st.first}|${st.third}"
            val still = labels[groupKey]?.any { it.first == st.second }
            if (still != true) continue // dominated/dropped label
            if (st.second > windowEnd) break
            if (st.first == destination) { found = st.first to st.third; break }
            if (st.third >= maxRides) continue
            val firstBoard = st.third == 0 && st.second == departureSec
            val boardAfter = if (firstBoard) st.second else st.second + transferBufferSec
            val maxDep = minOf(windowEnd, st.second + maxWaitSec)
            for (c in byFrom[st.first] ?: emptyList()) {
                if (c.dep < boardAfter || c.dep > maxDep) continue
                if (!expanded.add("${c.tripId}|${st.third}|${st.second}")) continue
                for (leg in byTrip[c.tripId] ?: emptyList()) {
                    if (leg.dep < c.dep) continue
                    if (leg.arr > windowEnd) break
                    val nrides = st.third + 1
                    addLabel(leg.toStop, nrides, leg.arr, "${groupKey}#${labels[groupKey]!!.indexOfFirst { it.first == st.second }}",
                        PlannedLeg(c.tripId, st.first, leg.toStop, c.dep, leg.arr))
                }
            }
        }
        val (destStop, destRides) = found ?: return null
        val destGroup = "$destStop|$destRides"
        var bestKey = labels[destGroup]?.minByOrNull { it.first }?.second ?: return null
        var bestArr = labels[destGroup]!!.first { it.second == bestKey }.first

        val legs = ArrayList<PlannedLeg>()
        var curKey = bestKey
        val seen = HashSet<String>()
        while (curKey != "$origin|0#0" && seen.add(curKey)) {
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
        return PlannedJourney(merged, bestArr, maxOf(0, merged.size - 1))
    }
}

