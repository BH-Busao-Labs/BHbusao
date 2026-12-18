import XCTest

/// End-to-end UI journey on the real app: first-run provisioning from the
/// bundled tiny GTFS (UI-test launch argument), trip planning through the
/// SwiftUI controls and the real SQLite planner, itinerary map, stop
/// departures, relaunch persistence and a repeat without re-downloading.
final class TripFlowUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-uiTestGtfs"]
        if let zip = Bundle(for: TripFlowUITests.self).url(forResource: "ios-ui-test-gtfs", withExtension: "zip"),
           let data = try? Data(contentsOf: zip) {
            app.launchEnvironment["BHBUSAO_UI_TEST_GTFS_B64"] = data.base64EncodedString()
        }
        app.launch()
    }

    func testProvisionPlanMapStopDeparturesAndRelaunch() throws {
        // 1-5: first launch detects the missing base, provisions the bundled
        // official-format GTFS and only then shows the tabs.
        let tripsTab = app.tabBars.buttons["Viagens"]
        if !tripsTab.waitForExistence(timeout: 120) {
            let texts = app.staticTexts.allElementsBoundByIndex.map { $0.label }.joined(separator: " | ")
            XCTFail("app never became ready. texts=[\(texts)] hierarchy=\(app.debugDescription)")
            return
        }
        tripsTab.tap()

        // 6-10: search and select origin and destination through the UI.
        let origin = app.textFields["originField"]
        XCTAssertTrue(origin.waitForExistence(timeout: 10))
        origin.tap()
        origin.typeText("Ori")
        let originResult = app.buttons["stopResult-S1"]
        XCTAssertTrue(originResult.waitForExistence(timeout: 10))
        originResult.tap()

        let dest = app.textFields["destField"]
        dest.tap()
        dest.typeText("Fin")
        let destResult = app.buttons["stopResult-S4"]
        XCTAssertTrue(destResult.waitForExistence(timeout: 10))
        destResult.tap()

        // 11-13: deterministic date/time via the UI-test clock; plan through the
        // real Kotlin/Swift planner over the provisioned SQLite base.
        app.buttons["planButton"].tap()
        let summary = app.staticTexts["journeySummary"]
        XCTAssertTrue(summary.waitForExistence(timeout: 20))
        XCTAssertTrue(summary.label.contains("1 transbordo(s)"), summary.label)
        XCTAssertTrue(summary.label.contains("chegada 10:12"), summary.label)

        // 14: MapKit itinerary section rendered.
        XCTAssertTrue(app.staticTexts["Mapa do itinerário"].waitForExistence(timeout: 10))
        let map = app.descendants(matching: .any)["tripMap"]
        XCTAssertTrue(map.waitForExistence(timeout: 10))

        // 15-16: navigate to a stop and read its scheduled next departures.
        app.tabBars.buttons["Paradas"].tap()
        let search = app.textFields["stopSearchField"]
        XCTAssertTrue(search.waitForExistence(timeout: 10))
        search.tap()
        search.typeText("Ori")
        let stop = app.buttons["stopResult-S1"]
        XCTAssertTrue(stop.waitForExistence(timeout: 10))
        stop.tap()
        let departure = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '10:00'")).firstMatch
        XCTAssertTrue(departure.waitForExistence(timeout: 20))

        // 17-18: terminate and relaunch: the provisioned base persists.
        app.terminate()
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Viagens"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.staticTexts["Preparando dados..."].exists)

        // 19: repeat the whole plan without any provisioning/download step.
        app.tabBars.buttons["Viagens"].tap()
        let origin2 = app.textFields["originField"]
        XCTAssertTrue(origin2.waitForExistence(timeout: 10))
        origin2.tap()
        origin2.typeText("Ori")
        XCTAssertTrue(app.buttons["stopResult-S1"].waitForExistence(timeout: 10))
        app.buttons["stopResult-S1"].tap()
        app.textFields["destField"].tap()
        app.textFields["destField"].typeText("Fin")
        XCTAssertTrue(app.buttons["stopResult-S4"].waitForExistence(timeout: 10))
        app.buttons["stopResult-S4"].tap()
        app.buttons["planButton"].tap()
        XCTAssertTrue(app.staticTexts["journeySummary"].waitForExistence(timeout: 20))
    }
}
