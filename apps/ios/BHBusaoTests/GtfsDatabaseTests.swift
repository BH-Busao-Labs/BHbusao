import XCTest
import SQLite3
@testable import BHBusao

final class GtfsDatabaseTests: XCTestCase {
    private var url: URL!

    override func setUpWithError() throws {
        url = FileManager.default.temporaryDirectory.appendingPathComponent("gtfs-\(UUID().uuidString).sqlite")
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(url.path, &db), SQLITE_OK)
        defer { sqlite3_close(db) }
        let schema = """
        CREATE TABLE stops (stop_id TEXT PRIMARY KEY, code TEXT, name TEXT, lat REAL, lon REAL);
        CREATE TABLE routes (route_id TEXT PRIMARY KEY, short_name TEXT, long_name TEXT, route_type TEXT);
        CREATE TABLE trips (trip_id TEXT PRIMARY KEY, route_id TEXT, service_id TEXT, headsign TEXT, direction INTEGER, shape_id TEXT);
        CREATE TABLE calendar (service_id TEXT PRIMARY KEY, mon INT, tue INT, wed INT, thu INT, fri INT, sat INT, sun INT, start TEXT, end TEXT);
        CREATE TABLE calendar_dates (service_id TEXT, date TEXT, exception INT);
        CREATE TABLE connections (trip_id TEXT, service_id TEXT, route_id TEXT, direction INTEGER, from_stop TEXT, to_stop TEXT, dep INTEGER, arr INTEGER);
        CREATE TABLE departures (stop_id TEXT, trip_id TEXT, service_id TEXT, route_id TEXT, direction INTEGER, headsign TEXT, dep INTEGER, seq INTEGER);
        CREATE INDEX idx_conn_from_service_dep ON connections(from_stop, service_id, dep);
        CREATE INDEX idx_conn_trip ON connections(trip_id);
        CREATE INDEX idx_dep_stop_service_dep ON departures(stop_id, service_id, dep);
        INSERT INTO stops VALUES ('S1','100','Central',-19.92,-43.93),('S2','200','Mercado',-19.91,-43.94),('S3','300','Savassi',-19.94,-43.93);
        INSERT INTO routes VALUES ('R1','101','Centro / Savassi','3');
        INSERT INTO trips VALUES ('T1','R1','WK','Savassi via Centro',0,NULL),('T2','R1','WE','Mercado',1,NULL),('T3','R1','WK','Longa',0,NULL);
        INSERT INTO calendar VALUES ('WK',1,1,1,1,1,0,0,'20260101','20261231'),('WE',0,0,0,0,0,1,1,'20260101','20261231');
        INSERT INTO calendar_dates VALUES ('WK','20260103',2),('EXTRA','20260103',1);
        INSERT INTO connections VALUES ('T1','WK','R1',0,'S1','S2',36000,36300),('T1','WK','R1',0,'S2','S3',36420,36900),('T2','WE','R1',1,'S1','S2',37000,37300),('T3','WK','R1',0,'S1','S9',40000,40100);
        INSERT INTO departures VALUES ('S1','T1','WK','R1',0,'Savassi',36000,1),('S1','T2','WE','R1',1,'Mercado',37000,1),('S1','T3','WK','R1',0,'Longa',40000,1);
        """
        XCTAssertEqual(sqlite3_exec(db, schema, nil, nil, nil), SQLITE_OK)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: url)
    }

    func testActiveServicesCalendarAndExceptions() throws {
        let g = try XCTUnwrap(GtfsDatabase.open(url))
        defer { g.close() }
        XCTAssertEqual(g.activeServices(date: "20260105"), Set(["WK"])) // Monday
        XCTAssertEqual(g.activeServices(date: "20260103"), Set(["WE", "EXTRA"])) // Saturday: WE + positive exception, WK removed
        XCTAssertEqual(g.activeServices(date: "20250101"), Set<String>()) // outside calendar range
    }

    func testIndexedQueries() throws {
        let g = try XCTUnwrap(GtfsDatabase.open(url))
        defer { g.close() }
        let fromS1 = g.connectionsFrom(stop: "S1", afterSec: 35000, maxDepSec: 36500, services: ["WK"])
        XCTAssertEqual(fromS1.map(\.tripId), ["T1"])
        XCTAssertEqual(fromS1.first?.toStop, "S2")
        XCTAssertTrue(g.connectionsFrom(stop: "S1", afterSec: 35000, maxDepSec: 36500, services: ["WE"]).isEmpty)
        XCTAssertTrue(g.connectionsFrom(stop: "S1", afterSec: 35000, maxDepSec: 36500, services: []).isEmpty)

        let trip = g.tripConnections(tripId: "T1", minDep: 36400)
        XCTAssertEqual(trip.map(\.fromStop), ["S2"])
        XCTAssertEqual(trip.map(\.toStop), ["S3"])
        XCTAssertEqual(g.tripConnections(tripId: "T1", minDep: 0).count, 2)

        let deps = g.departures(stopId: "S1", afterSec: 0, services: ["WK"], limit: 2)
        XCTAssertEqual(deps.map(\.dep), [36000, 40000])
        XCTAssertEqual(deps.first?.shortName, "101")
        XCTAssertEqual(g.departures(stopId: "S1", afterSec: 0, services: ["WK"], limit: 1).count, 1)
    }

    func testCatalogAndPlannerProvider() throws {
        let g = try XCTUnwrap(GtfsDatabase.open(url))
        defer { g.close() }
        XCTAssertEqual(g.searchStops("Central").map(\.stopId), ["S1"])
        XCTAssertEqual(g.searchLines("101").map(\.routeId), ["R1"])
        XCTAssertEqual(g.tripRoute(tripId: "T1")?.routeId, "R1")
        XCTAssertEqual(g.stopName(stopId: "S1"), "Central")
        XCTAssertTrue(g.integrityOk())

        let provider = PlannerSQLiteProvider(gtfs: g, services: ["WK"])
        let journey = PlanCore.planJourney(
            provider: provider, origin: "S1", destination: "S3", departureSec: 9 * 3600,
            maxRides: 4, windowSec: 86400, maxWaitSec: 86400, transferBufferSec: 0
        )
        XCTAssertEqual(journey?.arrivalSec, 36900)
        XCTAssertEqual(journey?.legs.map(\.tripId), ["T1"])
    }
}
