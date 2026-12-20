import CoreMIDI
import Foundation

let assets = PracticeAssets(root: URL(fileURLWithPath: "/private/var/tmp"))
let page = assets.file(for: URL(string: "practice://app/index.html")!)
precondition(page?.path == "/var/tmp/index.html")
precondition(assets.file(for: URL(string: "practice://app/../outside")!) == nil)
precondition(assets.file(for: URL(string: "practice://app/%2e%2e/outside")!) == nil)
precondition(assets.file(for: URL(string: "practice://other/index.html")!) == nil)
print("Practice bundle path checks passed")

let words: [UInt32] = [
    0x20933C64, 0x20B3407F, 0x20833C10, 0x20934000,
    0x20B34000, 0x20B37800, 0x20B37B00, 0x20B3017F, 0x10F80000
]
var events = MIDIEventList()
withUnsafeMutablePointer(to: &events) { list in
    let first = MIDIEventListInit(list, ._1_0)
    let size = MemoryLayout<MIDIEventList>.size
    let next = MIDIEventListAdd(list, size, first, 1, 1, words)
    let rest = Array(words.dropFirst())
    _ = MIDIEventListAdd(list, size, next, 2, rest.count, rest)
    precondition(list.pointee.numPackets == 2)
    precondition(practiceMessages(list) == [
        [0x93, 60, 100], [0xb3, 64, 127], [0x83, 60, 16], [0x93, 64, 0],
        [0xb3, 64, 0], [0xb3, 120, 0], [0xb3, 123, 0]
    ])
}
print("CoreMIDI synthetic packet checks passed")
