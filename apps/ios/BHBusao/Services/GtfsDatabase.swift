import Foundation
import SQLite3

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

struct DepartureRow {
    let dep: Int
    let tripId: String
    let direction: Int
    let headsign: String?
    let routeId: String
    let shortName: String?
    let longName: String?
}

struct RouteRow {
    let routeId: String
    let shortName: String?
    let longName: String?
}

struct StopRow: Identifiable {
    let stopId: String
    let code: String?
    let name: String
    let lat: Double?
    let lon: Double?
    var id: String { stopId }
}

struct TripRoute {
    let routeId: String
    let shortName: String?
    let longName: String?
    let direction: Int
}

/// Read-only access to the operational GTFS SQLite base (same logical schema as
/// apps/android GtfsDatabase.kt, built by scripts/gtfs-to-sqlite.mjs).
///
/// Every query is index-backed and on demand:
///  - connections: (from_stop, service_id, dep)
///  - trip sequence: (trip_id)
///  - departures: (stop_id, service_id, dep)
/// The full connections/departures tables are never loaded into memory.
final class GtfsDatabase {
    private var db: OpaquePointer?
    private let lock = NSLock()

    private init(db: OpaquePointer) { self.db = db }

    static func open(_ url: URL, readonly: Bool = true) -> GtfsDatabase? {
        var handle: OpaquePointer?
        let flags = readonly ? SQLITE_OPEN_READONLY : (SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE)
        guard sqlite3_open_v2(url.path, &handle, flags, nil) == SQLITE_OK, let h = handle else {
            if let h = handle { sqlite3_close(h) }
            return nil
        }
        return GtfsDatabase(db: h)
    }

    func close() {
        lock.lock()
        defer { lock.unlock() }
        if let db { sqlite3_close(db) }
        db = nil
    }

    deinit { if let db { sqlite3_close(db) } }

