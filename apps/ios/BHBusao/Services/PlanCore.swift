import Foundation

// Shared planner semantics mirroring packages/core (TypeScript) and
// apps/android Planner.kt. Pure domain logic over GTFS connections; data access
// is supplied via PlannerProvider (SQLite on device, in-memory lists in tests).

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

/// On-demand data source. Implementations must query only what each expansion needs.
protocol PlannerProvider {
    func connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int) -> [PlanConnection]
    func tripConnections(tripId: String, minDep: Int) -> [PlanConnection]
}

/// Test/small-input provider; production uses the SQLite-backed provider.
struct InMemoryPlannerProvider: PlannerProvider {
    private let byFrom: [String: [PlanConnection]]
    private let byTrip: [String: [PlanConnection]]

    init(_ connections: [PlanConnection]) {
        let sorted = connections.sorted { $0.dep != $1.dep ? $0.dep < $1.dep : $0.arr < $1.arr }
        byFrom = Dictionary(grouping: sorted, by: { $0.fromStop })
        byTrip = Dictionary(grouping: connections, by: { $0.tripId })
            .mapValues { $0.sorted { $0.dep < $1.dep } }
    }

    func connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int) -> [PlanConnection] {
        (byFrom[stop] ?? []).filter { $0.dep >= afterSec && $0.dep <= maxDepSec }
    }

    func tripConnections(tripId: String, minDep: Int) -> [PlanConnection] {
        (byTrip[tripId] ?? []).filter { $0.dep >= minDep }
    }
}

private struct PlanState: Equatable {
    let stop: String
    let t: Int
    let rides: Int
    let key: String
}

private struct StateHeap {
    private var items: [PlanState] = []
    var isEmpty: Bool { items.isEmpty }

    mutating func push(_ value: PlanState) {
        items.append(value)
        var i = items.count - 1
        while i > 0 {
            let p = (i - 1) / 2
            if !Self.less(items[i], items[p]) { break }
            items.swapAt(i, p)
            i = p
        }
    }

    mutating func pop() -> PlanState? {
        guard !items.isEmpty else { return nil }
        let top = items[0]
        let last = items.removeLast()
        if !items.isEmpty {
            items[0] = last
            var i = 0
            while true {
                let l = 2 * i + 1, r = l + 1
                var m = i
                if l < items.count && Self.less(items[l], items[m]) { m = l }
                if r < items.count && Self.less(items[r], items[m]) { m = r }
                if m == i { break }
                items.swapAt(i, m)
                i = m
            }
        }
        return top
    }

    private static func less(_ a: PlanState, _ b: PlanState) -> Bool {
        if a.t != b.t { return a.t < b.t }
        if a.stop != b.stop { return a.stop < b.stop }
        if a.rides != b.rides { return a.rides < b.rides }
        return a.key < b.key
    }
}

enum PlanCore {
    /// Active services on a YYYYMMDD date (Belo Horizonte local date), honoring calendar + exceptions.
    static func activeServices(on date: String, calendar: [CalendarRow], exceptions: [CalendarException]) -> Set<String> {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = TimeZone(secondsFromGMT: -3 * 3600)
        f.dateFormat = "yyyyMMdd"
        guard let d = f.date(from: date) else { return [] }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: -3 * 3600)!
        let weekday = cal.component(.weekday, from: d) // 1 = Sunday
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

    /// Backwards-compatible overload for tests/small inputs.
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
        planJourney(
            provider: InMemoryPlannerProvider(connections),
            origin: origin, destination: destination, departureSec: departureSec,
            maxRides: maxRides, windowSec: windowSec, maxWaitSec: maxWaitSec,
            transferBufferSec: transferBufferSec
        )
    }

    /// Temporal Dijkstra (earliest arrival) with multiple labels per (stop, rides):
    /// with maxWait the boarding window is [t + buffer, t + maxWait], so neither an
    /// earlier nor a later arrival dominates the other in general. Parents are
    /// keyed by the full state key and trip expansion follows the real sequence.
    static func planJourney(
        provider: PlannerProvider,
        origin: String,
        destination: String,
        departureSec: Int,
        maxRides: Int = 4,
        windowSec: Int = 4 * 3600,
        maxWaitSec: Int = 3600,
        transferBufferSec: Int = 120
    ) -> PlannedJourney? {
        let windowEnd = departureSec + windowSec
        var labels: [String: [(t: Int, key: String)]] = [:]
        var parent: [String: (from: String, leg: PlannedLeg)] = [:]
        var expanded = Set<String>()
        var heap = StateHeap()
        var seq = 0

        func addLabel(_ stop: String, _ t: Int, _ rides: Int, _ fromKey: String?, _ leg: PlannedLeg?) {
            let group = "\(stop)|\(rides)"
            if let list = labels[group] {
                for l in list {
                    if l.t == t { return } // identical arrival: same future
                    // Safe dominance: the earlier window already reaches windowEnd.
                    if l.t <= t && l.t + maxWaitSec >= windowEnd { return }
                }
            }
            let key = "\(group)#\(seq)"
            seq += 1
            labels[group, default: []].append((t, key))
            if let fromKey, let leg { parent[key] = (fromKey, leg) }
            heap.push(PlanState(stop: stop, t: t, rides: rides, key: key))
        }

        addLabel(origin, departureSec, 0, nil, nil)
        var found: PlanState?

        while let st = heap.pop() {
            guard let live = labels["\(st.stop)|\(st.rides)"],
                  live.contains(where: { $0.key == st.key }) else { continue } // stale entry
            if st.t > windowEnd { continue }
            if st.stop == destination { found = st; break }
            if st.rides >= maxRides { continue }

            let firstBoard = st.rides == 0 && st.t == departureSec
            let boardAfter = firstBoard ? st.t : st.t + transferBufferSec
            let maxDep = min(windowEnd, st.t + maxWaitSec)
            for c in provider.connectionsFrom(stop: st.stop, afterSec: boardAfter, maxDepSec: maxDep) {
                if !expanded.insert("\(c.tripId)|\(st.key)").inserted { continue }
                var expected = c.fromStop
                for leg in provider.tripConnections(tripId: c.tripId, minDep: c.dep) {
                    if leg.fromStop != expected { break } // discontinuous sequence: never invent a jump
                    expected = leg.toStop
                    if leg.arr > windowEnd { break }
                    addLabel(
                        leg.toStop, leg.arr, st.rides + 1, st.key,
                        PlannedLeg(tripId: c.tripId, boardStop: st.stop, alightStop: leg.toStop, dep: c.dep, arr: leg.arr)
                    )
                }
            }
        }

        guard let f = found else { return nil }
        var legs: [PlannedLeg] = []
        var curKey: String? = f.key
        var seen = Set<String>()
        while let k = curKey, let p = parent[k], !seen.contains(k) {
            seen.insert(k)
            legs.insert(p.leg, at: 0)
            curKey = p.from
        }
        var merged: [PlannedLeg] = []
        for l in legs {
            if let last = merged.last, last.tripId == l.tripId {
                merged[merged.count - 1] = PlannedLeg(
                    tripId: last.tripId, boardStop: last.boardStop,
                    alightStop: l.alightStop, dep: last.dep, arr: l.arr
                )
            } else {
                merged.append(l)
            }
        }
        return PlannedJourney(legs: merged, arrivalSec: f.t, transfers: max(0, merged.count - 1))
    }
}
