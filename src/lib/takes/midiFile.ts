/** Seconds from the start of a take. Keys that are still down have no end. */
export type TakeNote = {
  midi: number
  start: number
  end?: number
  velocity: number
}

const ppq = 480

// A MIDI tempo is a three-byte count of microseconds per quarter note.
export function quarterSeconds(bpm: number) {
  return bpm > 0 && Number.isFinite(bpm) ? 60 / bpm : 0.5
}

function delta(bytes: number[], ticks: number) {
  // A delta-time has at most four bytes. Empty text events bridge longer gaps.
  while (ticks > 0x0fffffff) {
    bytes.push(0xff, 0xff, 0xff, 0x7f, 0xff, 0x01, 0)
    ticks -= 0x0fffffff
  }
  for (const shift of [21, 14, 7]) {
    if (ticks >= 1 << shift) bytes.push(0x80 | ((ticks >> shift) & 0x7f))
  }
  bytes.push(ticks & 0x7f)
}

/** A single-track Standard MIDI File. Only the sheet view quantizes to a musical grid. */
export function midiFile(notes: TakeNote[], bpm: number): Uint8Array<ArrayBuffer> {
  const tempo = Math.min(0xffffff, Math.max(1, Math.round(quarterSeconds(bpm) * 1e6)))
  const tick = (seconds: number) => Math.round(seconds * 1e6 * ppq / tempo)
  const track = [
    0, 0xff, 0x51, 3, tempo >> 16, (tempo >> 8) & 255, tempo & 255,
    0, 0xff, 0x58, 4, 4, 2, 24, 8,
  ]
  const events: { at: number; midi: number; velocity: number }[] = []
  for (const { start, end, velocity, midi } of notes) {
    if (!Number.isInteger(midi) || midi < 0 || midi > 127) continue
    const on = Math.max(0, tick(start))
    const off = end === undefined ? on + ppq : Math.max(on + 1, tick(end))
    if (!Number.isSafeInteger(on) || !Number.isSafeInteger(off)) continue
    events.push({ at: on, midi, velocity: Math.max(1, Math.min(127, Math.round(velocity * 127))) })
    events.push({ at: off, midi, velocity: 0 })
  }
  // Release before a re-attack at the same tick, even for an unsorted take.
  events.sort((a, b) => a.at - b.at || a.velocity - b.velocity)
  let cursor = 0
  for (const { at, midi, velocity } of events) {
    delta(track, at - cursor)
    track.push(velocity ? 0x90 : 0x80, midi, velocity)
    cursor = at
  }
  track.push(0, 0xff, 0x2f, 0)
  const file = new Uint8Array(22 + track.length)
  file.set([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, ppq >> 8, ppq & 255,
    0x4d, 0x54, 0x72, 0x6b,
  ])
  new DataView(file.buffer).setUint32(18, track.length)
  file.set(track, 22)
  return file
}
