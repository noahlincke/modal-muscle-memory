import { Glyph } from './Glyph'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { PianoView } from './PianoView'
import { TakeView, midiFile, type TakeNote } from './TakeView'
import { Wheel, Silhouette } from '../dev/pianogami/Wheel'
import { label, pc } from '../dev/pianogami/music'
import { grooves } from '../lib/grooves'
import { distinct, fromSymbol, stepAt, type Guide, type LivePort } from '../lib/improv/guide'
import { TakeCapture } from '../lib/improv/capture'
import { Band } from '../lib/improv/sound'
import type { InputMode } from '../types/progress'

type Take = {
  guide?: Guide[]
  notes: TakeNote[]
  elapsed: number
  bpm: number
  backing: number
  date: number
}
type Props = {
  port: Ref<LivePort>
  line: Guide[]
  tempo: number
  input: InputMode
  account?: string
  onNoteOn: (midi: number, velocity: number) => void
  onNoteOff: (midi: number) => void
  onInput: () => void
}
const modes = ['Guided', 'Shapes', 'Blank'] as const
type Run = 'idle' | 'loading' | 'replay' | 'record' | 'listen'
function stamp(s: number) {
  return Math.floor(s / 60) + ':' + String(Math.floor(s) % 60).padStart(2, '0')
}
function load(key: string): Take[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(raw)
      ? raw.filter(
          (t) =>
            Array.isArray(t?.notes) && t.notes.length && Number.isFinite(t.elapsed) && Number.isFinite(t.bpm),
        )
      : []
  } catch {
    return []
  }
}
async function exportMidi(take: Take) {
  const data = new Uint8Array(midiFile(take.notes, take.bpm))
  const name = 'Pianogami-' + new Date(take.date).toISOString().slice(0, 19).replace(/:/g, '-') + '.mid'
  const native = (
    window as Window & {
      webkit?: { messageHandlers: { pianogamiMidi?: { postMessage: (value: string) => Promise<boolean> } } }
    }
  ).webkit?.messageHandlers.pianogamiMidi
  if (native) {
    let bytes = ''
    for (let i = 0; i < data.length; i += 8192) bytes += String.fromCharCode(...data.subarray(i, i + 8192))
    await native.postMessage(btoa(bytes))
    return
  }
  const file = new File([data], name, { type: 'audio/midi' })
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] })
    return
  }
  const url = URL.createObjectURL(file),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function Improv({ port, line, tempo, input, account, onNoteOn, onNoteOff, onInput }: Props) {
  const key = 'pianogami.takes.v1.' + (account ?? 'guest')
  const [takes, setTakes] = useState(() => load(key))
  const [selected, setSelected] = useState(-1)
  const take = takes[selected]
  const [mode, setMode] = useState<(typeof modes)[number]>('Guided')
  const [at, setAt] = useState(0)
  const [fifths, setFifths] = useState(true)
  const [backing, setBacking] = useState(-1)
  const [level, setLevel] = useState(0.5)
  const [run, setRun] = useState<Run>('idle')
  const [clock, setClock] = useState(0)
  const [message, setMessage] = useState('')
  const [held, setHeld] = useState<number[]>([])
  const [trail, setTrail] = useState<number[]>([])
  const [band] = useState(() => new Band())
  const [capture] = useState(() => new TakeCapture())
  const [live] = useState(() => new TakeCapture())
  const status = useRef<Run>('idle')
  const began = useRef(0)
  const clockTime = () => band.elapsed
  const groove = grooves[backing]
  const bpm = run === 'replay' && take ? take.bpm : (groove?.bpm ?? tempo)
  const guide = groove ? groove.chords.map(fromSymbol) : (take?.guide ?? line)
  const step =
    run === 'idle' || run === 'loading' ? at % Math.max(1, guide.length) : stepAt(guide, clock, bpm)
  const register = guide.flatMap((chord) => chord.notes)
  const center = register.length ? (Math.min(...register) + Math.max(...register)) / 2 : 60
  const shape = guide[step]
  const guided = mode === 'Guided'
  const recording = run === 'record'
  const busy = run !== 'idle'
  const heard =
    run === 'replay' && take
      ? take.notes.filter((n) => n.start <= clock && clock < (n.end ?? n.start + 0.5)).map((n) => n.midi)
      : held
  const livePitches = distinct(heard.length ? heard : trail)
  const pitches = guided && shape ? shape.notes : livePitches
  const notes = recording ? capture.notes : (take?.notes ?? [])
  const elapsed = recording || run === 'replay' ? clock : (take?.elapsed ?? 0)
  const requested = useRef(0)
  function change(r: Run) {
    status.current = r
    setRun(r)
  }
  function store(updated: Take[]) {
    setTakes(updated)
    try {
      localStorage.setItem(key, JSON.stringify(updated))
    } catch {
      setMessage('Device storage is full or unavailable. Export MIDI before leaving.')
    }
  }
  function stop() {
    requested.current++
    const time = clockTime()
    band.stop()
    if (status.current === 'record') {
      capture.releaseAll(time)
      if (capture.notes.length) {
        const result = {
          notes: capture.notes,
          elapsed: time,
          bpm,
          backing,
          date: Date.now(),
          guide: groove ? undefined : guide,
        }
        store([result, ...takes])
        setSelected(0)
        capture.detach()
      }
    }
    change('idle')
    setClock(0)
    setAt(0)
  }
  async function start(action: 'listen' | 'record' | 'replay') {
    if (status.current !== 'idle') return
    const request = ++requested.current
    setMessage('')
    change('loading')
    setAt(0)
    try {
      const playback = action === 'replay' && take
      const track = playback ? grooves[take.backing] : groove
      if (!(await band.start(track, level, playback ? take.notes : [])) || request !== requested.current)
        return
      if (playback) setBacking(take.backing)
      if (action === 'record') {
        capture.releaseAll(0)
        capture.detach()
        began.current = performance.now() + 40
      }
      setTrail([])
      change(action)
    } catch {
      if (request !== requested.current) return
      stop()
      setMessage('Could not start audio. Try again or choose Solo.')
    }
  }
  useImperativeHandle(port, () => ({
    receive(m) {
      live.ingest(m, 0)
      live.detach()
      setHeld([...live.active])
      if (m.type === 'note_on')
        setTrail((t) => [...t.filter((n) => pc(n) !== pc(m.noteNumber)), m.noteNumber].slice(-5))
      if (status.current === 'record') capture.ingest(m, Math.max(0, (m.timestamp - began.current) / 1000))
    },
    panic() {
      live.releaseAll(0)
      setHeld([])
      capture.releaseAll(clockTime())
    },
  }))
  const stopRef = useRef(stop)
  useEffect(() => {
    stopRef.current = stop
  })
  useEffect(() => {
    if (run === 'idle' || run === 'loading') return
    const timer = window.setInterval(() => {
      setClock(band.elapsed)
      if (run === 'replay' && take && band.elapsed > take.elapsed + 0.25) stopRef.current()
    }, 65)
    return () => clearInterval(timer)
  }, [band, run, take])
  useEffect(() => {
    function hide() {
      if (document.hidden) stopRef.current()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', hide)
      stopRef.current()
    }
  }, [])
  function selectTake(i: number) {
    setSelected(i)
    setBacking(takes[i]?.backing ?? -1)
    setAt(0)
    setTrail([])
  }
  const [taps] = useState(() => new Map<number, number>())
  useEffect(
    () => () => {
      taps.forEach(clearTimeout)
      taps.clear()
    },
    [taps],
  )
  const sequence = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = sequence.current,
      active = strip?.children[step] as HTMLElement | undefined
    if (!strip || !active) return
    const mid = active.offsetLeft + active.offsetWidth / 2
    strip.scrollLeft = Math.max(0, mid - strip.clientWidth / 2)
  }, [step, mode, backing])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [mode])
  const tap = (n: number) => {
    const note = 60 + n
    onNoteOn(note, 0.68)
    clearTimeout(taps.get(note))
    taps.set(
      note,
      window.setTimeout(() => {
        taps.delete(note)
        onNoteOff(note)
      }, 300),
    )
  }
  const mixControls = groove && (
    <div className="band-level">
      {!busy && (
        <button type="button" title="Listen" aria-label="Listen" onClick={() => void start('listen')}>
          <Glyph name="play" />
        </button>
      )}
      <Glyph name="audio" />
      <input
        type="range"
        min="0"
        max="1"
        step=".01"
        aria-label="Backing volume"
        value={level}
        onChange={(e) => {
          const volume = +e.target.value
          setLevel(volume)
          band.setVolume(volume)
        }}
      />
      <span>{groove.bpm} bpm</span>
    </div>
  )
  return (
    <main className="improv" data-view={mode} data-transport={run}>
      <section className="jam-tools">
        <div role="group" aria-label="Visual guidance" className="jam-modes">
          {modes.map((m) => (
            <button key={m} aria-label={m} title={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              <Glyph name={m === 'Guided' ? 'guided' : m === 'Shapes' ? 'shapes' : 'blank'} />
              <span>{m}</span>
            </button>
          ))}
        </div>
        <label className="band-track">
          <Glyph name="drum" />
          <span>{groove?.title ?? 'Solo'}</span>
          <Glyph name="down" />
          <select
            aria-label="Backing track"
            value={backing}
            disabled={busy}
            onChange={(e) => {
              setBacking(+e.target.value)
              setAt(0)
              setSelected(-1)
            }}
          >
            <option value="-1">Solo</option>
            {grooves.map((g, i) => (
              <option key={g.file} value={i}>
                {g.title} · {g.bpm} bpm
              </option>
            ))}
          </select>
        </label>
        <div className="jam-transport">
          <time>{stamp(busy ? clock : elapsed)}</time>
          {busy ? (
            <button
              className="jam-main"
              onClick={stop}
              aria-label={run === 'loading' ? 'Cancel' : 'Stop'}
              title="Stop"
            >
              <Glyph name="stop" />
              <span>{run === 'loading' ? 'Cancel' : 'Stop'}</span>
            </button>
          ) : (
            <button
              className="jam-main"
              onClick={() => void start('record')}
              aria-label={take ? 'New take' : 'Record'}
              title={take ? 'New take' : 'Record'}
            >
              <i />
              <span>{take ? 'New take' : 'Record'}</span>
            </button>
          )}
        </div>
      </section>
      {message && (
        <p className="jam-message" role="status">
          {message}
        </p>
      )}
      {input === 'mic' && (
        <p className="jam-message">
          Use MIDI or the onscreen keys for recording. <button onClick={onInput}>Change input</button>
        </p>
      )}
      <div className="jam-body" ref={body}>
        {mode !== 'Blank' && (
          <aside className="pg jam-wheel">
            <Wheel
              pitches={pitches}
              root={guided ? (shape?.root ?? -1) : -1}
              spelling={guided && shape ? shape.spellings : pitches.map(label)}
              fifths={fifths}
              fold={() => setFifths(!fifths)}
              onPitch={tap}
              sounding={heard}
              veil={false}
              mode={guided ? 'Improv' : 'Shapes'}
              clues={[]}
            />
          </aside>
        )}
        <section className="jam-page">
          {guided && (
            <div className="jam-guide">
              <div className="jam-title">
                <h2>{shape?.symbol || 'Free play'}</h2>
                <span>{shape?.spellings.join(' · ')}</span>
              </div>
              {guide.length > 1 && (
                <div className="jam-line" ref={sequence} aria-label="Chord sequence">
                  {guide.map((s, i) => (
                    <button
                      key={i}
                      aria-pressed={i === step}
                      aria-disabled={busy}
                      onClick={() => {
                        if (!busy) setAt(i)
                      }}
                    >
                      <Silhouette chord={s} fifths={fifths} />
                      {s.symbol}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {mode !== 'Shapes' && (
            <TakeView
              notes={recording ? [...notes] : notes}
              elapsed={elapsed}
              bpm={recording ? bpm : (take?.bpm ?? bpm)}
              recording={recording || run === 'replay'}
            />
          )}
          {!busy && takes.length > 0 && (
            <div className="jam-library">
              {!!takes.length && (
                <select
                  aria-label="Local takes"
                  disabled={busy}
                  value={selected}
                  onChange={(e) => selectTake(+e.target.value)}
                >
                  <option value="-1">Blank take</option>
                  {takes.map((t, i) => (
                    <option value={i} key={t.date}>
                      {new Date(t.date).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}{' '}
                      · {stamp(t.elapsed)}
                    </option>
                  ))}
                </select>
              )}
              {take && !busy && (
                <>
                  <button onClick={() => void start('replay')} aria-label="Replay" title="Replay">
                    <Glyph name="play" />
                    <span>Replay</span>
                  </button>
                  <button
                    aria-label="Export MIDI"
                    title="Export MIDI"
                    onClick={() =>
                      void exportMidi(take).catch((err) => {
                        if (err.name !== 'AbortError') setMessage('Could not export this take.')
                      })
                    }
                  >
                    <Glyph name="share" />
                    <span>Export MIDI</span>
                  </button>
                  <button
                    aria-label="Delete take"
                    onClick={() => {
                      if (confirm('Delete this take from this device?')) {
                        store(takes.filter((t) => t !== take))
                        selectTake(-1)
                      }
                    }}
                  >
                    <Glyph name="erase" />
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      </div>
      <div className="jam-piano">
        <PianoView
          mode="guided"
          tonic={null}
          clef="treble"
          rhythm={mixControls}
          centerMidi={guided ? center : 60}
          minMidi={21}
          maxMidi={108}
          targetNotes={guided ? pitches : []}
          chordTonePitchClasses={[]}
          currentScalePitchClasses={[]}
          currentScaleGuideLabels={{}}
          nextScalePitchClasses={[]}
          nextScaleGuideLabels={{}}
          activeNotes={new Set(heard)}
          highlightColor="var(--pg-strong)"
          onNoteOn={onNoteOn}
          onNoteOff={onNoteOff}
          freePlay
        />
      </div>
    </main>
  )
}
