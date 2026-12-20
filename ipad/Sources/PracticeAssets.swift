import Foundation

struct PracticeAssets {
    private let root: URL

    init(root: URL) {
        self.root = root.standardizedFileURL
    }

    func file(for url: URL) -> URL? {
        guard url.scheme == "practice", url.host == "app" else { return nil }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        return file.path.hasPrefix(root.path + "/") ? file : nil
    }
}
