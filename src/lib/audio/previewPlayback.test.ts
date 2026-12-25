import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Phrase } from '../../types/music';
import type { InstrumentPlayer } from './instruments';
import { parseMidiMessage } from '../midi/midiParser';
import { PreviewPlayback } from './previewPlayback';

const toneState = vi.hoisted(() => {
  const state = {
    volumes: [] as Array<{ volume: { value: number } }>,
    clickSynths: [] as Array<{
      attacks: Array<{ pitch: string; duration: string; time?: number; velocity?: number }>;
      releaseAllCalls: number;
    }>,
    transportStarts: 0,
    scheduled: [] as Array<{ time: number; fn: (time: number) => void }>,
    startCalls: 0,
    reset() {
      state.volumes = [];
      state.clickSynths = [];
      state.transportStarts = 0;
      state.scheduled = [];
      state.startCalls = 0;
    },
  };
  return state;
});

vi.mock('./toneLoader', () => ({
  loadTone: async () => fakeTone,
}));

const fakeTone = {
  now: () => 0,
  start: async () => {
    toneState.startCalls += 1;
  },
  Volume: class {
    volume: { value: number };

    constructor(db?: number) {
      this.volume = { value: db ?? 0 };
      toneState.volumes.push(this);
    }

    toDestination() {
      return this;
    }

    connect() {
      return this;
    }
  },
  MembraneSynth: class {
    attacks: Array<{ pitch: string; duration: string; time?: number; velocity?: number }> = [];

    releaseAllCalls = 0;

    constructor() {
      toneState.clickSynths.push(this);
    }

    connect() {
      return this;
    }

    triggerAttackRelease(pitch: string, duration: string, time?: number, velocity?: number) {
      this.attacks.push({ pitch, duration, time, velocity });
    }

    releaseAll() {
      this.releaseAllCalls += 1;
    }

    triggerRelease() {
      this.releaseAllCalls += 1;
    }
  },
  Transport: {
    bpm: { value: 0 },
    stop() {},
    cancel() {},
    clear() {},
    start() {
      toneState.transportStarts += 1;
    },
    // Fires immediately so playPhrase/playScalePrompt resolve in tests.
    schedule(fn: (time: number) => void, time: number) {
      toneState.scheduled.push({ time, fn });
      fn(0);
      return toneState.scheduled.length;
    },
  },
};

function makePlayerMock(): InstrumentPlayer & {
  noteOnCalls: Array<{ midi: number; velocity?: number; time?: number }>;
  noteOffCalls: Array<{ midi: number; time?: number }>;
  setSustainCalls: boolean[];
  releaseAllCalls: number;
} {
  const player = {
    id: 'upright' as const,
    loaded: Promise.resolve(),
    noteOnCalls: [] as Array<{ midi: number; velocity?: number; time?: number }>,
    noteOffCalls: [] as Array<{ midi: number; time?: number }>,
    setSustainCalls: [] as boolean[],
    releaseAllCalls: 0,
    noteOn(midi: number, velocity?: number, time?: number) {
      player.noteOnCalls.push({ midi, velocity, time });
    },
    noteOff(midi: number, time?: number) {
      player.noteOffCalls.push({ midi, time });
    },
    setSustain(on: boolean) {
      player.setSustainCalls.push(on);
    },
    releaseAll() {
      player.releaseAllCalls += 1;
    },
    setVolume() {},
    dispose() {},
  };
  return player;
}

const phrase = {
  tempo: 120,
  events: [
    { id: 'e1', chordTokenId: 't1', progressionStepIndex: 0, bar: 1, beat: 1, durationBeats: 4, rhythmCellId: 'block_whole' },
  ],
  tokensById: { t1: { midiVoicing: [60, 64, 67, 71] } },
} as unknown as Phrase;

