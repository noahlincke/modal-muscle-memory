import XCTest

final class AudioTests: XCTestCase {
    @MainActor
    func testSampledKeysAfterHome() throws {
        #if targetEnvironment(simulator)
        let app = XCUIApplication()
        let device = XCUIDevice.shared
        let original = device.orientation
        defer { device.orientation = original }
        device.orientation = .portrait
        app.launch()
        XCTAssertTrue(app.switches["Improv"].firstMatch.waitForExistence(timeout: 15))
        if app.buttons["Skip"].firstMatch.exists { app.buttons["Skip"].firstMatch.tap() }

        func waitForAnimation() {
            RunLoop.current.run(until: Date().addingTimeInterval(0.65))
        }
        func resumeFromHome() {
            device.press(.home)
            RunLoop.current.run(until: Date().addingTimeInterval(1.7))
            app.activate()
            XCTAssertTrue(app.wait(for: .runningForeground, timeout: 4))
            waitForAnimation()
        }
        func check(_ keys: Int, signals: Int) throws {
            waitForAnimation()
            let meter = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Meter '")).firstMatch
            let json = Data(meter.label.dropFirst(6).utf8)
            let result = try XCTUnwrap(try JSONSerialization.jsonObject(with: json) as? [String: Int])
            print("Pianogami meter", result)
            XCTAssertEqual(result["keys"], keys)
            XCTAssertEqual(result["samples"], keys)
            XCTAssertEqual(result["signals"], signals)
            XCTAssertEqual(result["oscillators"], 0)
            XCTAssertEqual(result["selection"], 0)
            XCTAssertEqual(result["errors"], 0)
            if keys == 9 {
                XCTAssertEqual(result["held"], 5)
                XCTAssertEqual(result["stuck"], 0)
            }
        }
        func touch(_ x: Double) {
            app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.93)).press(forDuration: 0.7)
        }
        touch(0.42)
        try check(1, signals: 1)
        resumeFromHome()
        touch(0.59)
        try check(2, signals: 2)
        app.switches["Improv"].firstMatch.tap()
        app.switches["Blank"].firstMatch.tap()
        touch(0.33)
        try check(3, signals: 3)
        resumeFromHome()
        touch(0.72)
        try check(4, signals: 4)
        // The meter dispatches five simultaneous DOM pointers after the fourth hold.
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        try check(9, signals: 5)
        #else
        throw XCTSkip("Requires the simulator-only metered bundle")
        #endif
    }
}
