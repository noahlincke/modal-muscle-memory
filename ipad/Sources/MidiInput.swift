import CoreMIDI
import Foundation

final class MidiInput {
    private func diagnose(_ text: @autoclosure () -> String) {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--check-render") {
            print("Practice MIDI:", text())
        }
        #endif
    }

    var publish: ([[String: String]]) -> Void = { _ in }
    var receive: (String, [[UInt8]]) -> Void = { _, _ in }
    private var client = MIDIClientRef()
    private var port = MIDIPortRef()
    private var connected: Set<MIDIEndpointRef> = []
    private var retry: DispatchWorkItem?
    private var retryDelay = 0.5

    // CoreMIDI can refuse a client during launch or a USB route change.
    // Retry while foregrounded, even if no client exists to send notifications.
    private func retryConnection() {
        guard retry == nil else { return }
        let request = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.retry = nil
            if self.port == 0 { self.start() } else { self.refresh() }
        }
        retry = request
        DispatchQueue.main.asyncAfter(deadline: .now() + retryDelay, execute: request)
        retryDelay = min(retryDelay * 2, 8)
    }

    func start() {
        guard client == 0 else { return }
        let result = MIDIClientCreateWithBlock("Pianogami" as CFString, &client) { [weak self] _ in
            DispatchQueue.main.async { self?.refresh() }
        }
        diagnose("client \(result)")
        guard result == noErr else {
            client = 0
            retryConnection()
            return
        }
        let status = MIDIInputPortCreateWithProtocol(client, "Keys" as CFString, ._1_0, &port) { [weak self] events, context in
            guard let context else { return }
            let source = MIDIEndpointRef(UInt(bitPattern: context))
            let messages = practiceMessages(events)
            guard !messages.isEmpty else { return }
            DispatchQueue.main.async {
                guard let self, self.connected.contains(source) else { return }
                self.receive(String(source), messages)
            }
        }
        diagnose("port \(status)")
        guard status == noErr else {
            MIDIClientDispose(client)
            client = 0
            port = 0
            retryConnection()
            return
        }
        refresh()
    }

    func refresh() {
        guard port != 0 else { return }
        diagnose("devices \(MIDIGetNumberOfDevices()), sources \(MIDIGetNumberOfSources()), destinations \(MIDIGetNumberOfDestinations())")
        let network = MIDINetworkSession.default()
        let sources = (0..<MIDIGetNumberOfSources()).map(MIDIGetSource).filter { source in
            // CoreMIDI advertises Network Session 1 even without a peer.
            if source == network.sourceEndpoint() && network.connections().isEmpty { return false }
            var offline: Int32 = 0
            MIDIObjectGetIntegerProperty(source, kMIDIPropertyOffline, &offline)
            diagnose("source \(source) offline \(offline)")
            return source != 0 && offline == 0
        }
        for source in connected.subtracting(sources) {
            MIDIPortDisconnectSource(port, source)
            connected.remove(source)
        }
        for source in sources where !connected.contains(source) {
            let status = MIDIPortConnectSource(port, source, UnsafeMutableRawPointer(bitPattern: UInt(source)))
            diagnose("connect \(source) status \(status)")
            if status == noErr {
                connected.insert(source)
            }
        }
        if connected.count < sources.count {
            retryConnection()
        } else {
            retry?.cancel()
            retry = nil
            retryDelay = 0.5
        }
        publish(sources.filter(connected.contains).map { source in
            var name: Unmanaged<CFString>?
            MIDIObjectGetStringProperty(source, kMIDIPropertyDisplayName, &name)
            return ["id": String(source), "name": name?.takeRetainedValue() as String? ?? "MIDI input",
                    "state": "connected", "manufacturer": "",
                    "transport": source == network.sourceEndpoint() ? "network" : "local"]
        })
    }

    func stop() {
        diagnose("stopped")
        retry?.cancel()
        retry = nil
        retryDelay = 0.5
        connected.removeAll()
        if client != 0 { MIDIClientDispose(client) }
        client = 0
        port = 0
        publish([])
    }

    deinit { stop() }
}
