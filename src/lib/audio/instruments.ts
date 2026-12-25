import { Midi } from 'tonal';
import type { InputNode, Unit } from 'tone';
import { readAudio } from './audioBuffers';
import { resumePlayback } from './audioSession';
import { loadTone } from './toneLoader';

export type InstrumentId = 'upright' | 'grand' | 'epiano' | 'synth';

export interface InstrumentInfo {
  id: InstrumentId;
  label: string;
  description: string;
}

export const INSTRUMENTS: ReadonlyArray<InstrumentInfo> = [
  {
    id: 'upright',
    label: 'Upright',
    description: 'Warm acoustic upright piano',
  },
  {
    id: 'grand',
    label: 'Grand',
    description: 'Concert grand piano',
  },
  {
    id: 'epiano',
    label: 'E-Piano',
    description: 'Rhodes-style electric piano',
  },
  {
    id: 'synth',
    label: 'Synth',
    description: 'Built-in synth (no download)',
  },
];

export const DEFAULT_INSTRUMENT: InstrumentId = 'upright';

/** Map a 0..1 volume setting to decibels for Tone.Volume nodes (0 is inaudible, 1 is unity). */
export function volumeToDb(volume: number): number {
  if (!Number.isFinite(volume) || volume <= 0) {
    return -Infinity;
  }
  return 20 * Math.log10(Math.min(1, volume));
}

/**
 * Sample coverage per instrument: one MP3 every 3 semitones named by MIDI note
 * number under `public/sounds/<id>/`. These ranges must stay in sync with
 * scripts/build-sounds.mjs, which renders the assets.
 */
const SAMPLE_SPECS: { [id in Exclude<InstrumentId, 'synth'>]: { lowMidi: number; highMidi: number; release: number } } = {
  upright: { lowMidi: 21, highMidi: 108, release: 1.2 },
  grand: { lowMidi: 21, highMidi: 108, release: 1.2 },
  epiano: { lowMidi: 30, highMidi: 96, release: 0.8 },
};

/**
 * MIDI note numbers backed by sample files for an instrument (empty for synth).
 */
export function sampleNotes(id: InstrumentId): number[] {
  const spec = SAMPLE_SPECS[id as Exclude<InstrumentId, 'synth'>];
  if (!spec) {
    return [];
  }
  const notes: number[] = [];
  for (let midi = spec.lowMidi; midi <= spec.highMidi; midi += 3) {
    notes.push(midi);
  }
  return notes;
}

export interface InstrumentPlayer {
  readonly id: InstrumentId;
  /** Resolves when the instrument can play samples (or the synth voice, for synth). */
  readonly loaded: Promise<void>;
  /** velocity: 0..1, time: Tone time (defaults to now). */
  noteOn(midi: number, velocity?: number, time?: number): void;
  noteOff(midi: number, time?: number): void;
  /** While sustain is on, noteOff defers the release until sustain turns off (MIDI CC64). */
  setSustain(on: boolean): void;
  releaseAll(): void;
  setVolume(db: number): void;
  dispose(): void;
}

const SYNTH_OPTIONS = {
  oscillator: { type: 'triangle' },
  envelope: { attack: 0.01, decay: 0.4, sustain: 0.12, release: 0.9 },
} as const;

const DEFAULT_VELOCITY = 0.7;

type Voice = import('tone').PolySynth<import('tone').Synth> | import('tone').Sampler;

function noteName(midi: number): string {
  return Midi.midiToNoteName(midi, { sharps: true }) ?? 'C4';
}

class ToneInstrument implements InstrumentPlayer {
  readonly id: InstrumentId;
  readonly loaded: Promise<void>;
  private readonly baseUrl: string;
  private out?: import('tone').Volume;
  private audio?: AudioContext;
  private voice?: Voice;
  private sampler?: import('tone').Sampler;
  private volumeDb = 0;
  private disposed = false;
  private sustainOn = false;
  private sustained = new Set<number>();
  private ready = new Set<number>();
  private loading = new Set<number>();
  private pending = new Map<number, { velocity: number; time?: number }>();

  constructor(id: InstrumentId, opts: { baseUrl: string; destination?: InputNode }) {
    this.id = id;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.loaded = this.init(opts.destination);
    // Warming is speculative. A device without Web Audio must still mount.
    void this.loaded.catch(() => {});
  }

