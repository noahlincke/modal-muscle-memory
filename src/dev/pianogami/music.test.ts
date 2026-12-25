import { describe, expect, it } from 'vitest'
import {
  anchor,
  pc,
  slot,
  phrase,
  patterns,
  rootChord,
  qualities,
  question,
  degreeLabel,
  intervalName,
  heldBeats,
  changes,
} from './music'
import { pitchClassToSemitone } from '../../lib/theory/noteUtils'

describe('Pianogami sketches', () => {
  it('switches three opposite pairs and is its own inverse', () => {
    for (let pitch = 0; pitch < 12; pitch++) {
      const step = slot(pitch, true)
      expect(step).toBe(pc(pitch + (pitch % 2) * 6))
      expect(slot(step, true)).toBe(pitch)
    }
  })
  it('spells every voice, inversion and root on the keyboard in all 12 keys', () => {
    for (let key = 0; key < 12; key++) {
      const chords = [
        ...qualities.map((q) => rootChord(key, q.symbol)),
        ...patterns.flatMap((_, i) => phrase(key, i)),
      ]
      for (const c of chords) {
        expect(c.notes.map(pc).sort()).toEqual(c.quality.steps.map((step) => pc(step + c.root)).sort())
        expect(c.notes.every((midi) => midi >= 53 && midi <= 79)).toBe(true)
        expect(
          c.spellings.map((s) => pitchClassToSemitone(s.replaceAll('♭', 'b').replaceAll('♯', '#'))),
        ).toEqual(c.notes.map(pc))
      }
    }
  })
  it('keeps two real voices through both changes of ii–V–I', () => {
    for (let key = 0; key < 12; key++) {
      const [a, b, c] = phrase(key, 0)
      for (const [x, y] of [
        [a, b],
        [b, c],
      ])
        expect(x.notes.filter((n, i) => n === y.notes[i]).length).toBe(2)
      expect(c.notes[0]).toBe(anchor(key))
      expect(phrase(key, 1)[1].notes[0] + 1).toBe(a.notes[0])
      expect(phrase(key, 2)[1].notes.map(pc)).toContain(pc(key + 11))
    }
  })
  it('gives true common tones and relative minors', () => {
    for (let i = 0; i < 12; i++) {
      const a = rootChord(i, '').notes.map(pc),
        b = rootChord(pc(i + 7), '').notes.map(pc)
      expect(a.filter((n) => b.includes(n))).toEqual([question(i, 1).answer])
      expect(question(i, 3).answer).toBe(pc(i + 3 * 7))
    }
  })
  it('preserves the letter of each interval and the daily fifth in every key', () => {
    for (let key = 0; key < 12; key++) {
      for (let i = 0; i < 12; i++) {
        const spelling = intervalName(key, i).replaceAll('♭', 'b').replaceAll('♯', '#')
        expect(pitchClassToSemitone(spelling)).toBe(pc(key + i))
      }
      expect(question(key, 0).spelling + '7').toBe(phrase(key, 0)[1].symbol)
      expect(question(key, 0).answer).toBe(pc(key + 7))
      expect(rootChord(pc(key + 7), '7', key).symbol).toBe(phrase(key, 0)[1].symbol)
    }
    expect([0, 3, 6, 9].map((n) => degreeLabel('°7', n))).toEqual(['1', '♭3', '♭5', '♭♭7'])
  })
  it('holds physical keys without playing another attack or duplicating a voice', () => {
    const line = phrase(0, 0).map((c) => c.notes)
    expect(line.map((chord, i) => chord.map((n) => heldBeats(line, i, n)))).toEqual([
      [2, 2, 1, 1],
      [0, 0, 2, 2],
      [1, 1, 0, 0],
    ])
    expect(changes([60, 64, 67], [55, 59, 62, 64])).toEqual([
      { start: undefined, end: 55 },
      { start: 60, end: 59 },
      { start: 67, end: 62 },
      { start: 64, end: 64 },
    ])
  })
})
