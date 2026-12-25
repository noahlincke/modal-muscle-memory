import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Band } from '../improv/sound';
import * as piano from '../../dev/pianogami/piano';
import { useToneContext } from './audioSession';

const createSource = () => ({
  buffer: undefined as AudioBuffer | undefined,
  start: vi.fn(),
  stop: vi.fn(),
  connect: vi.fn((destination) => destination),
  disconnect: vi.fn(),
  playbackRate: { value: 1 },
  loop: false,
  loopEnd: 0,
});

function mockAudio() {
  const sources: ReturnType<typeof createSource>[] = [];
  const audio = {
    state: 'interrupted',
    currentTime: 3,
    resume: vi.fn(async () => { audio.state = 'running'; }),
    createOscillator: vi.fn(),
    decodeAudioData: vi.fn(async () => ({ duration: 7 })),
    createBufferSource: () => {
      const node = createSource();
      sources.push(node);
      return node;
    },
    createGain: () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
    }),
    sources,
  };
  return audio;
}

const groove = { file: 'grooves/bossa.wav', chords: ['C', 'F'], bpm: 120 };

describe('backing and Explore playback', () => {
  let audio: ReturnType<typeof mockAudio>;
  const response = { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
  const fetchAudio = vi.fn(async () => response);
  beforeEach(() => {
    audio = mockAudio();
    useToneContext(audio as unknown as AudioContext);
    fetchAudio.mockReset();
    vi.stubGlobal('fetch', fetchAudio);
  });

  afterEach(() => {
    piano.silence();
    audio.state = 'closed';
    vi.unstubAllGlobals();
  });

  it('recovers interrupted backing and drum loops, retaining tempo and decoded buffers', async () => {
    const band = new Band();
    const run = band.start(groove, 0.5, [], 90);
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(await run).toBe(true);
    expect(audio.sources[0]).toMatchObject({ loop: true, loopEnd: 4, playbackRate: { value: 0.75 } });
    band.tempo(120);
    expect(audio.sources[0].playbackRate.value).toBe(1);
    band.stop();
    expect(audio.sources[0].stop).toHaveBeenCalledOnce();
    audio.state = 'suspended';
    expect(await band.start(groove, 0.5)).toBe(true);
    expect(audio.resume).toHaveBeenCalledTimes(2);
    expect(audio.decodeAudioData).toHaveBeenCalledOnce();
    band.stop();
  });

  it('cancels a track stopped during preparation without scheduling it later', async () => {
    const band = new Band();
    const run = band.start({ ...groove, file: 'grooves/lofi.wav' }, 0.5);
    band.stop();
    expect(await run).toBe(false);
    expect(audio.sources).toHaveLength(0);
  });

  it('keeps a failed Explore attempt silent, retries with real upright samples and shares those with takes', async () => {
    fetchAudio.mockRejectedValue(new Error('offline'));
    await expect(piano.prepare()).rejects.toThrow('Upright samples unavailable');
    piano.play(60);
    expect(audio.createOscillator).not.toHaveBeenCalled();
    expect(audio.sources).toHaveLength(0);

    fetchAudio.mockResolvedValue(response);
    await piano.prepare();
    piano.play(60);
    expect(audio.sources[0].buffer).toBeDefined();
    expect(audio.decodeAudioData).toHaveBeenCalledTimes(5);
    const band = new Band();
    await band.start(undefined, 0.5, [{ midi: 60, velocity: 0.7, start: 0, end: 0.4 }]);
    expect(audio.sources[1].buffer).toBe(audio.sources[0].buffer);
    expect(audio.decodeAudioData).toHaveBeenCalledTimes(5);
    band.stop();
    audio.state = 'interrupted';
    await piano.prepare();
    expect(audio.resume).toHaveBeenCalledTimes(2);
    expect(audio.decodeAudioData).toHaveBeenCalledTimes(5);
    expect(audio.createOscillator).not.toHaveBeenCalled();
  });
});