    /// Active service ids on a YYYYMMDD date (calendar + calendar_dates).
    func activeServices(date: String) -> Set<String> {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = TimeZone(secondsFromGMT: -3 * 3600)
        f.dateFormat = "yyyyMMdd"
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: -3 * 3600)!
        let weekday = f.date(from: date).map { cal.component(.weekday, from: $0) } ?? 1 // 1 = Sunday
        var active = Set<String>()
        rows("SELECT service_id, mon, tue, wed, thu, fri, sat, sun, start, end FROM calendar", []) { s in
            let start = text(s, 8) ?? ""
            let end = text(s, 9) ?? ""
            guard date >= start && date <= end else { return }
            let on: Bool
            switch weekday {
            case 1: on = int(s, 7) == 1 // sunday
            case 2: on = int(s, 1) == 1 // monday
            case 3: on = int(s, 2) == 1
            case 4: on = int(s, 3) == 1
            case 5: on = int(s, 4) == 1
            case 6: on = int(s, 5) == 1
            default: on = int(s, 6) == 1 // saturday
            }
            if on, let id = text(s, 0) { active.insert(id) }
        }
        rows("SELECT service_id, exception FROM calendar_dates WHERE date = ?", [date]) { s in
            guard let id = text(s, 0) else { return }
            if int(s, 1) == 1 { active.insert(id) } else { active.remove(id) }
        }
        return active
    }

    func connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int, services: Set<String>) -> [PlanConnection] {
        guard !services.isEmpty else { return [] }
        let args = [stop] + services.sorted() + [String(afterSec), String(maxDepSec)]
        var out: [PlanConnection] = []
        rows(
            "SELECT trip_id, from_stop, to_stop, dep, arr FROM connections " +
                "WHERE from_stop = ? AND service_id IN (\(placeholders(services.count))) " +
                "AND dep >= ? AND dep <= ? ORDER BY dep",
            args
        ) { s in
            if let trip = text(s, 0), let from = text(s, 1), let to = text(s, 2) {
                out.append(PlanConnection(tripId: trip, fromStop: from, toStop: to, dep: int(s, 3), arr: int(s, 4)))
            }
        }
        return out
    }

    func tripConnections(tripId: String, minDep: Int) -> [PlanConnection] {
        var out: [PlanConnection] = []
        rows(
            "SELECT trip_id, from_stop, to_stop, dep, arr FROM connections WHERE trip_id = ? AND dep >= ? ORDER BY dep",
            [tripId, String(minDep)]
        ) { s in
            if let trip = text(s, 0), let from = text(s, 1), let to = text(s, 2) {
                out.append(PlanConnection(tripId: trip, fromStop: from, toStop: to, dep: int(s, 3), arr: int(s, 4)))
            }
        }
        return out
    }

    func departures(stopId: String, afterSec: Int, services: Set<String>, limit: Int) -> [DepartureRow] {
        guard !services.isEmpty else { return [] }
        let capped = min(max(limit, 1), 100)
        let args = [stopId] + services.sorted() + [String(afterSec), String(capped)]
        var out: [DepartureRow] = []
        rows(
            "SELECT d.dep, d.trip_id, d.direction, d.headsign, r.route_id, r.short_name, r.long_name " +
                "FROM departures d JOIN routes r ON r.route_id = d.route_id " +
                "WHERE d.stop_id = ? AND d.service_id IN (\(placeholders(services.count))) AND d.dep >= ? " +
                "ORDER BY d.dep LIMIT ?",
            args
        ) { s in
            out.append(
                DepartureRow(
                    dep: int(s, 0), tripId: text(s, 1) ?? "", direction: int(s, 2), headsign: text(s, 3),
                    routeId: text(s, 4) ?? "", shortName: text(s, 5), longName: text(s, 6)
                )
            )
        }
        return out
    }

    func searchLines(_ q: String, limit: Int = 50) -> [RouteRow] {
        let like = "%\(q)%"
        var out: [RouteRow] = []
        rows(
            "SELECT route_id, short_name, long_name FROM routes WHERE short_name LIKE ? OR long_name LIKE ? " +
                "ORDER BY short_name LIMIT ?",
            [like, like, String(min(max(limit, 1), 100))]
        ) { s in
            if let id = text(s, 0) { out.append(RouteRow(routeId: id, shortName: text(s, 1), longName: text(s, 2))) }
        }
        return out
    }

    func searchStops(_ q: String, limit: Int = 50) -> [StopRow] {
        let like = "%\(q)%"
        var out: [StopRow] = []
        rows(
            "SELECT stop_id, code, name, lat, lon FROM stops WHERE name LIKE ? OR code LIKE ? ORDER BY name LIMIT ?",
            [like, like, String(min(max(limit, 1), 100))]
        ) { s in
            if let id = text(s, 0), let name = text(s, 2) {
                out.append(StopRow(stopId: id, code: text(s, 1), name: name, lat: double(s, 3), lon: double(s, 4)))
            }
        }
        return out
    }

    func tripRoute(tripId: String) -> TripRoute? {
        var out: TripRoute?
        rows(
            "SELECT t.route_id, r.short_name, r.long_name, t.direction FROM trips t " +
                "JOIN routes r ON r.route_id = t.route_id WHERE t.trip_id = ?",
            [tripId]
        ) { s in
            if let id = text(s, 0) {
                out = TripRoute(routeId: id, shortName: text(s, 1), longName: text(s, 2), direction: int(s, 3))
            }
        }
        return out
    }

    func stop(id: String) -> StopRow? {
        var out: StopRow?
        rows("SELECT stop_id, code, name, lat, lon FROM stops WHERE stop_id = ?", [id]) { s in
            if let sid = text(s, 0), let name = text(s, 2) {
                out = StopRow(stopId: sid, code: text(s, 1), name: name, lat: double(s, 3), lon: double(s, 4))
            }
        }
        return out
    }

    /// Cheap structural check (no full-table scans) before using the base.
    func schemaIsValid() -> Bool {
        var tables = Set<String>()
        rows("SELECT name FROM sqlite_master WHERE type = 'table'", []) { s in
            if let n = text(s, 0) { tables.insert(n) }
        }
        return ["stops", "routes", "trips", "calendar", "connections", "departures"].allSatisfy { tables.contains($0) }
    }

    func stopName(stopId: String) -> String? {
        var out: String?
        rows("SELECT name FROM stops WHERE stop_id = ?", [stopId]) { s in out = text(s, 0) }
        return out
    }

    func integrityOk() -> Bool {
        var ok = false
        rows("PRAGMA integrity_check", []) { s in ok = text(s, 0) == "ok" }
        return ok
    }

    func counts() -> [String: Int] {
        var out: [String: Int] = [:]
        for table in ["stops", "routes", "trips", "connections", "departures"] {
            rows("SELECT count(*) FROM \(table)", []) { s in out[table] = int(s, 0) }
        }
        return out
    }

    // MARK: - Low-level helpers

    private func rows(_ sql: String, _ args: [String], _ map: (OpaquePointer) -> Void) {
        lock.lock()
        defer { lock.unlock() }
        guard let db else { return }
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let s = stmt else { return }
        defer { sqlite3_finalize(s) }
        for (i, arg) in args.enumerated() {
            sqlite3_bind_text(s, Int32(i + 1), arg, -1, SQLITE_TRANSIENT)
        }
        while sqlite3_step(s) == SQLITE_ROW { map(s) }
    }

    private func text(_ s: OpaquePointer, _ col: Int32) -> String? {
        guard let c = sqlite3_column_text(s, col) else { return nil }
        return String(cString: c)
    }

    private func int(_ s: OpaquePointer, _ col: Int32) -> Int { Int(sqlite3_column_int(s, col)) }

    private func double(_ s: OpaquePointer, _ col: Int32) -> Double? {
        sqlite3_column_type(s, col) == SQLITE_NULL ? nil : sqlite3_column_double(s, col)
    }

    private func placeholders(_ n: Int) -> String {
        Array(repeating: "?", count: n).joined(separator: ",")
    }
}

/// PlannerProvider backed by indexed SQLite queries for one date's active services.
struct PlannerSQLiteProvider: PlannerProvider {
    let gtfs: GtfsDatabase
    let services: Set<String>

    func connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int) -> [PlanConnection] {
        gtfs.connectionsFrom(stop: stop, afterSec: afterSec, maxDepSec: maxDepSec, services: services)
    }

    func tripConnections(tripId: String, minDep: Int) -> [PlanConnection] {
        gtfs.tripConnections(tripId: tripId, minDep: minDep)
    }
}
