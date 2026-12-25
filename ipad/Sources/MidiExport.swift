import UIKit
import WebKit

// The host accepts only a standard MIDI file from the built-in practice page.
// The user chooses the destination in the system share sheet.
extension Host {
    @MainActor
    func exportMidi(_ message: WKScriptMessage, reply: @escaping @MainActor (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let view = message.webView, view.url == Self.entry,
              let encoded = message.body as? String, encoded.utf8.count < 16 * 1024 * 1024,
              let data = Data(base64Encoded: encoded), data.count >= 22, data.starts(with: "MThd".utf8),
              let presenter = view.window?.rootViewController, presenter.presentedViewController == nil else {
            reply(nil, "Cannot export this MIDI file")
            return
        }
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent("Pianogami-\(Int(Date().timeIntervalSince1970)).mid")
            try data.write(to: file, options: .atomic)
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            sheet.completionWithItemsHandler = { _, _, _, _ in
                try? FileManager.default.removeItem(at: directory)
            }
            presenter.present(sheet, animated: true)
            reply(true, nil)
        } catch {
            try? FileManager.default.removeItem(at: directory)
            reply(nil, "Unable to prepare this take")
        }
    }
}
