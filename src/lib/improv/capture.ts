import type { TakeNote } from '../../components/TakeView'
import type { ParsedMidiMessage } from '../midi/midiParser'

// Preserve the sounding length, including pedal extensions. Re-striking a
// sustained pitch closes its previous attack, even on touch and QWERTY.
export class TakeCapture {
  notes: TakeNote[] = []
  detach() {
    this.notes = []
  }
  private down = new Set<number>()
  private pedal = new Set<number>()
  private voices = new Map<number, TakeNote>()
  get active() {
    return new Set([...this.voices.values()].map((v) => v.midi))
  }
  private release(key: number, at: number) {
    const voice = this.voices.get(key)
    if (voice) voice.end = Math.max(voice.start + 0.001, at)
    this.voices.delete(key)
  }
  ingest(message: ParsedMidiMessage, at: number) {
    if (message.type === 'unsupported') return
    const { channel } = message
    if (message.type === 'sustain') {
      if (message.isDown) this.pedal.add(channel)
      else {
        this.pedal.delete(channel)
        for (const key of this.voices.keys()) {
          if (key >> 7 === channel && !this.down.has(key)) this.release(key, at)
        }
      }
      return
    }
    const key = channel * 128 + message.noteNumber
    if (message.type === 'note_on') {
      this.release(key, at)
      const note = { midi: message.noteNumber, velocity: message.velocity / 127, start: Math.max(0, at) }
      this.down.add(key)
      this.voices.set(key, note)
      this.notes.push(note)
    } else {
      this.down.delete(key)
      if (!this.pedal.has(channel)) this.release(key, at)
    }
  }
  releaseAll(at: number) {
    for (const key of this.voices.keys()) this.release(key, at)
    this.pedal.clear()
    this.down.clear()
  }
}
