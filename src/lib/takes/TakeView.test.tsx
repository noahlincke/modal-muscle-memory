import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TakeView, type TakeNote } from '../../components/TakeView'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('fits clefs and music to the same height while keeping whole-note seconds apart', () => {
  let resize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
  const notes = [84, 86].map(midi => ({ midi, start: 0, end: 2, velocity: 0.8 }))
  const { container } = render(<TakeView notes={notes} elapsed={2} recording={false} bpm={120} />)
  const viewport = screen.getByRole('region', { name: /Grand staff/ })
  const clefs = container.querySelector('.take-chart > svg')!
  const music = viewport.querySelector('svg')!
  for (const [width, height] of [[275, 248], [670, 290]]) {
    Object.defineProperties(viewport, {
      clientWidth: { value: width, configurable: true },
      clientHeight: { value: height, configurable: true },
    })
    act(resize)
    expect(Number(clefs.getAttribute('height'))).toBe(height)
    expect(music.getAttribute('height')).toBe(clefs.getAttribute('height'))
    expect(music.getAttribute('viewBox')!.split(' ')[3]).toBe(clefs.getAttribute('viewBox')!.split(' ')[3])
    const xs = [...music.querySelectorAll('.take-head')].map(head => Number(head.getAttribute('x')))
    expect(Math.abs(xs[0] - xs[1])).toBeGreaterThanOrEqual(15)
  }
})

it('starts blank and switches the same live take between score and roll', () => {
  const { container, rerender } = render(<TakeView notes={[]} elapsed={0} recording={false} bpm={120} />)
  expect(screen.getByRole('region', { name: 'Grand staff, 0 notes' })).toBeInTheDocument()
  expect(container.querySelectorAll('title')).toHaveLength(0)
  const notes = [48, 64, 67].map((midi) => ({ midi, start: 0, velocity: 0.7 }))
  rerender(<TakeView notes={notes} elapsed={0.5} recording bpm={120} />)
  expect(screen.getByText('C')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Piano roll' }))
  expect(screen.getByRole('region', { name: 'Piano roll, 3 notes' })).toBeInTheDocument()
  const width = () => Number(container.querySelector('.take-playing')?.getAttribute('width'))
  const first = width()
  expect(first).toBeGreaterThan(0)
  rerender(<TakeView notes={notes} elapsed={1} recording bpm={120} />)
  expect(width()).toBeGreaterThan(first)
  fireEvent.click(screen.getByRole('button', { name: 'Sheet' }))
  expect(screen.getByText('C')).toBeInTheDocument()
})

it('follows a long take with a bounded SVG, then leaves the viewport under manual control', () => {
  const notes: TakeNote[] = Array.from({ length: 1000 }, (_, i) =>
    ({ midi: i === 999 ? 67 : 60, start: i, end: i + 0.5, velocity: 0.8 }))
  const { container, rerender } = render(<TakeView notes={notes} elapsed={1000} recording bpm={120} />)
  const strip = screen.getByRole('region', { name: /Grand staff/ })
  expect(strip.scrollLeft).toBeGreaterThan(10000)
  expect(container.querySelectorAll('title').length).toBeLessThan(20)
  expect(screen.getByText('G4', { selector: 'title' })).toBeInTheDocument()
  fireEvent.scroll(strip)
  rerender(<TakeView notes={notes} elapsed={1000} recording={false} bpm={120} />)
  strip.scrollLeft = 0
  fireEvent.scroll(strip)
  expect(screen.queryByText('G4', { selector: 'title' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Next bars' }))
  expect(strip.scrollLeft).toBeGreaterThan(0)
  fireEvent.scroll(strip)
  fireEvent.click(screen.getByRole('button', { name: 'Previous bars' }))
  expect(strip.scrollLeft).toBe(0)
})

it('retains inspection across view changes but starts a newly selected take at its first bar', () => {
  const notes = [{ midi: 48, start: 0, end: 1, velocity: 0.7 }]
  const { rerender } = render(<TakeView notes={notes} elapsed={12} recording={false} bpm={120} />)
  const strip = screen.getByRole('region', { name: /Grand staff/ })
  strip.scrollLeft = 560
  fireEvent.scroll(strip)
  fireEvent.click(screen.getByRole('button', { name: 'Piano roll' }))
  expect(strip.scrollLeft).toBe(560)
  rerender(<TakeView notes={[{ ...notes[0], midi: 51 }]} elapsed={12} recording={false} bpm={120} />)
  expect(strip.scrollLeft).toBe(0)
})

it('retains a quick ii–V–I at phone width without dropping the dominant', () => {
  const notes = [[50, 57, 60, 65], [55, 59, 62, 65], [48, 55, 59, 64]].flatMap((chord, i) =>
    chord.map(midi => ({ midi, start: i * 0.25, end: (i + 1) * 0.25, velocity: 0.75 })))
  let resize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
  const { container } = render(<TakeView notes={notes} elapsed={1} recording={false} bpm={120} />)
  Object.defineProperties(screen.getByRole('region', { name: /Grand staff/ }), {
    clientWidth: { value: 275, configurable: true },
    clientHeight: { value: 248, configurable: true },
  })
  act(resize)
  const symbols = [...container.querySelectorAll('.take-chord')]
  expect(symbols.map(symbol => symbol.textContent)).toEqual(['Dm7', 'G7', 'Cmaj7'])
  expect(symbols[0].getAttribute('y')).not.toEqual(symbols[1].getAttribute('y'))
})
