import { readAudio, readUpright } from '../audio/audioBuffers'
import { playbackContext, startPlayback } from '../audio/audioSession'
import type { TakeNote } from '../../components/TakeView'
type Backing = { file: string; bpm: number; chords: string[] }
function nearest(midi: number) {
  return Math.max(21, Math.min(108, Math.round(midi / 3) * 3))
}

// Playback uses its own bus. It never goes back through the note input,
// so following the guide or replaying a take cannot score an exercise.
export class Band {
  private context?: AudioContext
  private sources = new Set<AudioBufferSourceNode>()
  private bus?: GainNode
  private epoch = 0
  private startTime = 0
  private timer?: number
  private rhythm?: { source: AudioBufferSourceNode; bpm: number }
  tempo(bpm: number) {
    if (this.rhythm) this.rhythm.source.playbackRate.value = bpm / this.rhythm.bpm
  }
  get elapsed() {
    return Math.max(0, (this.context?.currentTime ?? 0) - this.startTime)
  }
  setVolume(volume: number) {
    if (this.bus && this.context) this.bus.gain.setTargetAtTime(volume, this.context.currentTime, 0.02)
  }
  stop() {
    this.epoch++
    this.rhythm = undefined
    clearInterval(this.timer)
    for (const s of this.sources) {
      s.stop()
      s.disconnect()
    }
    this.sources.clear()
    this.bus?.disconnect()
    this.bus = undefined
  }
  async start(groove: Backing | undefined, volume: number, notes: TakeNote[] = [], drumTempo?: number) {
    this.stop()
    const epoch = this.epoch
    const audio = playbackContext()
    this.context = audio
    const samples = new Map<number, AudioBuffer>()
    const [loop] = await Promise.all([
      groove ? readAudio(audio, import.meta.env.BASE_URL + groove.file) : undefined,
      startPlayback(audio),
      ...[...new Set(notes.map((n) => nearest(n.midi)))].map(async (key) => {
        samples.set(key, await readUpright(audio, key))
      }),
    ])
    if (epoch !== this.epoch) return false
    // Decoding a long backing track can span an iOS audio interruption.
    if (audio.state !== 'running') await startPlayback(audio)
    if (epoch !== this.epoch) return false
    this.startTime = audio.currentTime + 0.04
    if (loop && groove) {
      this.bus = audio.createGain()
      this.bus.gain.value = volume
      this.bus.connect(audio.destination)
      const source = audio.createBufferSource()
      source.buffer = loop
      if (drumTempo) {
        this.rhythm = { source, bpm: groove.bpm }
        this.tempo(drumTempo)
      }
      source.loop = true
      source.loopEnd = Math.min(loop.duration, (groove.chords.length * 240) / groove.bpm)
      source.connect(this.bus)
      source.start(this.startTime)
      this.sources.add(source)
    }
    let cursor = 0
    const schedule = () => {
      while (cursor < notes.length && notes[cursor].start < this.elapsed + 0.4) {
        const n = notes[cursor++],
          key = nearest(n.midi)
        const source = audio.createBufferSource(),
          gain = audio.createGain()
        source.buffer = samples.get(key)!
        source.playbackRate.value = 2 ** ((n.midi - key) / 12)
        const t = this.startTime + n.start
        const end = this.startTime + (n.end ?? n.start + 0.35)
        gain.gain.setValueAtTime(Math.max(0.04, n.velocity * 0.7), t)
        gain.gain.setTargetAtTime(0.0001, end, 0.04)
        source.connect(gain).connect(audio.destination)
        this.sources.add(source)
        source.onended = () => {
          this.sources.delete(source)
          source.disconnect()
          gain.disconnect()
        }
        source.start(t)
        source.stop(end + 0.2)
      }
      if (cursor >= notes.length) clearInterval(this.timer)
    }
    if (notes.length) {
      this.timer = window.setInterval(schedule, 90)
      schedule()
    }
    return true
  }
}
