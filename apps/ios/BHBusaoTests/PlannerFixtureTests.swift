import XCTest
@testable import BHBusao

final class PlannerFixtureTests: XCTestCase {
    private struct Fixture: Decodable {
        let connections: [PlanConnection]
        let cases: [Case]
        struct Case: Decodable {
            let name: String
            let origin: String, destination: String
            let departureSec: Int, maxRides: Int, windowSec: Int, maxWaitSec: Int, transferBufferSec: Int
            let expectedArrivalSec: Int?
            let expectedTransfers: Int
            let expectedLegs: [PlannedLeg]
        }
    }

    private func loadFixture() throws -> Fixture {
        let bundle = Bundle(for: PlannerFixtureTests.self)
        let url = try XCTUnwrap(bundle.url(forResource: "planner-fixtures", withExtension: "json"), "fixture missing in test bundle")
        return try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
    }

    func testSharedFixtureEquivalenceWithTypeScriptCore() throws {
        let fx = try loadFixture()
        for c in fx.cases {
            let got = PlanCore.planJourney(
                connections: fx.connections, origin: c.origin, destination: c.destination,
                departureSec: c.departureSec, maxRides: c.maxRides, windowSec: c.windowSec,
                maxWaitSec: c.maxWaitSec, transferBufferSec: c.transferBufferSec
            )
            XCTAssertEqual(got?.arrivalSec, c.expectedArrivalSec, "arrival for \(c.name)")
            XCTAssertEqual(got?.legs ?? [], c.expectedLegs, "legs for \(c.name)")
            XCTAssertEqual(got?.transfers ?? 0, c.expectedTransfers, "transfers for \(c.name)")
        }
    }

    func testCalendarActiveServicesWithException() {
        let cal = [CalendarRow(serviceId: "W", mon: 1, tue: 1, wed: 1, thu: 1, fri: 1, sat: 0, sun: 0, start: "20261201", end: "20261231")]
        let exc = [
            CalendarException(serviceId: "W", date: "20261216", exception: 2),
            CalendarException(serviceId: "SAT", date: "20261216", exception: 1),
        ]
        XCTAssertEqual(PlanCore.activeServices(on: "20261216", calendar: cal, exceptions: exc), ["SAT"])
        XCTAssertEqual(PlanCore.activeServices(on: "20261217", calendar: cal, exceptions: exc), ["W"])
    }
}
