import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import 'vexflow' // Registers the same offline Bravura music font used by NotationStrip.
import { quarterSeconds, type TakeNote } from '../lib/takes/midiFile'
import { pitchName, score, type Stamp } from '../lib/takes/score'
import './TakeView.css'

// eslint-disable-next-line react-refresh/only-export-components -- public recorder API
export { midiFile, type TakeNote } from '../lib/takes/midiFile'

interface TakeProps {
  notes: TakeNote[]
  elapsed: number
  bpm: number
  recording: boolean
}

const axis = 73
const space = 10
// Five spaces between staves keep B3 and middle C distinct across hands.
const bassOffset = 9 * space
const braceHeight = bassOffset + 4 * space
const stemOffset = 5.1
const inset = 39
const barPadding = inset + 12
const glyph = {
  treble: '\ue050', bass: '\ue062', four: '\ue084', brace: '\ue000',
  whole: '\ue0a2', half: '\ue0a3', solid: '\ue0a4',
  accidentals: ['\ue264', '\ue260', '\ue261', '\ue262', '\ue263'],
  flags: ['\ue240', '\ue241', '\ue242', '\ue243'],
  rests: ['\ue4e3', '\ue4e4', '\ue4e5', '\ue4e6', '\ue4e7'],
}

function StaffLines({ width, top }: { width: number; top: number }) {
  const lines = [0, 1, 2, 3, 4].map((i) => `M0 ${i * space}h${width}`).join('')
  return <g className="take-lines" transform={`translate(0 ${top})`}>
    <path d={lines} />
    <path d={lines} transform={`translate(0 ${bassOffset})`} />
  </g>
}

function Clefs({ top }: { top: number }) {
  return <g className="take-engraving">
    <g transform="translate(16 0)">
      <StaffLines width={axis - 16} top={top} />
      <path stroke="currentColor" d={`M0 ${top}v${braceHeight}`} />
    </g>
    <text x={2} y={top + braceHeight} fontSize={braceHeight}>{glyph.brace}</text>
    <text x={20} y={top + 30}>{glyph.treble}</text>
    <text x={20} y={top + bassOffset + 10}>{glyph.bass}</text>
    {[10, 30, bassOffset + 10, bassOffset + 30].map((dy) => <text key={dy} x={51} y={top + dy}>{glyph.four}</text>)}
  </g>
}

// Leave room for accidentals at barlines. Each quarter still has equal width.
function sheetX(at: number, barWidth: number) {
  return Math.floor(at / 16) * barWidth + inset + at % 16 * (barWidth - barPadding) / 16
}

type Beam = { down: boolean; tip: number }

function MusicStamp({ stamp, middle, lineStep, barWidth, beam }: {
  stamp: Stamp; middle: number; lineStep: number; barWidth: number; beam?: Beam
}) {
  const { duration, at, heads } = stamp
  const value = Math.floor(Math.log2(duration))
  const dotted = [3, 6, 12].includes(duration)
  const x = sheetX(at, barWidth)
  if (!heads.length) {
    return <g transform={`translate(${duration === 16 ? x - inset + barWidth / 2 : x} ${middle})`} className="take-rest">
      <text x={-6} y={duration === 16 ? -10 : 0}>{glyph.rests[4 - value]}</text>
      {dotted && <circle cx={10} cy={-5} r={1.7} />}
    </g>
  }
  const y = (step: number) => (lineStep - step) * space / 2
  const high = Math.min(...heads.map((head) => y(head.step)))
  const low = Math.max(...heads.map((head) => y(head.step)))
  const down = beam?.down ?? (low + high <= 0)
  const stem = down ? -stemOffset : stemOffset
  const tip = beam?.tip ?? (down ? Math.max(0, low + 35) : Math.min(0, high - 35))
  const headGlyph = value === 4 ? glyph.whole : value === 3 ? glyph.half : glyph.solid
  const halfWidth = value === 4 ? 8 : stemOffset
  const ledgers = []
  for (let dy = -30; dy >= high; dy -= space) ledgers.push(dy)
  for (let dy = 30; dy <= low; dy += space) ledgers.push(dy)

  // Stack seconds on opposite sides of the stem, and stagger nearby signs.
  const sorted = [...heads].sort((a, b) => down ? b.step - a.step : a.step - b.step)
  const columns: number[] = []
  let previous = Infinity
  const positioned = []
  for (const head of sorted) {
    const shifted = Math.abs(head.step - previous) < 2
    previous = shifted ? Infinity : head.step
    const dx = shifted ? halfWidth * (down ? -2 : 2) : 0
    let column = 0
    if (head.sign !== undefined) {
      while (Math.abs(head.step - columns[column]) < 6) column++
      columns[column] = head.step
    }
    positioned.push({ ...head, dx, column })
  }
  const left = Math.min(...positioned.map((head) => head.dx))
  const right = Math.max(...positioned.map((head) => head.dx))
  // Wide chords need room left of the first attack for every sign, even
  // when a second moves a whole note to the far side of the stem.
  const shift = Math.max(0, halfWidth - left + columns.length * 12 + 5 - (x % barWidth))
  const tieLength = sheetX(at + duration, barWidth) - x - shift - right - 11
  return <g transform={`translate(${x + shift} ${middle})`} className={heads.some((head) => head.held) ? 'take-held' : ''}>
    {ledgers.map((dy) => <path key={dy} stroke="currentColor" strokeWidth={1.25}
      d={`M${left - halfWidth - 4} ${dy}H${right + halfWidth + 4}`} />)}
    {value < 4 && <path stroke="currentColor" strokeWidth={1.3} d={`M${stem} ${down ? high + 1 : low - 1}V${tip}`} />}
    {!beam && value < 2 && <text x={stem - 0.65} y={tip}>{glyph.flags[(1 - value) * 2 + Number(down)]}</text>}
    {positioned.map(({ name, step, sign, column, dx, tied }, index) => (
      <g key={index} transform={`translate(0 ${y(step)})`}>
        <title>{name}</title>
        {sign !== undefined && <text x={left - halfWidth - 4 - column * 12} textAnchor="end">{glyph.accidentals[sign + 2]}</text>}
        <text className="take-head" x={dx} textAnchor="middle">{headGlyph}</text>
        {dotted && <circle cx={right + 10} cy={y(step) % space ? 0 : -5} r={1.8} />}
        {tied && <path fill="none" stroke="currentColor" strokeWidth={1.3}
          d={`M${right + 5} ${down ? -4 : 4}q${tieLength / 2} ${down ? -9 : 9} ${tieLength} 0`} />}
      </g>
    ))}
  </g>
}

