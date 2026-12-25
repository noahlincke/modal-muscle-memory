import { CIRCLE_ROOTS_IN_FIFTHS_ORDER } from '../../lib/theory/intervalRing'
import { displayMusicText, pitchClassToSemitone, spellIntervalAbove } from '../../lib/theory/noteUtils'

export const pc = (midi: number) => ((midi % 12) + 12) % 12
export const anchor = (key: number) => (key <= 5 ? 60 + key : 48 + key)
export const slot = (pitch: number, fifths: boolean) => pc(pitch * (fifths ? 7 : 1))
export const natural = (midi: number) => [0, 2, 4, 5, 7, 9, 11].includes(pc(midi))
export const names = Array.from(
  { length: 12 },
  (_, pitch) => CIRCLE_ROOTS_IN_FIFTHS_ORDER.find((note) => pitchClassToSemitone(note) === pitch)!,
)
export const label = (pitch: number) => displayMusicText(names[pc(pitch)])
const degrees = ['1', '♭2', '2', '♭3', '3', '4', '♯4', '5', '♭6', '6', '♭7', '7']
export function degreeLabel(suffix: string, semitones: number) {
  if (suffix === '°7' && semitones === 6) return '♭5'
  if (suffix === '°7' && semitones === 9) return '♭♭7'
  if (suffix === '+' && semitones === 8) return '♯5'
  return degrees[semitones]
}
export function intervalName(key: number, semitones: number) {
  const degree = [1, 2, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7][semitones]
  return displayMusicText(spellIntervalAbove(names[key], degree, semitones))
}
export const intervals = [
  'Unison',
  'Minor second',
  'Major second',
  'Minor third',
  'Major third',
  'Perfect fourth',
  'Tritone',
  'Perfect fifth',
  'Minor sixth',
  'Major sixth',
  'Minor seventh',
  'Major seventh',
]

interface Shape {
  name: string
  symbol: string
  steps: number[]
  letters?: number[]
  hint: string
}
export const qualities: Shape[] = [
  {
    name: 'Major',
    symbol: '',
    steps: [0, 4, 7],
    hint: 'Stack four half steps, then three. A major triangle keeps its shape in every key.',
  },
  {
    name: 'Minor',
    symbol: 'm',
    steps: [0, 3, 7],
    hint: 'The root and fifth stay put. Lower the third by one half step to turn major into minor.',
  },
  {
    name: 'Major seventh',
    symbol: 'maj7',
    steps: [0, 4, 7, 11],
    hint: 'Add the note one half step below the octave. Listen for the tension against the root.',
  },
  {
    name: 'Minor seventh',
    symbol: 'm7',
    steps: [0, 3, 7, 10],
    hint: 'A minor triad with a note two half steps below the octave. Try shifting only the third.',
  },
  {
    name: 'Dominant seventh',
    symbol: '7',
    steps: [0, 4, 7, 10],
    hint: 'The third and seventh sit opposite each other on both circles. Listen for that pull.',
  },
  {
    name: 'Diminished seventh',
    symbol: '°7',
    steps: [0, 3, 6, 9],
    hint: 'Four minor thirds make a square. Move three half steps and you land on the same four keys.',
  },
  {
    name: 'Augmented',
    symbol: '+',
    steps: [0, 4, 8],
    hint: 'Three equal major thirds make a triangle. Its outline stays an equilateral triangle when the circle folds.',
  },
  {
    name: 'Suspended fourth',
    symbol: 'sus4',
    steps: [0, 5, 7],
    letters: [1, 4, 5],
    hint: 'The fourth takes the place of the third. Move it down one half step to resolve to major.',
  },
]
export const shape = (suffix: string) => qualities.find((q) => q.symbol === suffix)!

export interface Chord {
  root: number
  symbol: string
  notes: number[]
  spellings: string[]
  quality: Shape
}

function chord(name: string, suffix: string, notes: number[]): Chord {
  const quality = shape(suffix)
  const root = pitchClassToSemitone(name)
  const spellings = notes.map((n) => {
    const index = quality.steps.indexOf(pc(n - root))
    return displayMusicText(
      spellIntervalAbove(name, quality.letters?.[index] ?? index * 2 + 1, quality.steps[index]),
    )
  })
  return { root, quality, notes, spellings, symbol: displayMusicText(name) + suffix }
}

export function rootChord(key: number, suffix: string, dominantOf?: number) {
  const name =
    dominantOf !== undefined && pc(dominantOf + 7) === key
      ? spellIntervalAbove(names[dominantOf], 5, 7)
      : names[key]
  return chord(
    name,
    suffix,
    shape(suffix).steps.map((i) => anchor(key) + i),
  )
}

