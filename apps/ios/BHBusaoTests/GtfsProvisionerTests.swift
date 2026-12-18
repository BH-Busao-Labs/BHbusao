import XCTest
@testable import BHBusao

final class GtfsProvisionerTests: XCTestCase {
    func testCsvHandlesQuotesCommasAndEscapedQuotes() {
        XCTAssertEqual(GtfsProvisioner.parseCsvLine("a,\"b,c\",\"d\"\"e\","), ["a", "b,c", "d\"e", ""])
        XCTAssertEqual(GtfsProvisioner.parseCsvLine("36000,simple"), ["36000", "simple"])
    }

    func testGtfsTimeSupportsAfterMidnightOver24h() {
        XCTAssertEqual(GtfsProvisioner.parseGtfsTime("01:00:00"), 3600)
        XCTAssertEqual(GtfsProvisioner.parseGtfsTime("25:10:00"), 25 * 3600 + 10 * 60)
        XCTAssertNil(GtfsProvisioner.parseGtfsTime(""))
        XCTAssertNil(GtfsProvisioner.parseGtfsTime(nil))
        XCTAssertNil(GtfsProvisioner.parseGtfsTime("12:00"))
    }

    func testZipReaderExtractsBundledGtfsFixture() throws {
        let url = try XCTUnwrap(
            Bundle(for: GtfsProvisionerTests.self).url(forResource: "ios-ui-test-gtfs", withExtension: "zip"),
            "fixture missing in test bundle")
        let zip = try ZipReader(url: url)
        XCTAssertNotNil(zip.entries["stops.txt"])
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("zipreader-stops.txt")
        defer { try? FileManager.default.removeItem(at: out) }
        try zip.extract("stops.txt", to: out)
        let text = try String(contentsOf: out, encoding: .utf8)
        XCTAssertTrue(text.contains("S1,Origem"), text)
    }
}