function StaffMusic({ stamps, middle, lineStep, barWidth }: {
  stamps: Stamp[]; middle: number; lineStep: number; barWidth: number
}) {
  const symbols = []
  for (let i = 0; i < stamps.length;) {
    const start = stamps[i++]
    const group = [start]
    if (start.heads.length && start.duration <= 2) {
      // Beam equal subdivisions within a beat. Keep wide leaps separate.
      while (stamps[i]?.heads.length && stamps[i].duration === start.duration &&
        Math.floor(stamps[i].at / 4) === Math.floor(start.at / 4)) group.push(stamps[i++])
    }
    const positions = group.flatMap((s) => s.heads.map((head) => (lineStep - head.step) * space / 2))
    const low = Math.max(...positions), high = Math.min(...positions)
    let beam: Beam | undefined
    if (group.length > 1 && low - high < 40) {
      const down = low + high <= 0
      const tip = down ? Math.max(0, low + 32) : Math.min(0, high - 32)
      beam = { down, tip }
      const left = sheetX(start.at, barWidth) + (down ? -stemOffset : stemOffset)
      const width = sheetX(group[group.length - 1].at, barWidth) - sheetX(start.at, barWidth)
      symbols.push(<path key={'beam' + start.at} stroke="currentColor" strokeWidth={4}
        d={`M${left - 0.65} ${middle + tip}h${width + 1.3}` + (start.duration === 1 ? `m0 ${down ? -7 : 7}h-${width + 1.3}` : '')} />)
    }
    for (const stamp of group) {
      symbols.push(<MusicStamp key={stamp.at} stamp={stamp} middle={middle} lineStep={lineStep} barWidth={barWidth} beam={beam} />)
    }
  }
  return symbols
}

interface WindowProps {
  notes: TakeNote[]
  quarter: number
  first: number
  last: number
  barWidth: number
}

function Sheet({ notes, quarter, first, last, barWidth, top, now }: WindowProps & { top: number; now: number }) {
  const music = useMemo(() => score(notes, quarter, now, first, last), [notes, quarter, now, first, last])
  const laneEnds = [-Infinity, -Infinity]
  const labels = []
  for (const { at, text } of music.labels) {
    const width = text.length * 10 + 8
    const x = Math.min(sheetX(at, barWidth) - 6, last * barWidth - width)
    // Stagger close changes rather than dropping the middle chord of a ii–V–I.
    const lane = x >= laneEnds[0] || laneEnds[0] <= laneEnds[1] ? 0 : 1
    const left = Math.max(x, laneEnds[lane])
    laneEnds[lane] = left + width
    labels.push(<text key={at} x={left} y={lane ? 34 : 15} className="take-chord">{text}</text>)
  }
  const width = (last - first) * barWidth
  return <>
    <StaffLines width={width} top={top} />
    <g transform={`translate(${-first * barWidth} 0)`}>
      {labels}
      <g className="take-engraving">
        <StaffMusic stamps={music.treble} middle={top + 20} lineStep={34} barWidth={barWidth} />
        <StaffMusic stamps={music.bass} middle={top + bassOffset + 20} lineStep={22} barWidth={barWidth} />
      </g>
    </g>
  </>
}

