import SwiftUI
import AVFoundation
import UniformTypeIdentifiers
import WebKit

@main
struct Practice: App {
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            PracticeView(active: phase == .active)
                .ignoresSafeArea(.container)
                .statusBarHidden()
                // Give the piano the first bottom-edge gesture. Auto-hiding
                // system overlays instead wakes the indicator on every tap.
                .defersSystemGestures(on: .bottom)
        }
    }
}

struct PracticeView: UIViewRepresentable {
    let active: Bool

    func makeCoordinator() -> Host { Host() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.mediaTypesRequiringUserActionForPlayback = []
        let host = context.coordinator
        configuration.setURLSchemeHandler(host, forURLScheme: "practice")
        configuration.userContentController.addUserScript(WKUserScript(
            source: "window.mmmMidi = {inputs: []}; window.mmmBattery = null", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--check-render") {
            configuration.userContentController.addUserScript(WKUserScript(source: """
            window.startupErrors = [];
            addEventListener('error', event => startupErrors.push(event.message || event.target.src || event.target.href), true);
            addEventListener('unhandledrejection', event => startupErrors.push(String(event.reason)));
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
        let view = WKWebView(frame: .zero, configuration: configuration)
        // The page insets individual controls. The piano needs the full window.
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.navigationDelegate = host
        view.load(URLRequest(url: Host.entry))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.monitorBattery(active)
        if active {
            do {
                try AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
            } catch {
                print("Practice audio session:", error)
            }
            context.coordinator.midi.start()
        } else {
            context.coordinator.midi.stop()
        }
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: Host) {
        coordinator.monitorBattery(false)
    }
}

final class Host: NSObject, WKNavigationDelegate, WKURLSchemeHandler {
    static let entry = URL(string: "practice://app/index.html")!
    private let assets = PracticeAssets(root: Bundle.main.resourceURL!.appendingPathComponent("dist"))
    let midi = MidiInput()
    private weak var batteryView: WKWebView?
    private var monitoringBattery = false

    @MainActor
    func monitorBattery(_ active: Bool) {
        guard monitoringBattery != active else { return }
        monitoringBattery = active
        let device = UIDevice.current
        let center = NotificationCenter.default
        for name in [UIDevice.batteryLevelDidChangeNotification, UIDevice.batteryStateDidChangeNotification] {
            if active {
                center.addObserver(self, selector: #selector(publishBattery), name: name, object: device)
            } else {
                center.removeObserver(self, name: name, object: device)
            }
        }
        device.isBatteryMonitoringEnabled = active
        if active { publishBattery() }
    }

    @MainActor @objc private func publishBattery(_ notification: Notification? = nil) {
        guard monitoringBattery, let view = batteryView else { return }
        let device = UIDevice.current
        let percent = Int((device.batteryLevel * 100).rounded())
        let charging = device.batteryState == .charging
        let update = """
        window.mmmBattery = percent < 0 ? null : {percent, charging};
        window.dispatchEvent(new Event('mmm-battery'));
        """
        view.callAsyncJavaScript(update, arguments: ["percent": percent, "charging": charging],
                                 in: nil, in: .page, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        batteryView = webView
        publishBattery()
        midi.publish = { [weak webView] inputs in
            webView?.callAsyncJavaScript("window.mmmMidi.inputs = inputs; window.mmmMidi.refresh?.()",
                                         arguments: ["inputs": inputs], in: nil, in: .page, completionHandler: nil)
        }
        midi.receive = { [weak webView] source, messages in
            let send = """
            if (!window.mmmMidi.receive) return false;
            for (const bytes of messages) window.mmmMidi.receive(source, bytes);
            return true;
            """
            webView?.callAsyncJavaScript(send, arguments: ["source": source, "messages": messages], in: nil, in: .page) { result in
                #if DEBUG
                if ProcessInfo.processInfo.arguments.contains("--check-render") {
                    for bytes in messages {
                        let event: String
                        switch bytes[0] & 0xF0 {
                        case 0x90 where bytes[2] > 0: event = "note on"
                        case 0x80, 0x90: event = "note off"
                        case 0xB0 where bytes[1] == 64: event = bytes[2] >= 64 ? "pedal down" : "pedal up"
                        default: event = "panic"
                        }
                        print("Practice MIDI delivery:", source, event, result)
                    }
                }
                #endif
            }
        }
        midi.refresh()
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--check-render") {
            print("Practice audio outputs:", AVAudioSession.sharedInstance().currentRoute.outputs.map { $0.portName })
            let check = """
            const root = document.getElementById('root');
            for (let frame = 0; frame < 120 && (!root?.firstElementChild || !window.mmmMidi?.receive); frame++) {
                await new Promise(resolve => requestAnimationFrame(resolve));
            }
            await new Promise(resolve => setTimeout(resolve, 2200));
            const piano = root?.querySelector('.piano-stage')?.getBoundingClientRect();
            return JSON.stringify({mounted: !!root?.firstElementChild, buttons: root?.querySelectorAll('button').length,
                                   viewport: [innerWidth, innerHeight], piano: piano && [piano.left, piano.right, piano.bottom],
                                   styles: document.styleSheets.length, midi: !!window.mmmMidi,
                                   sources: window.mmmMidi?.inputs, listening: !!window.mmmMidi?.receive,
                                   input: root?.querySelector('.input-indicator')?.textContent,
                                   inputStatus: root?.querySelector('.input-indicator')?.getAttribute('aria-label'),
                                   metronome: !!root?.querySelector('.tempo-live'),
                                   battery: window.mmmBattery,
                                   batteryLabel: root?.querySelector('.battery-indicator')?.getAttribute('aria-label'),
                                   errors: window.startupErrors});
            """
            webView.callAsyncJavaScript(check, arguments: [:], in: nil, in: .page) { result in
                print("Practice render:", result)
            }
        }
        #endif
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        print("Practice navigation failed:", error)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url == Self.entry ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let file = assets.file(for: url),
              let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil,
                                      headerFields: ["Content-Type": mime, "Access-Control-Allow-Origin": "*"])!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