  private async init(destination?: InputNode): Promise<void> {
    const Tone = await loadTone();
    if (this.disposed) return;
    this.audio = Tone.getContext().rawContext as AudioContext;
    this.out = new Tone.Volume(this.volumeDb);
    if (destination) this.out.connect(destination);
    else this.out.toDestination();

    if (this.id === 'synth') {
      this.voice = new Tone.PolySynth(Tone.Synth, SYNTH_OPTIONS).connect(this.out);
      this.flushPending();
      return;
    }

    // Only decoded buffers go into the sampler. Tone otherwise counts even
    // unfinished URLs when picking the nearest pitch, and one broken file
    // would prevent the entire instrument from becoming ready.
    this.sampler = new Tone.Sampler({ urls: {}, release: SAMPLE_SPECS[this.id].release }).connect(this.out);
    this.voice = this.sampler;
    const notes = sampleNotes(this.id).sort((a, b) => Math.abs(a - 60) - Math.abs(b - 60));
    await Promise.all(notes.map((midi) => this.loadSample(midi)));
  }

  private async loadSample(key: number): Promise<void> {
    if (!this.sampler || !this.audio || this.loading.has(key)) return;
    this.loading.add(key);
    try {
      const buffer = await readAudio(this.audio, `${this.baseUrl}/sounds/${this.id}/${key}.mp3`);
      if (this.disposed) return;
      this.sampler.add(key as Unit.MidiNote, buffer);
      this.ready.add(key);
    } catch {
      // A failed sample may be retried on the next attack. In the meantime
      // the sampler can pitch a nearby real note from this same instrument.
    } finally {
      this.loading.delete(key);
      this.flushPending();
    }
  }

  private sampleKey(midi: number): number {
    if (this.id === 'synth') return midi;
    const { lowMidi, highMidi } = SAMPLE_SPECS[this.id];
    return Math.max(lowMidi, Math.min(highMidi, Math.round(midi / 3) * 3));
  }

  private flushPending(): void {
    if (!this.voice || this.disposed) return;
    for (const [midi, attack] of this.pending) {
      const key = this.sampleKey(midi);
      if (this.sampler && !this.ready.has(key)) {
        if (this.loading.has(key) || ![...this.ready].some((note) => Math.abs(note - key) <= 6)) continue;
      }
      this.pending.delete(midi);
      this.voice.triggerAttack(noteName(midi), attack.time, attack.velocity);
    }
  }

  noteOn(midi: number, velocity: number = DEFAULT_VELOCITY, time?: number): void {
    if (this.disposed) return;
    // Native MIDI and scheduled previews don't necessarily have a DOM gesture.
    if (this.audio && this.audio.state !== 'running') void resumePlayback(this.audio).catch(() => {});
    this.sustained.delete(midi);
    this.pending.set(midi, { velocity, time });
    const key = this.sampleKey(midi);
    if (this.sampler && !this.ready.has(key)) void this.loadSample(key);
    this.flushPending();
  }

  noteOff(midi: number, time?: number): void {
    if (this.sustainOn) {
      this.sustained.add(midi);
      return;
    }
    // Do not play a stale key after it has been lifted during loading.
    this.pending.delete(midi);
    this.voice?.triggerRelease(noteName(midi), time);
  }

  setSustain(on: boolean): void {
    this.sustainOn = on;
    if (on) return;
    for (const midi of this.sustained) this.noteOff(midi);
    this.sustained.clear();
  }

  releaseAll(): void {
    this.pending.clear();
    this.sustained.clear();
    this.voice?.releaseAll();
  }

  setVolume(db: number): void {
    this.volumeDb = db;
    if (this.out) this.out.volume.value = db;
  }

  dispose(): void {
    this.disposed = true;
    this.pending.clear();
    this.sustained.clear();
    this.voice?.dispose();
    this.voice = undefined;
    this.sampler = undefined;
    this.out?.dispose();
    this.out = undefined;
  }
}

/** Create the selected instrument and start warming its samples immediately. */
export function createInstrument(
  id: InstrumentId,
  opts: { baseUrl: string; destination?: InputNode },
): InstrumentPlayer {
  return new ToneInstrument(id, opts);
}
