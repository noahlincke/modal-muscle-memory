import { readUpright } from '../../lib/audio/audioBuffers'
import { playbackContext, resumePlayback, startPlayback } from '../../lib/audio/audioSession'

// Optional embedded, CC0 FreePats upright samples for the offline design lab.
// Inside the app, the same upright is served from the local resource bundle.
declare const PIANOGAMI_UPRIGHT: Record<string, string> | undefined
const samples = typeof PIANOGAMI_UPRIGHT === 'undefined' ? {} : PIANOGAMI_UPRIGHT
let context: AudioContext | undefined
const cache = new Map<number, AudioBuffer>()
const sounding = new Set<AudioBufferSourceNode>()

export function silence() {
  sounding.forEach((node) => node.stop())
  sounding.clear()
}

export async function prepare() {
  context = undefined
  const audio = playbackContext()
  const load = async (note: number) => {
    if (cache.has(note)) return
    const data = samples[note]
    const decoded = data
      ? await audio.decodeAudioData(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer)
      : await readUpright(audio, note)
    cache.set(note, decoded)
  }
  // A missing file should not mute the other real samples. Retry missing
  // notes on the next gesture and let Studio show its mute hint if all fail.
  await startPlayback(audio, Promise.allSettled([54, 60, 66, 72, 78].map(load)))
  if (!cache.size) throw new Error('Upright samples unavailable')
  context = audio
}

export function play(midi: number, duration = 1.3, delay = 0) {
  const audio = context
  if (!audio || audio.state === 'closed' || !cache.size) return
  if (audio.state !== 'running') void resumePlayback(audio).catch(() => {})
  const start = audio.currentTime + delay
  const sample = [...cache.keys()].sort((a, b) => Math.abs(a - midi) - Math.abs(b - midi))[0]
  const node = audio.createBufferSource()
  node.buffer = cache.get(sample)!
  node.playbackRate.value = Math.pow(2, (midi - sample) / 12)
  const gain = audio.createGain()
  gain.gain.setValueAtTime(0, start)
  gain.gain.linearRampToValueAtTime(0.44, start + 0.006)
  gain.gain.exponentialRampToValueAtTime(0.44 * 0.55, start + duration * 0.65)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration + 0.14)
  node.connect(gain).connect(audio.destination)
  node.start(start)
  node.stop(start + duration + 0.16)
  sounding.add(node)
  node.onended = () => {
    sounding.delete(node)
    node.disconnect()
    gain.disconnect()
  }
}
