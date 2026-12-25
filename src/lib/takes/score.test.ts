import { describe, expect, it } from 'vitest'
import { score } from './score'

function key(midi: number, start = 0, end = 0.5) {
  return { midi, start, end, velocity: 0.7 }
}

describe('grand staff transcription', () => {
  it('keeps an empty recording blank', () => {
    expect(score([], 0.5, 32, 0, 3)).toEqual({ treble: [], bass: [], labels: [] })
  })

  it('unifies a slightly staggered attack over a grid boundary and spells an inversion', () => {
    const notes = [key(60, 0.074), key(52, 0.05), key(55, 0.067)]
    const music = score(notes, 0.5, 4, 0, 1)
    expect(music.labels).toEqual([{ at: 0, text: 'C/E' }])
    expect(music.bass[0].heads.map((head) => head.name)).toEqual(['E3', 'G3'])
    expect(music.treble[0].heads[0].name).toBe('C4')
  })

  it.each([
    [[61, 65, 68], 'D♭', ['D♭4', 'F4', 'A♭4']],
    [[61, 64, 68], 'C♯m', ['C♯4', 'E4', 'G♯4']],
    [[62, 66, 69, 72], 'D7', ['D4', 'F♯4', 'A4', 'C5']],
    [[60, 64, 67, 71], 'Cmaj7', ['C4', 'E4', 'G4', 'B4']],
  ] as const)('spells %j as %s', (keys, text, names) => {
    const music = score(keys.map((m) => key(m)), 0.5, 4, 0, 1)
    expect(music.labels[0].text).toBe(text)
    expect(music.treble[0].heads.map((head) => head.name)).toEqual(names)
  })

  it('keeps independent rhythms, ties across bars and cancels accidentals', () => {
    const notes = [
      key(48, 0, 2.5), key(66), key(66, 0.5, 1), key(65, 1, 1.5),
      key(66, 1.5, 2), key(66, 2, 2.5),
    ]
    const music = score(notes, 0.5, 20, 0, 2)
    expect(music.treble.map((s) => s.heads[0].sign)).toEqual([1, undefined, 0, 1, 1])
    expect(music.bass.map((s) => [s.duration, s.heads[0].tied])).toEqual([[16, true], [4, false]])
    expect(score(notes, 0.5, 20, 1, 2).bass).toEqual(music.bass.slice(1))
  })

  it('continues held keys through a moving viewport without inventing attacks', () => {
    const music = score([{ midi: 57, start: 0, velocity: 0.5 }], 0.5, 45, 2, 4)
    expect(music.bass).toHaveLength(1)
    expect(music.bass[0]).toMatchObject({ at: 32, duration: 12, heads: [{ name: 'A3', held: true }] })
    expect(music.labels).toEqual([])
  })
})
