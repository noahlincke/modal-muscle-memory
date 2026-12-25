import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInstrument,
  DEFAULT_INSTRUMENT,
  INSTRUMENTS,
  sampleNotes,
  type InstrumentId,
  type InstrumentPlayer,
} from './instruments';

interface VoiceCall {
  note: string;
  velocity?: number;
  time?: number;
}

interface SamplerRecord {
  connectedTo: unknown;
  notes: number[];
  release: number;
  attacks: VoiceCall[];
  releases: VoiceCall[];
  releaseAllCalls: number;
  disposed: boolean;
}

const toneState = vi.hoisted(() => {
  const state = {
    synth: {
      attacks: [] as Array<{ note: string; velocity?: number; time?: number }>,
      releases: [] as Array<{ note: string; time?: number }>,
      releaseAllCalls: 0,
      disposed: false,
      connectedTo: null as unknown,
    },
    samplers: [] as SamplerRecord[],
    volumes: [] as Array<{ value: number }>,
    outNodes: [] as Array<{ volume: { value: number } }>,
    outConnections: [] as unknown[],
    audio: {
      state: 'running',
      resume: vi.fn(async () => {}),
      decodeAudioData: vi.fn(async () => ({})),
    },
    reset() {
      state.synth.attacks = [];
      state.synth.releases = [];
      state.synth.releaseAllCalls = 0;
      state.synth.disposed = false;
      state.synth.connectedTo = null;
      state.samplers = [];
      state.volumes = [];
      state.outNodes = [];
      state.outConnections = [];
      state.audio.state = 'running';
      state.audio.resume.mockClear();
      state.audio.decodeAudioData.mockClear();
    },
  };
  return state;
});

vi.mock('tone', () => {
  class FakeVolume {
    volume: { value: number };

    constructor(db?: number) {
      this.volume = { value: db ?? 0 };
      toneState.outNodes.push(this);
      toneState.volumes.push(this.volume);
    }

    connect(dest: unknown) {
      toneState.outConnections.push(dest);
      return this;
    }

    toDestination() {
      toneState.outConnections.push('destination');
      return this;
    }

    dispose() {}
  }

  class FakePolySynth {
    constructor() {}

    connect(dest: unknown) {
      toneState.synth.connectedTo = dest;
      return this;
    }

    triggerAttack(note: string, time?: number, velocity?: number) {
      toneState.synth.attacks.push({ note, velocity, time });
    }

    triggerRelease(note: string, time?: number) {
      toneState.synth.releases.push({ note, time });
    }

    releaseAll() {
      toneState.synth.releaseAllCalls += 1;
    }

    dispose() {
      toneState.synth.disposed = true;
    }
  }

  class FakeSampler implements SamplerRecord {
    connectedTo: unknown;

    connect(dest: unknown) {
      this.connectedTo = dest;
      return this;
    }

    notes: number[] = [];

    release: number;

    attacks: VoiceCall[] = [];

    releases: VoiceCall[] = [];

    releaseAllCalls = 0;

    disposed = false;

    constructor(options: { release?: number }) {
      this.release = options.release ?? 0;
      toneState.samplers.push(this);
    }

    add(midi: number) {
      this.notes.push(midi);
    }

    triggerAttack(note: string, time?: number, velocity?: number) {
      this.attacks.push({ note, velocity, time });
    }

    triggerRelease(note: string, time?: number) {
      this.releases.push({ note, time });
    }

    releaseAll() {
      this.releaseAllCalls += 1;
    }

    dispose() {
      this.disposed = true;
    }
  }

  return {
    getContext: () => ({ rawContext: toneState.audio }),
    Synth: class {},
    Volume: FakeVolume,
    PolySynth: FakePolySynth,
    Sampler: FakeSampler,
  };
});

async function createLoaded(id: InstrumentId): Promise<InstrumentPlayer> {
  const player = createInstrument(id, { baseUrl: '/pianogami/' });
  await player.loaded;
  return player;
}

describe('instrument registry', () => {
  it('lists the four contract instruments', () => {
    expect(INSTRUMENTS.map((instrument) => instrument.id)).toEqual(['upright', 'grand', 'epiano', 'synth']);
  });

  it('gives every instrument a label and description', () => {
    for (const instrument of INSTRUMENTS) {
      expect(instrument.label.length).toBeGreaterThan(0);
      expect(instrument.description.length).toBeGreaterThan(0);
    }
  });

  it('defaults to the upright piano', () => {
    expect(DEFAULT_INSTRUMENT).toBe('upright');
  });
});