type Row = { midi: number; y: number; height: number; black: boolean }

function RollKeys({ rows }: { rows: Row[] }) {
  return <>
    {rows.map(({ midi, y, height, black }, i) => !black &&
      <rect key={midi} x={6} y={y - (rows[i - 1]?.black ? height / 2 : 0)} width={axis - 6}
        height={height * (1 + Number(rows[i - 1]?.black ?? false) / 2 + Number(rows[i + 1]?.black ?? false) / 2)} className="take-white-key" />)}
    {rows.map(({ midi, y, height, black }) => black &&
      <rect key={midi} x={6} y={y} rx={1} width={34} height={height} className="take-black-key" />)}
    {rows.map(({ midi, y, height }) => midi % 12 === 0 &&
      <text key={midi} x={axis - 10} y={y + height / 2} dy="0.35em" textAnchor="end" className="take-octave">{pitchName(midi)}</text>)}
  </>
}

function Roll({ notes, quarter, first, last, barWidth, rows, elapsed }: WindowProps & { rows: Row[]; elapsed: number }) {
  const width = (last - first) * barWidth
  const pixelsPerSecond = barWidth / (quarter * 4)
  return <>
    {rows.map(({ midi, y, height, black }) => black
      ? <rect key={midi} width={width} y={y} height={height} className="take-black-row" />
      : midi % 12 === 0 && <path key={midi} d={`M0 ${y + height}h${width}`} className="take-octave-line" />)}
    {notes.map(({ midi, start, end, velocity }, index) => {
      const x = start * pixelsPerSecond - first * barWidth
      const stop = (end ?? elapsed) * pixelsPerSecond - first * barWidth
      if (stop < 0 || x > width) return null
      const { y, height } = rows[rows[0].midi - midi]
      return <rect key={index} x={x} y={y + 0.5} width={Math.max(3, stop - x - 1)} height={Math.max(1, height - 1)}
        rx={Math.min(3, height / 3)} opacity={end === undefined ? 1 : 0.54 + velocity * 0.46}
        className={end === undefined ? 'take-playing' : 'take-event'}>
        <title>{pitchName(midi)} · {start.toFixed(2)} s</title>
      </rect>
    })}
  </>
}

