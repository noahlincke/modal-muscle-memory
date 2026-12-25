import { Chord, Note } from 'tonal'
import { displayMusicText } from '../theory/noteUtils'
import type { TakeNote } from './midiFile'

const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const alternate: Record<string, string> = { 'C#': 'Db', Eb: 'D#', 'F#': 'Gb', Ab: 'G#', Bb: 'A#' }
const symbols: Record<string, string> = { M: '', aug: '+', dim: '°', dim7: '°7' }

export function pitchName(midi: number) {
  return displayMusicText(names[midi % 12]) + (Math.floor(midi / 12) - 1)
}

function harmony(keys: number[]) {
  const classes = [...new Set(keys.map((midi) => names[midi % 12]))]
  if (classes.length < 3) return
  // Prefer a familiar inversion (C/E) over a literal root-position match (Em♯5).
  const match = Chord.detect(classes)
    .map((name) => Chord.get(name))
    .find((chord) => /^(M|m|aug|dim|dim7|m7b5|sus[24]|m?6|m?7|maj7|9|maj9|m9|13|add9|7sus4)$/.test(chord.aliases[0]))
  if (!match?.tonic) return
  const quality = match.aliases[0]
  const root = match.tonic
  const options = [root, alternate[root]].filter(Boolean).map((name) => Chord.getChord(quality, name))
  const complexity = (notes: string[]) => notes.reduce((cost, name) => cost + Note.get(name).alt ** 2, 0)
  const chord = options.sort((a, b) => complexity(a.notes) - complexity(b.notes))[0]
  const tones = new Map(chord.notes.map((name) => [Note.chroma(name), name]))
  const bass = tones.get(keys[0] % 12)
  const slash = bass && bass !== chord.tonic ? '/' + bass : ''
  return { tones, label: displayMusicText(chord.tonic + (symbols[quality] ?? quality) + slash) }
}

type Pitch = { start: number; end: number; step: number; name: string; alt: number; held: boolean }
export type Head = { step: number; name: string; sign?: number; tied: boolean; held: boolean }
export type Stamp = { at: number; duration: number; heads: Head[] }
const lengths = [16, 12, 8, 6, 4, 3, 2, 1]

// Split each staff independently at changes of sounding pitches. A continuing
// bass note can stay whole while the right hand plays a run of eighths.
function staff(pitches: Pitch[], first: number, limit: number) {
  const stamps: Stamp[] = []
  const accidentals = new Map<number, number>()
  const changes = new Set([first, limit])
  for (const pitch of pitches) {
    if (pitch.start > first && pitch.start < limit) changes.add(pitch.start)
    if (pitch.end > first && pitch.end < limit) changes.add(pitch.end)
  }
  for (let bar = first + 16; bar < limit; bar += 16) changes.add(bar)
  const times = [...changes].sort((a, b) => a - b)
  for (let i = 0; i < times.length - 1; i++) {
    let at = times[i]
    if (at % 16 === 0) accidentals.clear()
    const sounding = pitches.filter((p) => p.start <= at && p.end > at)
    // Keep the live tail stable as time advances between standard durations.
    const pending = times[i + 1] === limit && sounding.some((p) => p.held)
    while (at < times[i + 1]) {
      const duration = lengths.find((length) => length <= times[i + 1] - at)!
      const heads = sounding.map((pitch) => {
        const { step, alt, held, name } = pitch
        const sign = (accidentals.get(step) ?? 0) !== alt ? alt : undefined
        accidentals.set(step, alt)
        return { step, sign, held, name, tied: !pending && pitch.end > at + duration }
      })
      stamps.push({ at, duration, heads })
      if (pending) break
      at += duration
    }
  }
  return stamps
}

/** Display-only transcription of a window of bars. All positions are sixteenths. */
export function score(notes: TakeNote[], quarter: number, now: number, firstBar: number, lastBar: number) {
  const unit = quarter / 4
  const first = firstBar * 16
  const limit = lastBar * 16
  const treble: Pitch[] = []
  const bass: Pitch[] = []
  const labels: { at: number; text: string }[] = []
  const sorted = notes.filter((n) => (n.end ?? Infinity) > (first - 1) * unit && n.start < limit * unit)
    .sort((a, b) => a.start - b.start)
  let through = notes.length ? Math.min(limit, Math.max(first, now)) : first

  for (let i = 0; i < sorted.length;) {
    const onset = sorted[i].start
    const start = Math.max(0, Math.round(onset / unit))
    // Keep a slightly rolled attack together even if it straddles a grid line.
    const group = new Map<number, TakeNote>()
    do {
      const note = sorted[i++]
      group.set(note.midi, note)
    } while (i < sorted.length && (Math.round(sorted[i].start / unit) === start ||
      sorted[i].start - onset < Math.min(0.055, unit * 0.65)))
    if (start >= limit) break

    const keys = [...group.keys()].sort((a, b) => a - b)
    const chord = harmony(keys)
    if (chord && start >= first) labels.push({ at: start, text: chord.label })
    for (const midi of keys) {
      const note = group.get(midi)!
      const end = Math.max(start + 1, note.end === undefined ? now : Math.round(note.end / unit))
      if (end <= first) continue
      through = Math.min(limit, Math.max(through, end))
      const pc = chord?.tones.get(midi % 12) ?? names[midi % 12]
      const { alt, step } = Note.get(pc)
      const octave = Math.floor((midi - alt) / 12) - 1
      const name = displayMusicText(pc) + octave
      const hand = midi < 60 ? bass : treble
      hand.push({ start, end, step: octave * 7 + step, name, alt, held: note.end === undefined })
    }
  }

  return {
    labels,
    treble: staff(treble, first, through),
    bass: staff(bass, first, through),
  }
}
