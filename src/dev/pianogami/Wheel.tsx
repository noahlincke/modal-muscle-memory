import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { changes, label, pc, slot } from './music'
import { Icon } from './Art'

const ring = Array.from({ length: 12 }, (_, i) => i)
function point(index: number, r: number) {
  const a = (Math.PI * index) / 6
  return { x: 170 + Math.sin(a) * r, y: 170 - Math.cos(a) * r }
}
const pos = (p: { x: number; y: number }) => p.x.toFixed(2) + ',' + p.y.toFixed(2)
const fixedPoint = (i: number, r: number) => pos(point(i, r))

// 7n mod 12 = n for even n, n+6 for odd n. The two interleaved
// whole-tone hexagons separate so the moving labels can pass the anchors.
function useFold(fifths: boolean) {
  const [fraction, setFraction] = useState(Number(fifths))
  const progress = useRef(fraction)
  useEffect(() => {
    const from = progress.current,
      to = Number(fifths)
    if (from === to) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()
    let id: number
    function tick(time: number) {
      const t = reduced ? 1 : Math.min(1, Math.max(0, time - start) / 1050)
      progress.current = from + (to - from) * (0.5 - 0.5 * Math.cos(t * Math.PI))
      setFraction(progress.current)
      if (t < 1) id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [fifths])
  return fraction
}

type WheelProps = {
  pitches: number[]
  root: number
  spelling: string[]
  fifths: boolean
  fold: () => void
  onPitch: (n: number) => void
  sounding: number[]
  veil: boolean
  mode: string
  clues: number[]
}
function Motion({ pitches, fifths }: { pitches: number[]; fifths: boolean }) {
  const id = pitches.join(',')
  const [last, setLast] = useState({ id, from: pitches, to: pitches })
  if (last.id !== id) setLast({ id, from: last.to, to: pitches })
  if (last.from === last.to) return null
  const project = (n: number) => point(slot(n, fifths), 105)
  const outline = last.from
    .map((n) => slot(n, fifths))
    .sort((a, b) => a - b)
    .map((p) => fixedPoint(p, 105))
    .join(' ')
  return (
    <g key={id} className="pg-motion">
      <polygon points={outline} stroke="var(--pg-strong)" fill="none" strokeWidth="2" strokeDasharray="3 4" />
      {changes(last.from, pitches).map(({ start, end }) => {
        if (start === undefined || pc(start) === pc(end)) return null
        const a = project(start),
          b = project(end)
        const delta = { '--dx': a.x - b.x + 'px', '--dy': a.y - b.y + 'px' } as CSSProperties
        return (
          <circle
            key={end}
            cx={b.x}
            cy={b.y}
            r="5"
            fill="var(--pg-sun)"
            stroke="var(--pg-paper)"
            style={delta}
          />
        )
      })}
    </g>
  )
}
export function Wheel({
  pitches,
  root,
  spelling,
  fifths,
  fold,
  onPitch,
  sounding,
  veil,
  mode,
  clues,
}: WheelProps) {
  const progress = useFold(fifths)
  const hinged = progress > 0.001 && progress < 0.999
  const octave = [...new Set(pitches.map(pc))]
  const angle = (n: number) => n + (n % 2) * 6 * progress
  const radius = (n: number, r: number) => r - (n % 2) * 48 * Math.sin(progress * Math.PI)
  const anchors = octave.slice().sort((a, b) => (angle(a) % 12) - (angle(b) % 12))
  const vertices = anchors.map((n) => point(angle(n), radius(n, 105)))
  const center = {
    x: vertices.reduce((sum, v) => sum + v.x, 0) / Math.max(1, vertices.length),
    y: vertices.reduce((sum, v) => sum + v.y, 0) / Math.max(1, vertices.length),
  }
  const palette = ['var(--pg-light)', 'var(--pg-strong)', 'var(--pg-deep)', 'var(--pg-mid)']
  const [showClue, setShowClue] = useState(false)
  const showFold = hinged || showClue
  return (
    <div className="pg-wheel-area">
      <div className="pg-wheel" role="group" aria-label={fifths ? 'Circle of fifths' : 'Circle of semitones'}>
        <svg viewBox="0 0 340 340" aria-hidden="true">
          <g fill="none" stroke="var(--pg-line)">
            <circle cx="170" cy="170" r="145" />
            <circle cx="170" cy="170" r="105" strokeDasharray="2 3" />
            {Array.from({ length: 60 }, (_, i) => (
              <path
                key={i}
                d={'M' + fixedPoint(i / 5, 160) + ' L' + fixedPoint(i / 5, i % 5 === 0 ? 154 : 157)}
              />
            ))}
            {ring.slice(0, 6).map((i) => (
              <path key={i} opacity=".62" d={'M' + fixedPoint(i, 105) + ' L' + fixedPoint(i + 6, 105)} />
            ))}
          </g>
          {showFold &&
            [0, 1].map((parity) => (
              <polygon
                key={parity}
                points={ring
                  .filter((n) => n % 2 === parity)
                  .map((n) => pos(point(angle(n), radius(n, 129))))
                  .join(' ')}
                fill="none"
                stroke={parity ? 'var(--pg-accent)' : 'var(--pg-strong)'}
                opacity=".8"
                strokeWidth="1.5"
                strokeDasharray={parity ? '5 4' : undefined}
              />
            ))}
          {vertices.length >= 3 && (
            <g key={pitches.join(',')} className="pg-polygon" opacity={showFold ? 0.5 : 1}>
              {vertices.map((v, i) => (
                <path
                  key={i}
                  d={
                    'M' + pos(v) + ' L' + pos(vertices[(i + 1) % vertices.length]) + ' L' + pos(center) + 'Z'
                  }
                  fill={palette[i % palette.length]}
                  stroke="var(--pg-paper)"
                  strokeWidth=".8"
                  strokeLinejoin="round"
                />
              ))}
              <polygon
                points={vertices.map(pos).join(' ')}
                fill="none"
                stroke="var(--pg-deep)"
                strokeWidth="1.15"
              />
            </g>
          )}
          {vertices.length === 2 && (
            <path d={'M' + vertices.map(pos).join(' L')} stroke="var(--pg-strong)" strokeWidth="3" />
          )}
          {vertices.length === 2 && (
            <path
              d={'M' + fixedPoint(angle(anchors[0]), 90) + ' L170 170 L' + fixedPoint(angle(anchors[1]), 90)}
              fill="none"
              stroke="var(--pg-soft)"
              strokeDasharray="3 4"
            />
          )}
          {ring.map((n) => {
            const selected = octave.includes(n)
            const p = point(angle(n), radius(n, 105))
            return (
              <g key={n}>
                {selected && (
                  <path
                    d={'M' + pos(p) + ' L' + pos(point(angle(n), radius(n, 128)))}
                    stroke="var(--pg-deep)"
                    strokeWidth="1.8"
                  />
                )}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={selected ? 5.5 : 2.3}
                  stroke={selected ? 'var(--pg-paper)' : 'none'}
                  strokeWidth="1.4"
                  fill={selected ? (n === root ? 'var(--pg-accent)' : 'var(--pg-deep)') : 'var(--pg-faint)'}
                />
              </g>
            )
          })}
          {!hinged && pitches.length >= 3 && <Motion pitches={pitches} fifths={fifths} />}
        </svg>
        {ring.map((n) => {
          const p = point(angle(n), radius(n, 137))
          const index = octave.indexOf(n)
          const name = spelling[index] ?? label(n)
          const active = sounding.map(pc).includes(n)
          const hidden = mode === 'Shapes' || (veil && !clues.includes(n) && !active)
          return (
            <button
              key={n}
              type="button"
              className="pg-pitch"
              data-tone={n === root ? 'root' : index >= 0 ? 'chord' : 'free'}
              data-playing={active}
              data-travels={showFold ? n % 2 : undefined}
              style={{ left: p.x / 3.4 + '%', top: p.y / 3.4 + '%' }}
              disabled={hinged}
              aria-label={
                hidden
                  ? 'Try position ' + (slot(n, fifths) || 12) + ' o’clock'
                  : mode === 'Chords'
                    ? 'Build chord on ' + name
                    : 'Hear ' + name
              }
              onClick={() => onPitch(n)}
            >
              <span className={name.length > 2 ? 'pg-double' : undefined}>{hidden ? '·' : name}</span>
            </button>
          )
        })}
      </div>
      {['Exercise', 'Improv', 'Shapes'].includes(mode) ? (
        <button
          className="circle-order"
          onClick={fold}
          title={fifths ? 'Fold to semitones' : 'Fold to fifths'}
          aria-label={fifths ? 'Fold to semitones' : 'Fold to fifths'}
        >
          <Icon name="fold" />
          <span>{fifths ? 'Fifths' : 'Semitones'}</span>
        </button>
      ) : (
        <>
          <div className="pg-fold" role="group" aria-label="Circle order">
            <button
              aria-pressed={fifths}
              onClick={() => {
                if (!fifths) fold()
              }}
            >
              Fifths
            </button>
            <button aria-label={fifths ? 'Fold to semitones' : 'Fold to fifths'} onClick={fold}>
              <Icon name="fold" />
            </button>
            <button
              aria-pressed={!fifths}
              onClick={() => {
                if (fifths) fold()
              }}
            >
              Semitones
            </button>
          </div>
          <button
            className="pg-clue"
            onClick={() => {
              if (!showClue) fold()
              setShowClue(!showClue)
            }}
            aria-pressed={showClue}
          >
            {showClue ? 'Hide explanation' : 'Watch which notes move'}
          </button>
          {showClue && (
            <p className="pg-rule">
              Each hexagon connects every other note. Six notes stay put. Watch the dashed hexagon turn
              halfway around. G swaps with D♭, A with E♭, and B with F.
            </p>
          )}
        </>
      )}
    </div>
  )
}

// Each polygon is the same pitch-class set as the large wheel, reduced
// to a thumbnail at one instant in the phrase.
export function Silhouette({ chord, fifths }: { chord: { notes: number[] }; fifths: boolean }) {
  const order = chord.notes.map((n) => slot(n, fifths)).sort((a, b) => a - b)
  return (
    <svg viewBox="0 0 340 340" className="pg-thumb" aria-hidden="true">
      <circle cx="170" cy="170" r="146" fill="none" stroke="currentColor" strokeWidth="8" opacity=".4" />
      <polygon
        points={order.map((n) => fixedPoint(n, 144)).join(' ')}
        fill="currentColor"
        fillOpacity=".22"
        stroke="currentColor"
        strokeWidth="12"
        strokeLinejoin="round"
      />
      {order.map((n) => (
        <circle key={n} {...{ cx: point(n, 144).x, cy: point(n, 144).y }} r="18" fill="currentColor" />
      ))}
    </svg>
  )
}