describe('sampleNotes', () => {
  it('covers the full piano range for the pianos', () => {
    expect(sampleNotes('upright')[0]).toBe(21);
    expect(sampleNotes('upright').at(-1)).toBe(108);
    expect(sampleNotes('grand')[0]).toBe(21);
    expect(sampleNotes('grand').at(-1)).toBe(108);
  });

  it('never leaves a gap larger than 3 semitones', () => {
    for (const id of ['upright', 'grand', 'epiano'] as const) {
      const notes = sampleNotes(id);
      for (let index = 1; index < notes.length; index += 1) {
        expect(notes[index] - notes[index - 1]).toBeLessThanOrEqual(3);
      }
    }
  });

  it('has no samples for the built-in synth', () => {
    expect(sampleNotes('synth')).toEqual([]);
  });

  it('matches the committed sample assets on disk', () => {
    // Vite enumerates the assets at transform time, so this only passes when
    // public/sounds/ actually holds one mp3 per expected note.
    const assetsByInstrument = new Map<string, Set<string>>();
    for (const key of Object.keys(import.meta.glob('/public/sounds/*/*.mp3'))) {
      const match = /\/public\/sounds\/([^/]+)\/(\d+)\.mp3$/.exec(key);
      if (!match) {
        continue;
      }
      const [, instrument, note] = match;
      if (!assetsByInstrument.has(instrument)) {
        assetsByInstrument.set(instrument, new Set());
      }
      assetsByInstrument.get(instrument)?.add(note);
    }

    for (const id of ['upright', 'grand', 'epiano'] as const) {
      const notes = sampleNotes(id);
      const files = assetsByInstrument.get(id);
      expect(files?.size, `missing mp3 assets for ${id}`).toBe(notes.length);
      for (const note of notes) {
        expect(files?.has(String(note)), `${id} is missing ${note}.mp3`).toBe(true);
      }
    }
    expect(assetsByInstrument.get('synth')).toBeUndefined();
  });
});

