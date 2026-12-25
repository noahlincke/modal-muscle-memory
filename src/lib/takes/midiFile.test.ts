import { describe, expect, it } from 'vitest'
import { midiFile } from './midiFile'

describe('MIDI export', () => {
  it('writes a type 0 file, tempo, 4/4 meter and correctly sized track, even for silence', () => {
    const bytes = midiFile([], 120)
    expect([...bytes]).toEqual([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224,
      77, 84, 114, 107, 0, 0, 0, 19,
      0, 255, 81, 3, 7, 161, 32,
      0, 255, 88, 4, 4, 2, 24, 8,
      0, 255, 47, 0,
    ])
  })

  it('preserves polyphony, velocity and off-grid timing, with releases before reattacks', () => {
    const notes = [
      { midi: 60, start: 0.5, end: 1, velocity: 1 },
      { midi: 60, start: 0, end: 0.5, velocity: 0.5 },
      { midi: 64, start: 0.01, end: 1, velocity: 0.25 },
    ]
    const data = midiFile(notes, 120)
    expect(notes[0].start).toBe(0.5)
    expect(new DataView(data.buffer).getUint32(18)).toBe(data.length - 22)
    expect([...data.slice(37)]).toEqual([
      0, 0x90, 60, 64,
      10, 0x90, 64, 32,
      0x83, 0x56, 0x80, 60, 0,
      0, 0x90, 60, 127,
      0x83, 0x60, 0x80, 60, 0,
      0, 0x80, 64, 0,
      0, 255, 47, 0,
    ])
  })

  it('encodes long gaps, tiny notes and a final held key at the selected tempo', () => {
    const data = midiFile([
      { midi: 28, start: 60, end: 60, velocity: 0.001 },
      { midi: 91, start: 60, velocity: 0.9 },
    ], 60)
    expect([...data.slice(26, 29)]).toEqual([15, 66, 64])
    expect([...data.slice(37)]).toEqual([
      0x81, 0xe1, 0, 0x90, 28, 1,
      0, 0x90, 91, 114,
      1, 0x80, 28, 0,
      0x83, 0x5f, 0x80, 91, 0,
      0, 255, 47, 0,
    ])
  })
})
