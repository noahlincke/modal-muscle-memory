import { Glyph } from './Glyph'
import { useEffect, useRef, useState } from 'react'
import { grooves } from '../lib/grooves'
import { Band } from '../lib/improv/sound'

// Use only the percussion stem under exercises. The same arrangements in
// Improv include their own chords and bass, fixed at their recorded tempo.
export function PracticeRhythm({ tempo }: { tempo: number }) {
  const [band] = useState(() => new Band())
  const [track, setTrack] = useState(-1)
  const [error, setError] = useState(false)
  const request = useRef(0)
  useEffect(() => {
    const stop = () => {
      request.current++
      band.stop()
      setTrack(-1)
    }
    const onHidden = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      band.stop()
    }
  }, [band])
  useEffect(() => {
    band.tempo(tempo)
  }, [band, tempo])
  async function select(i: number) {
    const token = ++request.current
    band.stop()
    setTrack(i)
    setError(false)
    if (i < 0) return
    const g = grooves[i]
    try {
      await band.start({ ...g, file: g.file.replace('.wav', '-drums.wav') }, 0.4, [], tempo)
    } catch {
      if (token === request.current) {
        setError(true)
        setTrack(-1)
      }
    }
  }
  return (
    <div className="practice-rhythm" onClick={(e) => e.stopPropagation()}>
      <label className="rhythm-track">
        <Glyph name="drum" />
        <span>{error ? 'Retry' : track < 0 ? 'Drums' : grooves[track].title + ' · ' + tempo}</span>
        <Glyph name="down" />
        <select aria-label="Drum accompaniment" value={track} onChange={(e) => void select(+e.target.value)}>
          <option value={-1}>{error ? 'Try drums again' : '+ Drums'}</option>
          {grooves.map((g, i) => (
            <option key={g.file} value={i}>
              {g.title} · {tempo} bpm
            </option>
          ))}
        </select>
      </label>
      {track >= 0 && (
        <button aria-label="Stop drums" onClick={() => void select(-1)}>
          <Glyph name="stop" />
        </button>
      )}
    </div>
  )
}