describe('PreviewPlayback', () => {
  beforeEach(() => {
    toneState.reset();
  });

  it('plays only the latest concurrent preview and leaves clicks off by default', async () => {
    const preview = new PreviewPlayback();
    const player = makePlayerMock();
    preview.setInstrumentPlayer(player);

    await Promise.all([
      preview.playPhrase(phrase),
      preview.playPhrase(phrase),
    ]);

    expect(toneState.clickSynths).toHaveLength(1);
    expect(toneState.volumes).toHaveLength(1);
    // Context unlock moved to audioUnlock; prepare no longer calls Tone.start().
    expect(toneState.startCalls).toBe(0);
    expect(toneState.clickSynths[0].attacks).toEqual([]);
    expect(player.noteOnCalls.map((call) => call.midi)).toEqual([60, 64, 67, 71]);
  });

  it('does not restart a reference or its clicks after stop during audio preparation', async () => {
    const preview = new PreviewPlayback();
    const player = makePlayerMock();
    preview.setInstrumentPlayer(player);
    const run = preview.playPhrase(phrase, { withMetronome: true });
    preview.stop();
    await run;
    expect(toneState.transportStarts).toBe(0);
    expect(player.noteOnCalls).toEqual([]);
    expect(toneState.clickSynths[0].attacks).toEqual([]);
  });

  it('keeps the metronome owner waiting for the preview to finish or stop', async () => {
    const preview = new PreviewPlayback();
    preview.setInstrumentPlayer(makePlayerMock());
    const resume = vi.fn();
    const schedule = vi.spyOn(fakeTone.Transport, 'schedule').mockImplementation((fn, time) =>
      toneState.scheduled.push({ time, fn }));
    try {
      const run = preview.playPhrase(phrase, { withMetronome: true }).then(resume);
      await vi.waitFor(() => expect(toneState.transportStarts).toBe(1));
      expect(resume).not.toHaveBeenCalled();
      preview.stop();
      await run;
      expect(resume).toHaveBeenCalledOnce();
    } finally {
      schedule.mockRestore();
    }
  });

  it('waits for real samples before starting the reference or its clicks', async () => {
    const preview = new PreviewPlayback();
    let finish!: () => void;
    const loaded = new Promise<void>((resolve) => { finish = resolve; });
    const player = { ...makePlayerMock(), loaded };
    preview.setInstrumentPlayer(player);
    const run = preview.playPhrase(phrase, { withMetronome: true });
    await vi.waitFor(() => expect(toneState.clickSynths).toHaveLength(1));
    expect(toneState.transportStarts).toBe(0);
    expect(player.noteOnCalls).toEqual([]);
    finish();
    await run;
    expect(toneState.transportStarts).toBe(1);
    expect(player.noteOnCalls).toHaveLength(4);
  });

  it('cancels a preview immediately even if a sample download never settles', async () => {
    const preview = new PreviewPlayback();
    const player = { ...makePlayerMock(), loaded: new Promise<void>(() => {}) };
    preview.setInstrumentPlayer(player);
    const run = preview.playPhrase(phrase);
    preview.stop();
    await run;
    expect(toneState.transportStarts).toBe(0);
  });

  it('can sound the same input pitch after a preview stop or a player change', () => {
    const preview = new PreviewPlayback();
    const first = makePlayerMock();
    const second = makePlayerMock();
    preview.setInstrumentPlayer(first);
    preview.playInputNote(60);
    preview.playInputNote(60);
    expect(first.noteOnCalls).toHaveLength(1);
    preview.stop();
    preview.playInputNote(60);
    expect(first.noteOnCalls).toHaveLength(2);
    preview.setInstrumentPlayer(second);
    preview.playInputNote(60);
    expect(second.noteOnCalls).toHaveLength(1);
  });

  it('routes MIDI CC64 sustain to the shared player', () => {
    const message = parseMidiMessage(new Uint8Array([0xb0, 64, 127]), 0);
    if (message.type !== 'sustain') {
      throw new Error(`expected a sustain message, got ${message.type}`);
    }

    const preview = new PreviewPlayback();
    const player = makePlayerMock();
    preview.setInstrumentPlayer(player);
    preview.setSustain(message.isDown);

    expect(player.setSustainCalls).toEqual([true]);
  });
});