function ViewIcon({ roll }: { roll: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" width="19" height="19" fill="currentColor">
    {roll ? <path d="M1 14h7v3H1zm4-5h10v3H5zm7-5h7v3h-7z" /> :
      <path d="M7 4 18 2v11c0 3.7-6.8 4.3-6.8 1 0-2 2.6-3.5 5.1-3V6L8.7 7.4V15c0 3.7-6.8 4.3-6.8 1 0-2 2.6-3.5 5.1-3z" />}
  </svg>
}

function Ruler({ first, last, barWidth, roll, top, height }: Omit<WindowProps, 'notes' | 'quarter'> & {
  roll: boolean; top: number; height: number
}) {
  const y = roll ? 15 : top + braceHeight / 2
  return Array.from({ length: last - first }, (_, i) =>
    <g key={i} transform={`translate(${i * barWidth} 0)`} className="take-ruler">
      <text x={6} y={y + 4}>{first + i + 1}</text>
      {i + first > 0 && <path className="take-bar" d={roll ? `M0 4V${height}` : `M0 ${top}v${braceHeight}`} />}
      {[1, 2, 3].map((beat) => {
        const x = roll ? beat * barWidth / 4 : sheetX(beat * 4, barWidth)
        return <path key={beat} d={`M${x} ${y - 2}V${roll ? height : y + 2}`} />
      })}
    </g>)
}

export function TakeView({ notes, elapsed, bpm, recording }: TakeProps) {
  const [roll, setRoll] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const [{ width, chartHeight }, setSize] = useState({ width: 560, chartHeight: 192 })
  const [offset, setOffset] = useState(0)
  const quarter = quarterSeconds(bpm)
  const time = Math.max(0, elapsed)
  const position = time / (4 * quarter)
  const opening = notes[0]
  // A rest or release can be just one sixteenth from the next attack.
  let slotWidth = 17, previous = -Infinity
  let high = 72, low = 48, length = time
  for (const note of notes) {
    high = Math.max(high, note.midi)
    low = Math.min(low, note.midi)
    // Reserve a slot for a very short attack quantized onto the next barline.
    const slot = Math.round(note.start * 4 / quarter)
    length = Math.max(length, note.end ?? time, (slot + 1) * quarter / 4)
    if (slot - previous === 1) slotWidth = 30
    previous = slot
  }
  // Staff units stay fixed for engraving. Both SVGs share one scale, while
  // scrolling, paging and cursor tracking use actual CSS pixels.
  const top = 26 + Math.max(18, (high - 77) * 3 + 19)
  const height = top + braceHeight + Math.max(18, (43 - low) * 3 + 19)
  const scale = chartHeight / height
  const spacing = slotWidth * 16 + barPadding
  const capacity = Math.max(1, Math.floor(width / scale / Math.max(234, spacing)))
  const barWidth = Math.max(spacing, width / scale / capacity)
  const barPixels = barWidth * scale
  const bars = Math.max(capacity, Math.ceil(length / (quarter * 4)), recording ? Math.ceil(position + 1) : 1)
  const content = bars * barPixels
  // Interpolate through the extra whitespace at the end of each measure.
  const slot = position * 16
  const from = sheetX(Math.floor(slot), barWidth)
  const playhead = scale * (roll ? position * barWidth : from + (sheetX(Math.ceil(slot), barWidth) - from) * (slot % 1))
  const follow = Math.max(0, playhead - width * 0.78)
  const scroll = Math.max(0, Math.min(content - width, recording ? follow : offset))
  // A bounded SVG window keeps long takes cheap and avoids large WebKit layers.
  const first = Math.max(0, Math.floor(scroll / barPixels) - 1)
  const last = Math.min(bars, first + capacity + 3)
  const rows = useMemo(() => {
    const count = high - low + 5
    const step = (height - 32) / count
    return Array.from({ length: count }, (_, i) => {
      const midi = high + 2 - i
      return { midi, y: 24 + i * step, height: step, black: [1, 3, 6, 8, 10].includes(midi % 12) }
    })
  }, [height, high, low])

  useLayoutEffect(() => {
    const element = viewport.current!
    const resize = () => {
      const { clientWidth, clientHeight } = element
      if (clientWidth && clientHeight) setSize({ width: clientWidth, chartHeight: clientHeight })
    }
    resize()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    viewport.current!.scrollLeft = 0
  }, [opening])
  useLayoutEffect(() => {
    if (recording) viewport.current!.scrollLeft = follow
  }, [recording, follow, opening])

  const page = (direction: number) => {
    const element = viewport.current!
    element.scrollLeft = Math.max(0, Math.min(content - width, element.scrollLeft + width * direction))
  }
  const showPaging = !recording && content > width + 1 && notes.length > 0
  const windowProps = { notes, quarter, first, last, barWidth }
  return <section className="take-view" aria-label="Take">
    <div className="take-tools">
      <div className="take-mode" role="group" aria-label="Take view">
        <button type="button" aria-pressed={!roll} onClick={() => setRoll(false)}><ViewIcon roll={false} />Sheet</button>
        <button type="button" aria-pressed={roll} onClick={() => setRoll(true)}><ViewIcon roll />Piano roll</button>
      </div>
      {showPaging ? <div className="take-pages">
        <button type="button" aria-label="Previous bars" onClick={() => page(-1)} disabled={scroll < 1}>
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="m13 4-6 6 6 6" /></svg>
        </button>
        <button type="button" aria-label="Next bars" onClick={() => page(1)} disabled={scroll + width >= content - 1}>
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6" /></svg>
        </button>
      </div> : recording && <span className="take-position">Bar {Math.floor(position) + 1}</span>}
    </div>
    <div className="take-chart">
      <svg aria-hidden="true" width={axis * scale} height={chartHeight} viewBox={`0 0 ${axis} ${height}`}>
        {roll ? <RollKeys rows={rows} /> : <Clefs top={top} />}
      </svg>
      <div ref={viewport} className="take-scroll" data-live={recording} data-shifted={scroll > 1} tabIndex={showPaging ? 0 : undefined}
        onScroll={(event) => setOffset(event.currentTarget.scrollLeft)}
        role="region" aria-label={`${roll ? 'Piano roll' : 'Grand staff'}, ${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`}>
        <div className="take-strip" style={{ width: content, height: chartHeight }}>
          <svg height={chartHeight} width={(last - first) * barPixels} style={{ left: first * barPixels }}
            viewBox={`0 0 ${(last - first) * barWidth} ${height}`}>
            <Ruler {...windowProps} height={height} roll={roll} top={top} />
            {roll
              ? <Roll {...windowProps} rows={rows} elapsed={time} />
              : <Sheet {...windowProps} top={top} now={Math.round(position * 16)} />}
          </svg>
          {recording && <span className="take-cursor" aria-hidden="true" style={{ left: playhead }} />}
        </div>
      </div>
    </div>
  </section>
}
