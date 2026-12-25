import { bindPianoInput } from '../../lib/keyboard/pianoInput'
import { useImperativeHandle, useLayoutEffect, type Ref } from 'react'
import type { Guide, LivePort } from '../../lib/improv/guide'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { birds } from './marks'
import { Brand, Icon } from './Art'
import { Silhouette, Wheel } from './Wheel'
import {
  anchor,
  changes,
  degreeLabel,
  heldBeats,
  intervalName,
  intervals,
  label,
  names,
  natural,
  patterns,
  pc,
  phrase,
  qualities,
  question,
  rootChord,
  type Chord,
} from './music'
import { Daily } from './Daily'
import { useDaily } from './useDaily'
import { octaveForSpellingAtMidi } from '../../lib/theory/noteUtils'
import * as piano from './piano'

const modes = ['Notes', 'Chords', 'Phrases', 'Recall'] as const
type Mode = (typeof modes)[number]
const tabs = ['notes', 'chords', 'phrases', 'recall'] as const

type KeyInput = {
  onNoteOn?: (midi: number, velocity: number) => void
  onNoteOff?: (midi: number) => void
}

function Keybed({
  notes,
  sounding,
  hit,
  onNoteOn,
  onNoteOff,
  spellings,
}: KeyInput & {
  notes: number[]
  sounding: number[]
  hit: (n: number) => void
  spellings: string[]
}) {
  const stage = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!stage.current || !onNoteOn || !onNoteOff) return
    // Interactive keys share Practice's sampler. Independent preview buttons
    // and the standalone study still get their short, self-contained audition.
    return bindPianoInput(stage.current, { onNoteOn, onNoteOff, onPressedChange: () => {} })
  }, [onNoteOn, onNoteOff])
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 635px)').matches)
  useEffect(() => {
    const m = matchMedia('(max-width: 635px)')
    function resize() {
      setCompact(m.matches)
    }
    m.addEventListener('change', resize)
    return () => m.removeEventListener('change', resize)
  }, [])
  const range = Array.from({ length: compact ? 12 : 27 }, (_, i) => i + (compact ? 60 : 53))
  const count = range.filter(natural).length
  const same = (a: number, b: number) => (compact ? pc(a) === pc(b) : a === b)
  return (
    <div ref={stage} className="pg-keys" role="group" aria-label="Piano keyboard">
      {range.map((n, i) => {
        const white = natural(n)
        const x = range.slice(0, i).filter(natural).length
        const index = notes.findIndex((m) => same(n, m))
        const down = sounding.some((m) => same(m, n))
        const spelling = spellings[index] ?? label(n)
        const midi = n
        return (
          <button
            type="button"
            key={n}
            className={white ? 'pg-white' : 'pg-black'}
            data-midi={midi}
            data-on={index >= 0}
            data-playing={down}
            style={{
              left: ((x - (white ? 0 : 0.31)) * 100) / count + '%',
              width: ((white ? 1 : 0.62) * 100) / count + '%',
            }}
            onClick={(event) => {
              // Keyboard and assistive activations have no pointerdown.
              if (!onNoteOn || !onNoteOff || event.detail === 0) hit(midi)
            }}
            aria-label={
              'Play ' +
              spelling +
              ' ' +
              octaveForSpellingAtMidi(spelling.replaceAll('♭', 'b').replaceAll('♯', '#'), midi)
            }
          >
            {index >= 0 || down || pc(n) === 0 ? (
              <span className={spelling.length > 2 ? 'pg-double' : undefined}>{spelling}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

function Score({
  line,
  at,
  choose,
  fifths,
}: {
  line: Chord[]
  at: number
  choose: (i: number) => void
  fifths: boolean
}) {
  const notes = line.flatMap((c) => c.notes)
  const min = Math.min(...notes),
    max = Math.max(...notes)
  const x = (i: number) => (100 * (i + 0.5)) / line.length
  const y = (n: number) => 92 - (80 * (n - min)) / Math.max(1, max - min)
  return (
    <div className="pg-score" role="group" aria-label="Chords over time">
      {line.map((chord, i) => (
        <button type="button" key={i} aria-pressed={i === at} onClick={() => choose(i)}>
          <span>
            <Silhouette chord={chord} fifths={fifths} />
            {chord.symbol}
          </span>
          <small>{'numeral' in chord ? String(chord.numeral) : i + 1}</small>
        </button>
      ))}
      <svg aria-hidden="true" viewBox="0 0 100 105" preserveAspectRatio="none">
        {line.slice(1).map((c, i) =>
          changes(line[i].notes, c.notes).map(({ start, end }, j) => {
            if (start === undefined) return null
            const shared = start === end
            return (
              <path
                key={i + '-' + j}
                fill="none"
                vectorEffect="non-scaling-stroke"
                d={'M' + x(i) + ' ' + y(start) + 'L' + x(i + 1) + ' ' + y(end)}
                stroke={shared ? 'var(--pg-strong)' : 'var(--pg-soft)'}
                strokeWidth={shared ? 2.6 : 1.4}
                strokeDasharray={shared ? undefined : '4 3'}
              />
            )
          }),
        )}
      </svg>
      {line.map((c, i) =>
        c.notes.map((n) => (
          <i
            aria-hidden="true"
            key={i + '-' + n}
            data-now={i === at}
            style={{ left: x(i) + '%', top: 12 + y(n) * 0.73 + 'px' }}
          />
        )),
      )}
    </div>
  )
}

function Select({
  label: aria,
  value,
  items,
  change,
}: {
  label: string
  value: number
  items: string[]
  change: (i: number) => void
}) {
  return (
    <label className="pg-select">
      <select aria-label={aria} value={value} onChange={(e) => change(Number(e.target.value))}>
        {items.map((name, i) => (
          <option key={i} value={i}>
            {name}
          </option>
        ))}
      </select>
      <Icon name="down" />
    </label>
  )
}

type StudioProps = KeyInput & {
  skin?: number
  draft?: Chord[]
  onDraft?: (line: Chord[]) => void
  practice?: () => void
  port?: Ref<LivePort>
  improv?: (line: Guide[]) => void
  showBirds?: () => void
}
export function Studio({ skin, draft, onDraft, practice, port, improv, showBirds, onNoteOn, onNoteOff }: StudioProps = {}) {
  const [played, setPlayed] = useState<number[]>([])
  const [bird, setBird] = useState(0)
  const [mode, setMode] = useState<Mode>('Chords')
  const [key, setKey] = useState(0)
  const [dominantOf, setDominantOf] = useState<number>()
  const [quality, setQuality] = useState(4)
  const [distance, setDistance] = useState(7)
  const [fifths, setFifths] = useState(true)
  const [pattern, setPattern] = useState(0)
  const [localPhrase, setLocalPhrase] = useState<Chord[]>([])
  const custom = draft ?? localPhrase
  const setCustom = onDraft ?? setLocalPhrase
  const [at, setAt] = useState(0)
  const [riff, setRiff] = useState(false)
  const [repeat, setRepeat] = useState(false)
  const [task, setTask] = useState(0)
  const [guess, setGuess] = useState<number | null>(null)
  const [sounding, setSounding] = useState<number[]>([])
  const [running, setRunning] = useState(false)
  const [muted, setMuted] = useState(false)
  const daily = useDaily()
  const [dailyPlaying, setDailyPlaying] = useState(false)
  const [replay, setReplay] = useState<number | null>(null)
  const foldStep = daily.step === 4 ? (replay ?? 4) : daily.step
  const generation = useRef(0)
  const timers = useRef<number[]>([])
  const looping = useRef(false)
  const isCustom = pattern === patterns.length && custom.length > 0
  const line = isCustom ? custom : phrase(key, pattern % patterns.length)
  const selected = rootChord(key, qualities[quality].symbol, dominantOf)
  const chord = mode === 'Phrases' ? line[at] : selected
  const quiz = question(key, task)
  const solved = guess === quiz.answer
  const waiting = foldStep === 3 && mode === 'Recall' && key === daily.home && task === 0 && !solved
  const preview =
    mode === 'Notes'
      ? distance
        ? [anchor(key), anchor(key) + distance]
        : [anchor(key)]
      : mode === 'Recall'
        ? solved
          ? [anchor(quiz.answer)]
          : []
        : chord.notes
  const labels =
    mode === 'Notes'
      ? preview.map((n) => intervalName(key, pc(n - key)))
      : mode === 'Recall'
        ? solved
          ? [quiz.spelling]
          : []
        : chord.spellings
  const final = !repeat && at === line.length - 1
  const next = line[(at + 1) % line.length]
  const held = chord.notes.filter((n) => next.notes.includes(n))
  const mark = birds[skin ?? bird]

  useEffect(() => {
    const token = generation,
      queue = timers
    return () => {
      token.current++
      queue.current.forEach(clearTimeout)
      piano.silence()
    }
  }, [])

  function stop() {
    generation.current++
    timers.current.forEach(clearTimeout)
    timers.current = []
    piano.silence()
    setRunning(false)
    setDailyPlaying(false)
    setSounding([])
  }
  function later(action: () => void, ms: number) {
    const id = window.setTimeout(() => {
      timers.current = timers.current.filter((t) => t !== id)
      action()
    }, ms)
    timers.current.push(id)
  }
  async function perform(
    groups: number[][],
    kind: 'preview' | 'single' | 'sequence' | 'hint' = 'preview',
    roll = false,
    dailyStep?: number,
  ) {
    stop()
    const token = generation.current
    if (kind === 'preview' || kind === 'sequence') setRunning(true)
    if (dailyStep !== undefined) setDailyPlaying(true)
    try {
      await piano.prepare()
      setMuted(false)
    } catch {
      setMuted(true)
    }
    if (token !== generation.current) return
    const duration = kind === 'sequence' ? 1480 : kind === 'single' ? 600 : 1400
    function beat(i: number) {
      if (kind === 'sequence') setAt(i)
      const group = groups[i]
      const order = roll && i % 2 ? group.slice().reverse() : group
      if (roll) {
        const step = kind === 'preview' && group.length === 2 ? 490 : 225
        order.forEach((n, j) => {
          piano.play(n, 0.88, (j * step) / 1000)
          later(() => setSounding([n]), j * step)
        })
      } else {
        if (kind !== 'hint') setSounding(group)
        group.forEach((n) => {
          const beats = heldBeats(groups, i, n)
          if (beats) piano.play(n, (beats * duration) / 1000)
        })
      }
      later(() => {
        if (i + 1 < groups.length) beat(i + 1)
        else if (kind === 'sequence' && looping.current) beat(0)
        else {
          setSounding([])
          setRunning(false)
          setDailyPlaying(false)
          if (dailyStep !== undefined) {
            daily.finish(dailyStep)
            setReplay(daily.step === 4 ? dailyStep : null)
          }
        }
      }, duration)
    }
    beat(0)
  }
  function setCenter(n: number) {
    stop()
    setDominantOf(undefined)
    setKey(n)
    setAt(0)
    setGuess(null)
  }
  function switchMode(to: Mode) {
    stop()
    setDominantOf(undefined)
    setMode(to)
    setAt(0)
    setGuess(null)
  }
  function hit(n: number, silent = false) {
    const pitch = pc(n)
    if (mode === 'Notes') setDistance(pc(n - key))
    if (mode === 'Recall' && !solved) {
      setGuess(pitch)
      if (waiting && pitch === quiz.answer) {
        daily.finish(4)
        setReplay(null)
      }
    }
    if (!silent) {
      practice?.()
      void perform([[n]], 'single')
    }
  }
  useImperativeHandle(port, () => ({
    receive(m) {
      if (m.type === 'note_on') {
        setPlayed((p) => [...new Set([...p, m.noteNumber])])
        if (mode === 'Recall' || mode === 'Notes') hit(m.noteNumber, true)
      } else if (m.type === 'note_off') setPlayed((p) => p.filter((n) => n !== m.noteNumber))
    },
    panic() {
      setPlayed([])
    },
  }))
  function choosePitch(n: number) {
    if (mode === 'Chords') {
      practice?.()
      setDominantOf(undefined)
      setKey(n)
      void perform([rootChord(n, qualities[quality].symbol).notes], 'single')
    } else if (mode === 'Notes') hit(anchor(key) + pc(n - key))
    else hit(preview.find((note) => pc(note) === n) ?? anchor(n))
  }
  function add() {
    if (custom.length >= 4) return
    stop()
    setCustom([...custom, selected])
    setPattern(patterns.length)
  }
  function dailyFold() {
    const home = daily.home
    const dominant = pc(home + 7)
    stop()
    setGuess(null)
    setAt(0)
    setDominantOf(undefined)
    setKey(home)
    if (foldStep === 0 || foldStep === 4) {
      setMode('Notes')
      setDistance(7)
      void perform([[anchor(home), anchor(home) + 7]], 'preview', true, 1)
    } else if (foldStep === 1) {
      setMode('Chords')
      setDominantOf(home)
      setKey(dominant)
      setQuality(4)
      void perform([rootChord(dominant, '7').notes], 'preview', true, 2)
    } else if (foldStep === 2) {
      setMode('Phrases')
      setPattern(0)
      setRiff(false)
      looping.current = false
      setRepeat(false)
      void perform(
        phrase(home, 0).map((c) => c.notes),
        'sequence',
        false,
        3,
      )
    } else {
      setMode('Recall')
      setTask(0)
    }
  }
  function exercise() {
    if (running) {
      stop()
      return
    }
    if (mode === 'Phrases')
      void perform(
        line.map((c) => c.notes),
        'sequence',
        riff,
      )
    else void perform([preview], 'preview', mode === 'Notes')
  }
  function chooseStep(i: number) {
    setAt(i)
    void perform([line[i].notes], 'single')
  }
  const ink = {
    '--pg-strong': mark.color,
    '--pg-deep': mark.deep,
    '--pg-light': mark.light,
    '--pg-sky': mark.sky,
    '--pg-sun': mark.sun,
  } as CSSProperties
  return (
    <div className="pg" style={skin === undefined ? ink : undefined}>
      <Brand bird={skin ?? bird} choose={setBird} showBirds={showBirds} />
      <section aria-label="Practice" className="pg-studio">
        <div className="pg-top">
          <nav aria-label="Practice level">
            {modes.map((m, i) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => switchMode(m)}>
                <Icon name={tabs[i]} />
                {m}
              </button>
            ))}
          </nav>
          {mode === 'Phrases' && isCustom ? (
            <button
              className="pg-clear"
              onClick={() => {
                stop()
                setPattern(0)
                setAt(0)
                setCustom([])
              }}
            >
              Clear phrase
            </button>
          ) : (
            <Select
              value={key}
              label="Key center"
              items={names.map(
                (_, n) =>
                  'Key ' + (n === key && dominantOf !== undefined ? intervalName(dominantOf, 7) : label(n)),
              )}
              change={setCenter}
            />
          )}
        </div>
        <div className="pg-work">
          <Wheel
            pitches={preview}
            spelling={labels}
            root={mode === 'Phrases' ? chord.root : key}
            clues={task === 0 ? [key, pc(key + 2), pc(key + 9)] : [key]}
            fifths={fifths}
            onPitch={choosePitch}
            fold={() => setFifths(!fifths)}
            sounding={[...sounding, ...played]}
            mode={mode}
            veil={mode === 'Recall' && !solved}
          />
          <div className="pg-lesson">
            {mode === 'Notes' && (
              <>
                <Select
                  label="Interval"
                  items={intervals}
                  value={distance}
                  change={(n) => {
                    setDistance(n)
                    void perform([[anchor(key), anchor(key) + n]], 'preview', true)
                  }}
                />
                <h2>
                  {label(key)} <em>→</em> {intervalName(key, distance)}
                </h2>
                <p className="pg-caption">
                  {distance} half {distance === 1 ? 'step' : 'steps'} ·{' '}
                  {distance
                    ? pc(distance * 7) + ' clockwise ' + (distance === 7 ? 'fifth' : 'fifths')
                    : 'same pitch'}
                </p>
                <p>
                  Tap any note on the circle. Switch orders and listen again. The distance on the keyboard
                  stays the same.
                </p>
              </>
            )}
            {mode === 'Chords' && (
              <>
                <div className="pg-shapes" role="group" aria-label="Chord quality">
                  {qualities.map((q, i) => {
                    const option = rootChord(key, q.symbol)
                    return (
                      <button
                        key={q.symbol}
                        aria-label={q.name}
                        aria-pressed={i === quality}
                        onClick={() => {
                          setQuality(i)
                          void perform([option.notes], 'single')
                        }}
                      >
                        <Silhouette chord={option} fifths={fifths} />
                        <span>{q.symbol || 'maj'}</span>
                      </button>
                    )
                  })}
                </div>
                <div className="pg-chord-name" aria-live="polite">
                  <h2>{chord.symbol}</h2>
                  <span>{chord.quality.name}</span>
                </div>
                <div className="pg-tones">
                  {chord.notes.map((n, i) => (
                    <button
                      key={n}
                      onClick={() => hit(n)}
                      data-playing={sounding.includes(n)}
                      aria-label={'Hear ' + labels[i]}
                    >
                      <b>{labels[i]}</b>
                      <small>{degreeLabel(chord.quality.symbol, pc(n - key))}</small>
                    </button>
                  ))}
                </div>
                <p>{chord.quality.hint}</p>
              </>
            )}
            {mode === 'Phrases' && (
              <>
                <Select
                  label="Progression"
                  items={[...patterns.map((p) => p.title), ...(custom.length ? ['My phrase'] : [])]}
                  value={pattern}
                  change={(n) => {
                    stop()
                    setPattern(n)
                    setAt(0)
                  }}
                />
                <h2>
                  {chord.symbol}{' '}
                  {!final && line.length > 1 && (
                    <>
                      <em>→</em> {next.symbol}
                    </>
                  )}
                </h2>
                <p className="pg-caption">
                  {line.length === 1
                    ? 'Add a second chord in Chords'
                    : final
                      ? 'End of phrase'
                      : held.length
                        ? (riff ? 'Shared ' : 'Hold ') +
                          held.map((n) => chord.spellings[chord.notes.indexOf(n)]).join(' · ')
                        : 'All voices move'}
                </p>
                <p>
                  {isCustom
                    ? 'Choose a chord below to hear it. Return to Chords to add another.'
                    : patterns[pattern].hint}
                </p>
              </>
            )}
            {mode === 'Recall' && (
              <>
                <Select
                  label="Memory game"
                  items={[0, 1, 2, 3, 4].map((n) => question(key, n).title)}
                  value={task}
                  change={(n) => {
                    stop()
                    setTask(n)
                    setGuess(null)
                  }}
                />
                <h2 className="pg-question">{quiz.prompt}</h2>
                <p>{quiz.hint}</p>
                <div className="pg-feedback" aria-live="polite">
                  {solved ? (
                    <>
                      <b>{quiz.spelling} is right.</b> {quiz.why}
                    </>
                  ) : guess === null ? (
                    'Tap a position on the circle or play a key.'
                  ) : (
                    label(guess) + ' is a different note. Try again.'
                  )}
                </div>
              </>
            )}
            <div className="pg-actions">
              {mode !== 'Recall' && (
                <button type="button" className="pg-main" onClick={exercise}>
                  <Icon name={running ? 'stop' : 'play'} />
                  {running
                    ? 'Stop'
                    : mode === 'Phrases'
                      ? 'Play phrase'
                      : mode === 'Chords'
                        ? 'Play chord'
                        : distance
                          ? 'Play pair'
                          : 'Play note'}
                </button>
              )}
              {mode === 'Chords' && (
                <button type="button" onClick={() => void perform([preview], 'preview', true)}>
                  <Icon name="notes" />
                  Roll
                </button>
              )}
              {mode === 'Phrases' && (
                <>
                  <button
                    type="button"
                    aria-pressed={riff}
                    onClick={() => {
                      stop()
                      setRiff(!riff)
                    }}
                  >
                    <Icon name="shuffle" />
                    Riff
                  </button>
                  <button
                    type="button"
                    aria-label="Loop phrase"
                    aria-pressed={repeat}
                    onClick={() => {
                      looping.current = !repeat
                      setRepeat(!repeat)
                    }}
                  >
                    <Icon name="again" />
                  </button>
                </>
              )}
              {mode === 'Recall' &&
                (solved ? (
                  <button className="pg-main" onClick={() => setCenter(pc(key + 5))}>
                    Next key
                    <Icon name="next" />
                  </button>
                ) : (
                  <button onClick={() => void perform([[anchor(quiz.answer)]], 'hint')}>
                    <Icon name="volume" />
                    Hear a hint
                  </button>
                ))}
            </div>
            {mode === 'Chords' && (
              <div className="pg-build">
                {custom.length < 4 && (
                  <button onClick={add}>
                    <Icon name="plus" />
                    Add to phrase
                  </button>
                )}
                {!!custom.length && (
                  <button
                    onClick={() => {
                      setPattern(patterns.length)
                      switchMode('Phrases')
                    }}
                  >
                    Open {custom.length}/4 <Icon name="next" />
                  </button>
                )}
              </div>
            )}
            {mode === 'Phrases' && isCustom && custom.length > 1 && (
              <div className="pg-build">
                <button
                  onClick={() => {
                    stop()
                    setAt(0)
                    setCustom(custom.filter((_, i) => i !== at))
                  }}
                >
                  Remove {chord.symbol}
                </button>
              </div>
            )}
            {improv && mode !== 'Recall' && (
              <button
                className="to-improv"
                onClick={() => {
                  stop()
                  improv(
                    mode === 'Phrases'
                      ? line
                      : mode === 'Notes'
                        ? [{ notes: preview, root: key, spellings: labels, symbol: intervals[distance] }]
                        : [chord],
                  )
                }}
              >
                Improvise with this {mode === 'Phrases' ? 'phrase' : mode === 'Notes' ? 'interval' : 'chord'}{' '}
                →
              </button>
            )}
            {muted && <p role="status">Audio unavailable here. Open the offline study to play.</p>}
          </div>
        </div>
        {mode === 'Phrases' && <Score line={line} at={at} choose={chooseStep} fifths={fifths} />}
        <Keybed onNoteOn={onNoteOn} onNoteOff={onNoteOff} notes={preview} hit={hit} sounding={[...sounding, ...played]} spellings={labels} />
        <div className="pg-footer">
          <i aria-hidden="true" />
          {mode === 'Recall'
            ? 'Name it, then play it.'
            : mode === 'Phrases'
              ? 'Solid lines hold a key. Dashed lines change pitch.'
              : mode === 'Notes'
                ? 'Six notes stay fixed. The other six swap with their opposites.'
                : 'Tap the circle to move the shape to another root.'}
        </div>
        <Daily
          home={daily.home}
          step={foldStep}
          advance={dailyFold}
          waiting={waiting}
          playing={dailyPlaying}
          bird={mark.image}
        />
      </section>
    </div>
  )
}
