import XCTest

final class ReleaseTests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() async throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Release checks exercise the simulator only")
        #endif
        continueAfterFailure = false
    }

    @MainActor private func launch() {
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        XCTAssertTrue(app.switches["Improv"].firstMatch.waitForExistence(timeout: 15))
        if app.buttons["Skip"].firstMatch.exists { app.buttons["Skip"].firstMatch.tap() }
    }

    @MainActor private func pause(_ seconds: Double) {
        RunLoop.current.run(until: Date().addingTimeInterval(seconds))
    }

    @MainActor private func capture(_ name: String) {
        pause(0.5)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    @MainActor private func labelled(_ prefix: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
    }

    @MainActor private func containing(_ text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    @MainActor private func openSettings() {
        labelled("Practice settings").tap()
        XCTAssertTrue(labelled("Sound preferences").waitForExistence(timeout: 4))
    }

    @MainActor private func tab(_ name: String) {
        let predicate = NSPredicate(format: "label == %@", "\(name) preferences")
        app.descendants(matching: .any).matching(predicate).firstMatch.tap()
    }

    @MainActor func testSettingsAndCredits() {
        launch()
        openSettings()
        tab("Sound")
        XCTAssertTrue(app.buttons["Sound credits"].firstMatch.waitForExistence(timeout: 4))
        capture("Settings sound")
        for name in ["Input", "Practice", "Display"] {
            tab(name)
            capture("Settings \(name.lowercased())")
        }
        XCTAssertFalse(labelled("Account preferences").exists)
        tab("Sound")
        app.buttons["Sound credits"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Alexander Holm'"))
            .firstMatch.waitForExistence(timeout: 4))
        capture("Settings about")
        let licenses = labelled("Open source licenses")
        for _ in 0..<4 where !licenses.isHittable { app.swipeUp() }
        licenses.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Steinberg'"))
            .firstMatch.waitForExistence(timeout: 5))
        capture("Settings licenses")
    }

    /// Starts the companion app, which exposes "QA Keys" as a CoreMIDI source, and leaves it in the background.
    @MainActor private func startKeyboard(_ script: String) {
        let keyboard = XCUIApplication(bundleIdentifier: "local.modalmusclememory.testkeyboard")
        keyboard.launchArguments = [script]
        keyboard.launch()
        XCTAssertTrue(keyboard.staticTexts["Keyboard ready"].waitForExistence(timeout: 8))
    }

    @MainActor func testMidiChordPedalAndUnplug() {
        startKeyboard("wait 14,on 60,on 64,on 67,on 71,pedal 127,wait 5,off 60,off 64,off 67,off 71,wait 5,pedal 0,wait 5,on 60,wait 4,unplug")
        launch()
        let began = Date()
        XCTAssertTrue(containing("QA Keys").waitForExistence(timeout: 10))
        for (name, second) in [("MIDI held", 12.0), ("MIDI pedal", 17.0), ("MIDI released", 22.0)] {
            pause(max(0, second - Date().timeIntervalSince(began)))
            capture(name)
        }
        XCTAssertTrue(containing("QA Keys").waitForNonExistence(timeout: 14))
        capture("MIDI unplugged")
    }

    @MainActor func testMidiTakeExportsSurvivesRelaunchAndDeletes() {
        launch()
        app.terminate()
        startKeyboard("wait 16,on 60,wait 0.3,off 60,on 62,wait 0.3,off 62,on 64,wait 0.3,off 64,on 65,wait 0.3,off 65,wait 200")
        let began = Date()
        launch()
        XCTAssertTrue(containing("QA Keys").waitForExistence(timeout: 10))
        app.switches["Improv"].firstMatch.tap()
        app.switches["Blank"].firstMatch.tap()
        app.buttons["Record"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Stop"].firstMatch.waitForExistence(timeout: 8))
        XCTAssertLessThan(Date().timeIntervalSince(began), 15, "Recording started too late for the scripted notes")
        pause(max(0, 19.5 - Date().timeIntervalSince(began)))
        app.buttons["Stop"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Export MIDI"].firstMatch.waitForExistence(timeout: 5))
        capture("MIDI take")
        XCTAssertTrue(containing("Grand staff, 4 notes").exists)
        app.buttons["Export MIDI"].firstMatch.tap()
        XCTAssertTrue(containing("Pianogami-").waitForExistence(timeout: 10))
        capture("MIDI share sheet")

        app.terminate()
        launch()
        app.switches["Improv"].firstMatch.tap()
        app.switches["Blank"].firstMatch.tap()
        let takes = labelled("Local takes")
        XCTAssertTrue(takes.waitForExistence(timeout: 5))
        capture("Take after relaunch")
        takes.tap()
        let saved = app.buttons.matching(NSPredicate(format: "label CONTAINS '·' AND label CONTAINS ':'")).firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 4))
        saved.tap()
        let delete = app.buttons["Delete take"].firstMatch
        XCTAssertTrue(delete.waitForExistence(timeout: 4))
        delete.tap()
        XCTAssertTrue(app.alerts.buttons["Cancel"].waitForExistence(timeout: 4))
        capture("Delete confirmation")
        app.alerts.buttons["Cancel"].tap()
        pause(0.6)
        XCTAssertTrue(delete.exists)
        delete.tap()
        app.alerts.buttons["OK"].tap()
        XCTAssertTrue(takes.waitForNonExistence(timeout: 4))
    }

    // The simulator's WebKit supplies a mock microphone and never shows the iOS
    // prompt. Check the prompt, its text and a denial on a real device.
    @MainActor func testMicrophoneConnectsAndReconnects() {
        launch()
        openSettings()
        tab("Input")
        for attempt in 1...2 {
            app.switches["Mic"].firstMatch.tap()
            let enable = labelled("Enable microphone")
            if enable.waitForExistence(timeout: 2) {
                capture("Microphone off \(attempt)")
                enable.tap()
            }
            XCTAssertTrue(enable.waitForNonExistence(timeout: 5), "Microphone did not start")
            capture("Microphone on \(attempt)")
            app.switches["Touch"].firstMatch.tap()
            pause(0.5)
        }
    }
}
