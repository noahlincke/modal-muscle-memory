import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MicAccessController } from './micAccess';

class FakeMediaStreamTrack {
  stopped = false;

  stop(): void {
    this.stopped = true;
  }
}

class FakeMediaStream {
  tracks: FakeMediaStreamTrack[] = [new FakeMediaStreamTrack()];

  getTracks(): FakeMediaStreamTrack[] {
    return this.tracks;
  }
}

class FakeAudioContext {
  state = 'running';

  sampleRate = 48000;

  resume = vi.fn(async () => {});

  close = vi.fn(async () => {});

  createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));

  createAnalyser = vi.fn(() => ({
    fftSize: 1024,
    smoothingTimeConstant: 0,
    getFloatTimeDomainData: vi.fn(),
    disconnect: vi.fn(),
  }));
}

function stubGetUserMedia(getUserMedia: () => Promise<unknown>): void {
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
}

describe('MicAccessController', () => {
  beforeEach(() => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stops a late-arriving stream when stop() runs during getUserMedia', async () => {
    let resolveGetUserMedia!: (stream: FakeMediaStream) => void;
    stubGetUserMedia(() => new Promise((resolve) => {
      resolveGetUserMedia = resolve;
    }));

    const controller = new MicAccessController({ onObservation: () => {} });
    const startPromise = controller.start();
    controller.stop();

    const stream = new FakeMediaStream();
    resolveGetUserMedia(stream);
    await startPromise;

    expect(stream.tracks[0].stopped).toBe(true);
    expect(controller.getState().listening).toBe(false);
    expect(controller.getState().ready).toBe(false);
  });

  it('starts and stops cleanly when nothing races', async () => {
    const stream = new FakeMediaStream();
    stubGetUserMedia(() => Promise.resolve(stream));

    const controller = new MicAccessController({ onObservation: () => {} });
    const started = await controller.start();

    expect(started.listening).toBe(true);
    expect(started.ready).toBe(true);

    controller.stop();

    expect(stream.tracks[0].stopped).toBe(true);
    expect(controller.getState().listening).toBe(false);
  });

  it('stops only the obsolete stream when another start has already succeeded', async () => {
    let resolveFirst!: (stream: FakeMediaStream) => void;
    const first = new Promise<FakeMediaStream>(resolve => { resolveFirst = resolve; });
    const obsolete = new FakeMediaStream();
    const current = new FakeMediaStream();
    stubGetUserMedia(vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce(current));
    const controller = new MicAccessController({ onObservation: vi.fn() });
    const pending = controller.start();
    controller.stop();
    await controller.start();
    resolveFirst(obsolete);
    await pending;

    expect(obsolete.tracks[0].stopped).toBe(true);
    expect(current.tracks[0].stopped).toBe(false);
    expect(controller.getState().listening).toBe(true);
    controller.stop();
    expect(current.tracks[0].stopped).toBe(true);
  });

  it('ignores a permission rejection after cleanup', async () => {
    stubGetUserMedia(() => Promise.reject(new DOMException('Blocked', 'NotAllowedError')));
    const onStateChange = vi.fn();
    const controller = new MicAccessController({ onObservation: vi.fn(), onStateChange });
    const pending = controller.start();
    controller.stop();
    await pending;
    expect(onStateChange).not.toHaveBeenCalled();
    expect(controller.getState().error).toBeNull();
  });

  it('does not stop a new session when an old AudioContext finishes resuming', async () => {
    const obsolete = new FakeMediaStream();
    const current = new FakeMediaStream();
    stubGetUserMedia(vi.fn().mockResolvedValueOnce(obsolete).mockResolvedValueOnce(current));
    let resume!: () => void;
    vi.stubGlobal('AudioContext', class extends FakeAudioContext {
      state = 'suspended';
      resume = vi.fn(() => new Promise<void>(resolve => { resume = resolve; }));
    });
    const controller = new MicAccessController({ onObservation: vi.fn() });
    const pending = controller.start();
    await Promise.resolve();
    controller.stop();
    expect(obsolete.tracks[0].stopped).toBe(true);
    vi.stubGlobal('AudioContext', FakeAudioContext);
    await controller.start();
    resume();
    await pending;
    expect(current.tracks[0].stopped).toBe(false);
    expect(controller.getState().listening).toBe(true);
    controller.stop();
  });

  it('releases the stream and audio context if resume fails', async () => {
    const stream = new FakeMediaStream();
    stubGetUserMedia(async () => stream);
    const close = vi.fn(async () => {});
    vi.stubGlobal('AudioContext', class extends FakeAudioContext {
      state = 'suspended';
      resume = vi.fn(async () => { throw new Error('Cannot resume'); });
      close = close;
    });
    const controller = new MicAccessController({ onObservation: vi.fn() });
    expect(await controller.start()).toMatchObject({ listening: false, error: 'Cannot resume' });
    expect(stream.tracks[0].stopped).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  // WebKit rejects capture while the page's audio session is playback-only.
  it('leaves the playback audio session for capture and always restores it', async () => {
    const audioSession = { type: 'playback' };
    let outcome: () => Promise<unknown> = async () => new FakeMediaStream();
    const getUserMedia = vi.fn(() => (audioSession.type === 'play-and-record'
      ? outcome()
      : Promise.reject(new DOMException('AudioSession category is not compatible with audio capture.', 'InvalidStateError'))));
    vi.stubGlobal('navigator', { audioSession, mediaDevices: { getUserMedia } });
    const controller = new MicAccessController({ onObservation: vi.fn() });

    expect(await controller.start()).toMatchObject({ listening: true, error: null });
    expect(audioSession.type).toBe('play-and-record');
    controller.stop();
    expect(audioSession.type).toBe('playback');

    outcome = () => Promise.reject(new DOMException('Blocked', 'NotAllowedError'));
    expect(await controller.start()).toMatchObject({ permission: 'denied' });
    expect(audioSession.type).toBe('playback');

    outcome = () => new Promise(() => {});
    void controller.start();
    expect(audioSession.type).toBe('play-and-record');
    controller.stop();
    expect(audioSession.type).toBe('playback');
  });
});
