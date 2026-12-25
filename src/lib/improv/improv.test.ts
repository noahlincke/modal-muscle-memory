import { describe, expect, it } from 'vitest'
import { grooves } from '../grooves'
import { parseMidiMessage } from '../midi/midiParser'
import { TakeCapture } from './capture'
import { fromSymbol, stepAt } from './guide'
import { changes } from '../../dev/pianogami/music'

describe('free play capture', () => {
  it('records dynamics, simultaneous notes, pedal and re-attacks per channel', () => {
    const take = new TakeCapture()
    const send = (at: number, ...bytes: number[]) =>
      take.ingest(parseMidiMessage(new Uint8Array(bytes), at * 1000), at)
    send(0, 0x90, 60, 80)
    send(0, 0x90, 64, 110)
    send(0, 0x91, 60, 74)
    send(0.1, 0xb0, 64, 127)
    send(0.2, 0x90, 60, 0)
    send(0.3, 0x80, 64, 0)
    send(0.4, 0x81, 60, 0)
    expect(take.active).toEqual(new Set([60, 64]))
    send(0.5, 0x90, 60, 105)
    send(0.8, 0xb0, 64, 0)
    expect(take.active).toEqual(new Set([60]))
    take.releaseAll(1)
    expect(take.notes).toEqual([
      { midi: 60, start: 0, end: 0.5, velocity: 80 / 127 },
      { midi: 64, start: 0, end: 0.8, velocity: 110 / 127 },
      { midi: 60, start: 0, end: 0.4, velocity: 74 / 127 },
      { midi: 60, start: 0.5, end: 1, velocity: 105 / 127 },
    ])
    const saved = take.notes
    take.detach()
    send(0, 0x90, 72, 64)
    take.releaseAll(0)
    expect(saved).toHaveLength(4)
    expect(take.notes[0].end).toBeGreaterThan(0)
  })

  it.each(grooves)('tracks every chord of $title through the loop point', ({ bpm, chords }) => {
    const line = chords.map(fromSymbol)
    line.forEach(({ root, notes, spellings }, i) => {
      expect(root).toBeGreaterThanOrEqual(0)
      expect(notes.length).toBeGreaterThanOrEqual(3)
      expect(spellings).toHaveLength(notes.length)
      expect(notes.every(Number.isFinite)).toBe(true)
      expect(stepAt(line, (240 * (i + 0.01)) / bpm, bpm)).toBe(i)
    })
    expect(stepAt(line, (240 * (line.length + 0.01)) / bpm, bpm)).toBe(0)
  })
  it('keeps the rhythm of a phrase with unequal event lengths', () => {
    const line = [{ ...fromSymbol('Dm7'), beats: 1 }, { ...fromSymbol('G7'), beats: 3 }, fromSymbol('Cmaj7')]
    expect([0, 0.5, 1.6, 2, 3.9, 4].map((t) => stepAt(line, t, 120))).toEqual([0, 1, 1, 2, 2, 0])
  })
  it('pairs only the closest voices when many notes enter or leave', () => {
    expect(changes([60, 64, 67, 71, 74], [68])).toEqual([{ start: 67, end: 68 }])
    expect(changes([68], [74, 67, 64, 60]).filter((n) => n.start !== undefined)).toEqual([
      { start: 68, end: 67 },
    ])
  })
})