// The voicings keep common tones at their actual octaves. Each row is a
// voice, so the animated score can distinguish holding a key from moving it.
interface Step {
  degree: number
  root: number
  suffix: string
  voicing: number[]
  numeral: string
}
const ii: Step = { degree: 2, root: 2, suffix: 'm7', voicing: [2, 5, 9, 12], numeral: 'ii⁷' }
const V: Step = { degree: 5, root: 7, suffix: '7', voicing: [2, 5, 7, 11], numeral: 'V⁷' }
const I: Step = { degree: 1, root: 0, suffix: 'maj7', voicing: [0, 4, 7, 11], numeral: 'Imaj7' }
export const patterns = [
  {
    title: 'Two, five, one',
    steps: [ii, V, I],
    hint: 'Follow the roots two places counterclockwise on the fifths circle. Each change keeps two keys.',
  },
  {
    title: 'Secondary dominant',
    steps: [I, { degree: 6, root: 9, suffix: '7', voicing: [1, 4, 7, 9], numeral: 'V⁷/ii' }, ii, V],
    hint: 'The second chord points to ii. Its third is a half step below the next root.',
  },
  {
    title: 'Tritone substitution',
    steps: [ii, { degree: 2, root: 1, suffix: '7', voicing: [1, 5, 8, 11], numeral: '♭II⁷' }, I],
    hint: 'Replace V7 with the dominant seventh opposite it. Now the bass walks down by half steps.',
  },
  {
    title: 'Four chords',
    steps: [
      { degree: 1, root: 0, suffix: '', voicing: [0, 4, 7], numeral: 'I' },
      { degree: 5, root: 7, suffix: '', voicing: [-1, 2, 7], numeral: 'V' },
      { degree: 6, root: 9, suffix: 'm', voicing: [0, 4, 9], numeral: 'vi' },
      { degree: 4, root: 5, suffix: '', voicing: [0, 5, 9], numeral: 'IV' },
    ],
    hint: 'Listen to the top voice. It stays on the same key for two chords, then steps up for the next two.',
  },
]
export function phrase(key: number, index: number) {
  return patterns[index].steps.map((step) => ({
    ...chord(
      spellIntervalAbove(names[key], step.degree, step.root),
      step.suffix,
      step.voicing.map((n) => anchor(key) + n),
    ),
    numeral: step.numeral,
  }))
}

// Pair held pitches before matching the remaining voices. A common pitch
// may have a different voice index in a chord the player added by hand.
export function changes(from: number[], to: number[]) {
  const left = from.filter((n) => !to.includes(n))
  const right = to.filter((n) => !from.includes(n))
  // Compare ordered subsets of the larger chord so new or retiring voices
  // never get paired with a missing pitch, including live chord clusters.
  function options(xs: number[], ys: number[]): number[][] {
    const subsets: number[][] = []
    const sorted = xs.slice().sort((a, b) => a - b)
    const length = Math.min(xs.length, ys.length)
    function visit(start: number, picked: number[]) {
      if (picked.length === length) {
        subsets.push(picked)
        return
      }
      for (let i = start; i <= sorted.length - (length - picked.length); i++)
        visit(i + 1, [...picked, sorted[i]])
    }
    visit(0, [])
    return subsets
  }
  let best = Infinity
  let paired = new Map<number, number>()
  for (const a of options(left, right)) {
    for (const b of options(right, left)) {
      const cost = a.reduce((sum, n, i) => sum + Math.abs(n - b[i]), 0)
      if (cost < best) {
        best = cost
        paired = new Map(b.map((end, i) => [end, a[i]]))
      }
    }
  }
  return to.map((end) => ({ start: from.includes(end) ? end : paired.get(end), end }))
}

// In block-chord playback, let shared keys decay naturally until released.
// A zero tells the player that a previous attack is still sounding.
export function heldBeats(groups: number[][], i: number, n: number) {
  if (groups[i - 1]?.includes(n)) return 0
  let beats = 1
  while (groups[i + beats]?.includes(n)) beats++
  return beats
}

export function question(key: number, n: number) {
  const name = label(key)
  const fifth = intervalName(key, 7)
  const second = intervalName(key, 2)
  const sixth = intervalName(key, 9)
  return [
    {
      title: 'Fill the gap',
      prompt: name + '  ·  ?  ·  ' + second + '  ·  ' + sixth,
      answer: pc(key + 7),
      spelling: fifth,
      hint: 'Moving clockwise by fifths, which note belongs in the gap?',
      why: name + ' to ' + fifth + ' and ' + fifth + ' to ' + second + ' are both seven half steps.',
    },
    {
      title: 'Common tone',
      prompt: name + '  +  ' + fifth,
      answer: pc(key + 7),
      spelling: fifth,
      hint: 'Which single note do these major triads share?',
      why: fifth + ' is the fifth of ' + name + ' major and the root of ' + fifth + ' major.',
    },
    {
      title: 'Find the dominant',
      prompt: 'V7 of ' + name,
      answer: pc(key + 7),
      spelling: fifth,
      hint: 'Which root pulls toward ' + name + '? This also works when ' + name + ' is a temporary home.',
      why: 'Go one place clockwise from ' + name + ' on the fifths circle. That gives you ' + fifth + '7.',
    },
    {
      title: 'Find the relative minor',
      prompt: name + ' major',
      answer: pc(key - 3),
      spelling: sixth,
      hint: 'Which minor key shares this key signature? Count three fifths clockwise.',
      why: 'Three fifths up lands on the same pitch class as three half steps down from ' + name + '.',
    },
    {
      title: 'Opposite sides',
      prompt: name + '  ↔  ?',
      answer: pc(key + 6),
      spelling: label(key + 6),
      hint: 'Which note is opposite this one in both circle orders?',
      why: 'Half an octave is six half steps. The opposite pitch stays the same in either order.',
    },
  ][n]
}
