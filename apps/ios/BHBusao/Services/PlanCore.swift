import Foundation

// Shared planner semantics mirroring packages/core (TypeScript).
// Pure domain logic over GTFS connections; no network or UI dependencies.

struct PlanConnection: Codable, Equatable {
    let tripId: String
    let fromStop: String
    let toStop: String
    let dep: Int
    let arr: Int
}

struct PlannedLeg: Codable, Equatable {
    let tripId: String
    let boardStop: String
    let alightStop: String
    let dep: Int
    let arr: Int
}

struct PlannedJourney: Codable, Equatable {
    let legs: [PlannedLeg]
    let arrivalSec: Int
    let transfers: Int
}

struct CalendarRow: Codable {
    let serviceId: String
    let mon: Int, tue: Int, wed: Int, thu: Int, fri: Int, sat: Int, sun: Int
    let start: String
    let end: String
    enum CodingKeys: String, CodingKey { case serviceId, mon, tue, wed, thu, fri, sat, sun, start, end }
}

struct CalendarException: Codable {
    let serviceId: String
    let date: String
    let exception: Int
    enum CodingKeys: String, CodingKey { case serviceId, date, exception }
}

enum PlanCore {
    /// Active services on a YYYYMMDD date (Belo Horizonte local date), honoring calendar + exceptions.
    static func activeServices(on date: String, calendar: [CalendarRow], exceptions: [CalendarException]) -> Set<String> {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = TimeZone(secondsFromGMT: -3 * 3600)
        f.dateFormat = "yyyyMMdd"
        guard let d = f.date(from: date) else { return [] }
        let weekday = Calendar(identifier: .gregorian).component(.weekday, from: d) // 1 = Sunday
        var active = Set<String>()
        for c in calendar where date >= c.start && date <= c.end {
            let on: Bool
            switch weekday {
            case 1: on = c.sun == 1
            case 2: on = c.mon == 1
            case 3: on = c.tue == 1
            case 4: on = c.wed == 1
            case 5: on = c.thu == 1
            case 6: on = c.fri == 1
            default: on = c.sat == 1
            }
            if on { active.insert(c.serviceId) }
        }
        for e in exceptions where e.date == date {
            if e.exception == 1 { active.insert(e.serviceId) }
            else if e.exception == 2 { active.remove(e.serviceId) }
        }
        return active
    }

    /// Time-dependent A* earliest-arrival planner (same rules as TypeScript core).
    static func planJourney(
        connections: [PlanConnection],
        origin: String,
        destination: String,
        departureSec: Int,
        maxRides: Int = 4,
        windowSec: Int = 4 * 3600,
        maxWaitSec: Int = 3600,
        transferBufferSec: Int = 120
    ) -> PlannedJourney? {
        let windowEnd = departureSec + windowSec
        let sorted = connections.sorted { $0.dep != $1.dep ? $0.dep < $1.dep : $0.arr < $1.arr }
        var byFrom: [String: [PlanConnection]] = [:]
        var byTrip: [String: [PlanConnection]] = [:]
        for c in sorted { byFrom[c.fromStop, default: []].append(c); byTrip[c.tripId, default: []].append(c) }

        var best: [String: (t: Int, rides: Int)] = [origin: (departureSec, 0)]
        var parent: [String: (from: String, leg: PlannedLeg)] = [:]
        var expandedTrips = Set<String>()
        var heap: [(stop: String, t: Int, rides: Int)] = [(origin, departureSec, 0)]
        var found: (stop: String, t: Int, rides: Int)?

        func popMin() -> (stop: String, t: Int, rides: Int)? {
            guard !heap.isEmpty else { return nil }
            var mi = 0
            for i in 1..<heap.count where heap[i].t < heap[mi].t { mi = i }
            return heap.remove(at: mi)
        }
        while let st = popMin() {
            guard let b = best[st.stop], b.t == st.t else { continue }
            if st.t > windowEnd { break }
            if st.stop == destination { found = st; break }
            if st.rides >= maxRides { continue }
            let firstBoard = st.rides == 0 && st.t == departureSec
            let boardAfter = firstBoard ? st.t : st.t + transferBufferSec
            let maxDep = min(windowEnd, st.t + maxWaitSec)
            for c in byFrom[st.stop] ?? [] where c.dep >= boardAfter && c.dep <= maxDep {
                if expandedTrips.contains(c.tripId) { continue }
                expandedTrips.insert(c.tripId)
                for leg in byTrip[c.tripId] ?? [] where leg.dep >= c.dep {
                    if leg.arr > windowEnd { break }
                    let nrides = st.rides + 1
                    if let cur = best[leg.toStop], leg.arr >= cur.t { continue }
                    best[leg.toStop] = (leg.arr, nrides)
                    parent[leg.toStop] = (st.stop, PlannedLeg(tripId: c.tripId, boardStop: st.stop, alightStop: leg.toStop, dep: c.dep, arr: leg.arr))
                    heap.append((leg.toStop, leg.arr, nrides))
                }
            }
        }
        guard let f = found else { return nil }
        var legs: [PlannedLeg] = []
        var cur = f.stop
        var seen = Set<String>()
        while cur != origin, let p = parent[cur], !seen.contains(cur) {
            seen.insert(cur)
            legs.insert(p.leg, at: 0)
            cur = p.from
        }
        var merged: [PlannedLeg] = []
        for l in legs {
            if let last = merged.last, last.tripId == l.tripId {
                merged[merged.count - 1] = PlannedLeg(tripId: last.tripId, boardStop: last.boardStop, alightStop: l.alightStop, dep: last.dep, arr: l.arr)
            } else { merged.append(l) }
        }
        return PlannedJourney(legs: merged, arrivalSec: f.t, transfers: max(0, merged.count - 1))
    }
}