describe('createInstrument', () => {
  const response = { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
  const fetchAudio = vi.fn<(url: string) => Promise<typeof response>>(async () => response);
  beforeEach(() => {
    toneState.reset();
    fetchAudio.mockReset();
    vi.stubGlobal('fetch', fetchAudio);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('plays and releases notes on the synth voice', async () => {
    const player = await createLoaded('synth');

    player.noteOn(60, 0.5);
    expect(toneState.synth.attacks).toEqual([{ note: 'C4', velocity: 0.5, time: undefined }]);

    player.noteOff(60);
    expect(toneState.synth.releases).toEqual([{ note: 'C4', time: undefined }]);
  });

  it('defers noteOff releases while the sustain pedal is down', async () => {
    const player = await createLoaded('synth');

    player.noteOn(60);
    player.setSustain(true);
    player.noteOff(60);
    expect(toneState.synth.releases).toEqual([]);

    player.setSustain(false);
    expect(toneState.synth.releases).toEqual([{ note: 'C4', time: undefined }]);
  });

  it('releases notes immediately while sustain is off', async () => {
    const player = await createLoaded('synth');

    player.noteOn(62);
    player.noteOff(62);
    expect(toneState.synth.releases).toEqual([{ note: 'D4', time: undefined }]);
  });

  it('keeps held notes sounding when the sustain pedal is lifted', async () => {
    const player = await createLoaded('synth');

    player.noteOn(60);
    player.noteOn(64);
    player.setSustain(true);
    player.noteOff(60);
    player.setSustain(false);
    expect(toneState.synth.releases).toEqual([{ note: 'C4', time: undefined }]);

    player.noteOff(64);
    expect(toneState.synth.releases).toHaveLength(2);
  });

  it('releaseAll silences everything, including sustained notes', async () => {
    const player = await createLoaded('synth');

    player.noteOn(60);
    player.setSustain(true);
    player.noteOff(60);
    player.releaseAll();
    expect(toneState.synth.releaseAllCalls).toBe(1);

    player.setSustain(false);
    expect(toneState.synth.releases).toEqual([]);
  });

  it('plays a held first touch with the real sample before the full bank finishes', async () => {
    let finish!: (value: typeof response) => void;
    const slow = new Promise<typeof response>((resolve) => { finish = resolve; });
    fetchAudio.mockImplementation((url) => url.endsWith('/60.mp3') ? Promise.resolve(response) : slow);
    const player = createInstrument('grand', { baseUrl: '/cold/' });
    player.noteOn(60, 0.5);
    player.noteOn(54);
    player.noteOff(54);
    player.noteOn(63);
    player.setSustain(true);
    player.noteOff(63);
    await vi.waitFor(() => expect(toneState.samplers[0]?.attacks).toHaveLength(1));
    expect(fetchAudio).toHaveBeenCalledWith('/cold/sounds/grand/60.mp3');
    const sampler = toneState.samplers[0];
    expect(sampler.release).toBe(1.2);
    expect(sampler.notes).toEqual([60]);
    expect(sampler.attacks).toEqual([{ note: 'C4', velocity: 0.5, time: undefined }]);
    expect(toneState.synth.connectedTo).toBeNull();
    finish(response);
    await player.loaded;
    expect(sampler.attacks.map(a => a.note)).toEqual(['C4', 'D#4']);
    player.setSustain(false);
    expect(sampler.releases.at(-1)?.note).toBe('D#4');
    expect(toneState.synth.attacks).toEqual([]);
  });

  it('cancels pending notes on stop and ignores late samples after disposal', async () => {
    let finish!: (value: typeof response) => void;
    const slow = new Promise<typeof response>((resolve) => { finish = resolve; });
    fetchAudio.mockReturnValue(slow);
    const stopped = createInstrument('upright', { baseUrl: '/stop/' });
    const disposed = createInstrument('upright', { baseUrl: '/stop/' });
    stopped.noteOn(60);
    disposed.noteOn(60);
    await vi.waitFor(() => expect(toneState.samplers).toHaveLength(2));
    stopped.releaseAll();
    disposed.dispose();
    finish(response);
    await Promise.all([stopped.loaded, disposed.loaded]);
    expect(toneState.samplers[0].attacks).toEqual([]);
    expect(toneState.samplers[1].notes).toEqual([]);
    expect(toneState.samplers[1].disposed).toBe(true);
    expect(fetchAudio).toHaveBeenCalledTimes(sampleNotes('upright').length);
  });

  it('reuses decoded samples across player changes and retries a failed note', async () => {
    fetchAudio.mockRejectedValueOnce(new Error('missing'));
    const first = createInstrument('grand', { baseUrl: '/retry/' });
    first.noteOn(60);
    await first.loaded;
    expect(toneState.samplers[0].notes).not.toContain(60);
    expect(toneState.samplers[0].attacks[0].note).toBe('C4');
    first.noteOn(60);
    await vi.waitFor(() => expect(toneState.samplers[0].notes).toContain(60));
    first.dispose();
    const again = createInstrument('grand', { baseUrl: '/retry/' });
    await again.loaded;
    expect(toneState.samplers[1].notes).toHaveLength(sampleNotes('grand').length);
    expect(toneState.audio.decodeAudioData).toHaveBeenCalledTimes(sampleNotes('grand').length);
    expect(fetchAudio).toHaveBeenCalledTimes(sampleNotes('grand').length + 1);
  });

  it('never synthesizes a sampled note after a total load error and retries on the next key', async () => {
    fetchAudio.mockRejectedValue(new Error('offline'));
    const player = createInstrument('epiano', { baseUrl: '/offline/' });
    await player.loaded;
    player.noteOn(61);
    player.noteOff(61);
    expect(toneState.synth.connectedTo).toBeNull();
    expect(toneState.samplers[0].attacks).toEqual([]);
    fetchAudio.mockResolvedValue(response);
    player.noteOn(67);
    await vi.waitFor(() => expect(toneState.samplers[0].attacks[0]?.note).toBe('G4'));
  });

  it('wakes interrupted audio on a MIDI attack without a touch gesture', async () => {
    const player = await createLoaded('upright');
    toneState.audio.state = 'interrupted';
    player.noteOn(60);
    expect(toneState.audio.resume).toHaveBeenCalledOnce();
    expect(toneState.samplers[0].attacks[0].note).toBe('C4');
  });

  it('uses a shorter release for the e-piano sampler', async () => {
    await createLoaded('epiano');
    expect(toneState.samplers[0].release).toBe(0.8);
  });

  it('routes setVolume through the shared output node', async () => {
    const player = createInstrument('synth', { baseUrl: '/pianogami/' });
    player.setVolume(-12);
    await player.loaded;
    expect(toneState.volumes[0].value).toBe(-12);

    player.setVolume(-6);
    expect(toneState.volumes[0].value).toBe(-6);
  });

  it('connects to the provided destination when given', async () => {
    const destination = { fakeDestination: true };
    const player = createInstrument('upright', {
      baseUrl: '/pianogami/',
      destination: destination as never,
    });
    await player.loaded;
    expect(toneState.synth.connectedTo).toBeNull();
    expect(toneState.samplers[0].connectedTo).toBe(toneState.outNodes[0]);
    expect(toneState.outConnections.at(-1)).toBe(destination);
  });

  it('disposes its voices', async () => {
    const player = await createLoaded('grand');
    player.dispose();
    await vi.waitFor(() => {
      expect(toneState.samplers[0]?.disposed).toBe(true);
    });
    expect(toneState.synth.disposed).toBe(false);
    const synth = await createLoaded('synth');
    synth.dispose();
    expect(toneState.synth.disposed).toBe(true);
  });
});
