import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupAudioUnlock, unlockAudio } from './audioUnlock';
import { playbackContext, preferPlaybackAudioSession, startPlayback } from './audioSession';

const toneState = vi.hoisted(() => ({ module: null as unknown }));
const audio = Object.assign(new EventTarget(), {
  state: 'suspended',
  currentTime: 0,
  sampleRate: 44100,
  resume: vi.fn(async () => {}),
  suspend: vi.fn(async () => { audio.state = 'suspended'; }),
  createBuffer: vi.fn(() => ({})),
  createBufferSource: vi.fn(() => ({ connect() {}, start() {} })),
});
const fakeTone = { getContext: () => ({ rawContext: audio }) };

vi.mock('./toneLoader', () => ({
  loadTone: () => Promise.resolve(fakeTone),
  getLoadedTone: () => toneState.module,
}));

function apple() {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 5 });
}

describe('audioUnlock', () => {
  let cleanup: (() => void) | undefined;
  beforeEach(() => {
    vi.clearAllMocks();
    toneState.module = fakeTone;
    audio.state = 'suspended';
    audio.currentTime = 0;
  });
  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('resumes synchronously within the call, including after a rejected attempt', async () => {
    audio.resume.mockRejectedValueOnce(new Error('not allowed'));
    unlockAudio();
    expect(audio.resume).toHaveBeenCalledOnce();
    await Promise.resolve();
    unlockAudio();
    expect(audio.resume).toHaveBeenCalledTimes(2);
  });

  it('does nothing during a gesture when the context is already running', () => {
    apple();
    audio.state = 'running';
    unlockAudio();
    expect(audio.resume).not.toHaveBeenCalled();
    expect(audio.createBufferSource).not.toHaveBeenCalled();
  });

  it('records an unlock before Tone loads and shares the loaded context with accompaniment', async () => {
    toneState.module = null;
    unlockAudio();
    expect(audio.resume).not.toHaveBeenCalled();
    toneState.module = fakeTone;
    cleanup = setupAudioUnlock();
    await Promise.resolve();
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(playbackContext()).toBe(audio);
  });

  it('keeps gesture capture after the first unlock and removes the listeners at cleanup', async () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    cleanup = setupAudioUnlock();
    await Promise.resolve();
    for (const name of ['pointerdown', 'touchend', 'keydown', 'mousedown']) {
      expect(addSpy).toHaveBeenCalledWith(name, unlockAudio, true);
    }
    window.dispatchEvent(new Event('pointerdown'));
    audio.state = 'running';
    await Promise.resolve();
    audio.state = 'interrupted';
    window.dispatchEvent(new Event('touchend'));
    expect(audio.resume).toHaveBeenCalledTimes(2);
    cleanup();
    cleanup = undefined;
    window.dispatchEvent(new Event('pointerdown'));
    window.dispatchEvent(new Event('mmm-audio-active'));
    audio.dispatchEvent(new Event('statechange'));
    expect(audio.resume).toHaveBeenCalledTimes(2);
  });

  it('recovers from a native interruption and from normal browser foreground transitions', async () => {
    cleanup = setupAudioUnlock();
    await Promise.resolve();
    audio.state = 'interrupted';
    audio.dispatchEvent(new Event('statechange'));
    window.dispatchEvent(new Event('mmm-audio-active'));
    window.dispatchEvent(new Event('pageshow'));
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(audio.resume).toHaveBeenCalledTimes(5);

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    audio.dispatchEvent(new Event('statechange'));
    expect(audio.resume).toHaveBeenCalledTimes(5);
  });

  it('primes a silent buffer inside the iOS user gesture', () => {
    apple();
    unlockAudio();
    expect(audio.createBuffer).toHaveBeenCalledWith(1, 1, 44100);
  });

  it('cycles a frozen iOS clock on foreground, but leaves a moving clock alone', async () => {
    vi.useFakeTimers();
    apple();
    cleanup = setupAudioUnlock();
    await Promise.resolve();
    audio.state = 'running';
    window.dispatchEvent(new Event('mmm-audio-active'));
    audio.currentTime = 0.1;
    await vi.advanceTimersByTimeAsync(210);
    expect(audio.suspend).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('mmm-audio-active'));
    await vi.advanceTimersByTimeAsync(210);
    expect(audio.suspend).toHaveBeenCalledOnce();
    expect(audio.resume).toHaveBeenCalledOnce();
  });

  it('allows a fresh attempt after WebKit leaves resume pending indefinitely', async () => {
    vi.useFakeTimers();
    audio.resume.mockReturnValueOnce(new Promise(() => {}));
    const attempt = expect(startPlayback(audio as unknown as AudioContext)).rejects.toThrow('suspended');
    await vi.advanceTimersByTimeAsync(1250);
    await attempt;
    unlockAudio();
    expect(audio.resume).toHaveBeenCalledTimes(2);
  });

  it('requests playback without overriding microphone capture or failing on a locked session', () => {
    const session = { type: 'auto' };
    vi.stubGlobal('navigator', { audioSession: session });
    preferPlaybackAudioSession();
    expect(session.type).toBe('playback');
    session.type = 'play-and-record';
    preferPlaybackAudioSession();
    expect(session.type).toBe('play-and-record');
    vi.stubGlobal('navigator', { audioSession: Object.freeze({ type: 'auto' }) });
    expect(preferPlaybackAudioSession).not.toThrow();
  });
});
