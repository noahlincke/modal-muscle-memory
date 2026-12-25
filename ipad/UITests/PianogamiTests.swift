import XCTest

final class PianogamiTests: XCTestCase {
    @MainActor
    func testPracticeAndImprovRotate() throws {
        #if targetEnvironment(simulator)
        let app = XCUIApplication()
        app.launch()
        let device = XCUIDevice.shared
        let original = device.orientation
        defer { device.orientation = original }
        let explore = app.switches["Explore"].firstMatch
        XCTAssertTrue(explore.waitForExistence(timeout: 12))
        let skip = app.buttons["Skip"].firstMatch
        if skip.exists { skip.tap() }
        func capture(_ name: String) {
            RunLoop.current.run(until: Date().addingTimeInterval(0.8))
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            shot.name = name
            shot.lifetime = .keepAlways
            add(shot)
        }
        device.orientation = .portrait
        capture("Practice portrait")
        device.orientation = .landscapeLeft
        XCTAssertGreaterThan(app.frame.width, app.frame.height)
        capture("Practice landscape")
        explore.tap()
        XCTAssertTrue(app.switches["Chords"].firstMatch.waitForExistence(timeout: 4))
        capture("Explore landscape")
        app.switches["Improv"].firstMatch.tap()
        XCTAssertTrue(app.switches["Blank"].firstMatch.waitForExistence(timeout: 4))
        capture("Improv landscape")
        app.switches["Blank"].firstMatch.tap()
        app.switches["Piano roll"].firstMatch.tap()
        capture("Piano roll landscape")
        device.orientation = .portrait
        capture("Piano roll portrait")
        #else
        throw XCTSkip("Layout test exercises the simulator only")
        #endif
    }
}
