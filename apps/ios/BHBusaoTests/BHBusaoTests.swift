import XCTest
@testable import BHBusao

final class BHBusaoTests: XCTestCase {

    func testPbhTimestampParsing() throws {
        let v = PbhVehicle(nv: "123", nl: "1", hr: "20261216120000", lt: "-19,9", lg: "-43,9", vl: "30", sv: "1", dt: "0")
        let date = try XCTUnwrap(v.reportedAt)
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: -3 * 3600)!
        XCTAssertEqual(cal.component(.hour, from: date), 12)
        XCTAssertEqual(cal.component(.day, from: date), 16)
    }

    func testCoordinateParsingWithComma() {
        let v = PbhVehicle(nv: "1", nl: nil, hr: nil, lt: "-19,9167", lg: "-43,9345", vl: nil, sv: nil, dt: nil)
        XCTAssertEqual(v.latitude ?? 0, -19.9167, accuracy: 0.0001)
        XCTAssertEqual(v.longitude ?? 0, -43.9345, accuracy: 0.0001)
    }

    func testFreshnessClassification() {
        let now = Date()
        let recent = PbhVehicle(nv: "1", nl: nil, hr: nil, lt: "0", lg: "0", vl: nil, sv: nil, dt: nil)
        XCTAssertEqual(recent.freshness(now: now), .unavailable) // no timestamp
    }

    func testLineConversionParsing() {
        let l = LineConversion(nl: 42, line: "5106-01", name: "TESTE")
        XCTAssertEqual(l.id, 42)
    }

    func testMapCoordinateOnlyForValidBHPoints() {
        let inside = PbhVehicle(nv: "1", nl: nil, hr: nil, lt: "-19,9167", lg: "-43,9345", vl: nil, sv: nil, dt: nil)
        XCTAssertNotNil(inside.coordinate)
        let outside = PbhVehicle(nv: "2", nl: nil, hr: nil, lt: "-23,5500", lg: "-46,6333", vl: nil, sv: nil, dt: nil)
        XCTAssertNil(outside.coordinate) // São Paulo must not appear on the BH map
        let invalid = PbhVehicle(nv: "3", nl: nil, hr: nil, lt: "999", lg: "999", vl: nil, sv: nil, dt: nil)
        XCTAssertNil(invalid.coordinate)
        let missing = PbhVehicle(nv: "4", nl: nil, hr: nil, lt: "", lg: "", vl: nil, sv: nil, dt: nil)
        XCTAssertNil(missing.coordinate)
    }
}
