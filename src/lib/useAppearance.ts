import { useState, type CSSProperties } from 'react'
import { birds } from '../dev/pianogami/marks'

export const inks = [
  { name: 'Bird', hue: null },
  { name: 'Jade', hue: 161 },
  { name: 'Lagoon', hue: 202 },
  { name: 'Iris', hue: 253 },
  { name: 'Orchid', hue: 302 },
  { name: 'Rose', hue: 345 },
  { name: 'Honey', hue: 36 },
] as const

type Appearance = { hue: number | null; keys: 'classic' | 'pads' }
const defaults: Appearance = { hue: null, keys: 'pads' }
const storageKey = 'pianogami.display.v1'
function read(): Appearance {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || 'null')
    return {
      keys: data?.keys === 'classic' ? 'classic' : 'pads',
      hue: Number.isInteger(data?.hue) && data.hue >= 0 && data.hue < 360 ? data.hue : null,
    }
  } catch {
    return defaults
  }
}

export function useAppearance(bird: number) {
  const [value, setValue] = useState(read)
  const { hue } = value
  const mark = birds[bird]
  const palette = {
    '--pg-strong': hue === null ? mark.color : `hsl(${hue} 55% 33%)`,
    '--pg-deep': hue === null ? mark.deep : `hsl(${hue} 49% 24%)`,
    '--pg-light': hue === null ? mark.light : `hsl(${hue} 66% 77%)`,
    '--pg-sky': hue === null ? mark.sky : `hsl(${hue} 41% 89%)`,
    '--pg-sun': hue === null ? mark.sun : `hsl(${(hue + 34) % 360} 71% 70%)`,
  } as CSSProperties
  function update(patch: Partial<Appearance>) {
    const next = { ...value, ...patch }
    setValue(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      /* Session-only in private browsing */
    }
  }
  return { ...value, update, palette }
}
