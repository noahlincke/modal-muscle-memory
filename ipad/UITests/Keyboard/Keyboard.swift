import AVFoundation
import CoreMIDI
import SwiftUI

/// Test-only app that publishes a virtual CoreMIDI keyboard for Pianogami to find.
/// Launch it with a script such as "wait 5,on 60,off 60,pedal 127,unplug", then open Pianogami.
@main
struct KeyboardApp: App {
    private let keyboard = Keyboard()

    var body: some Scene {
        WindowGroup { Text(keyboard.status == noErr ? "Keyboard ready" : "Keyboard failed \(keyboard.status)") }
    }
}

private final class Keyboard {
    let status: OSStatus
    private var client = MIDIClientRef()
    private var source = MIDIEndpointRef()
    private let engine = AVAudioEngine()

    init() {
        // Silent audio keeps the keyboard running behind the app under test.
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
        try? AVAudioSession.sharedInstance().setActive(true)
        let player = AVAudioPlayerNode()
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: nil)
        let format = player.outputFormat(forBus: 0)
        if let silence = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096), (try? engine.start()) != nil {
            silence.frameLength = 4096
            player.scheduleBuffer(silence, at: nil, options: .loops)
            player.play()
        }

        let created = MIDIClientCreateWithBlock("QA Keys" as CFString, &client, nil)
        status = MIDISourceCreateWithProtocol(client, "QA Keys" as CFString, ._1_0, &source)
        print("QA Keys client \(created) source \(status)")
        if let script = ProcessInfo.processInfo.arguments.dropFirst().last {
            Thread.detachNewThread { self.play(script) }
        }
    }

    private func play(_ script: String) {
        for step in script.split(separator: ",") {
            let words = step.split(separator: " ")
            let value = words.count > 1 ? Double(words[1]) ?? 0 : 0
            switch words.first {
            case "wait": Thread.sleep(forTimeInterval: value)
            case "on": send(0x90, UInt32(value), 96)
            case "off": send(0x80, UInt32(value), 0)
            case "pedal": send(0xB0, 64, UInt32(value))
            case "unplug": MIDIEndpointDispose(source)
            default: break
            }
        }
    }

    private func send(_ status: UInt32, _ first: UInt32, _ second: UInt32) {
        var events = MIDIEventList()
        let packet = MIDIEventListInit(&events, ._1_0)
        _ = MIDIEventListAdd(&events, MemoryLayout<MIDIEventList>.size, packet, 0, 1,
                             [0x2000_0000 | status << 16 | first << 8 | second])
        MIDIReceivedEventList(source, &events)
    }
}
