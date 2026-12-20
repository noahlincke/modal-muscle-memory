import CoreMIDI

func practiceMessages(_ events: UnsafePointer<MIDIEventList>) -> [[UInt8]] {
    var messages: [[UInt8]] = []
    let visitor: MIDIEventVisitor = { context, _, message in
        guard message.type == .channelVoice1, let context else { return }
        let voice = message.channelVoice1
        let status = UInt8(voice.status.rawValue) << 4 | voice.channel
        let bytes: [UInt8]
        switch voice.status {
        case .noteOn, .noteOff:
            bytes = [status, voice.note.number, voice.note.velocity]
        case .controlChange where [64, 120, 123].contains(voice.controlChange.index):
            bytes = [status, voice.controlChange.index, voice.controlChange.data]
        default:
            return
        }
        context.assumingMemoryBound(to: [[UInt8]].self).pointee.append(bytes)
    }
    withUnsafeMutablePointer(to: &messages) { pointer in
        MIDIEventListForEachEvent(events, visitor, pointer)
    }
    return messages
}
