interface NavigatorWithAudioSession {
  audioSession?: { type: string };
}

/** Keep playback audible with the iOS silent switch on, where supported. */
export function preferPlaybackAudioSession(): void {
  try {
    const session = (navigator as NavigatorWithAudioSession).audioSession;
    if (session && session.type !== 'playback' && session.type !== 'play-and-record') {
      session.type = 'playback';
    }
  } catch {
    // Some WebKit versions expose the property but reject changing it.
  }
}

/**
 * WebKit rejects getUserMedia while the page asks for a playback-only session.
 * Switch before requesting the microphone, and back once capture has ended.
 */
export function setMicrophoneAudioSession(capturing: boolean): void {
  try {
    const session = (navigator as NavigatorWithAudioSession).audioSession;
    const type = capturing ? 'play-and-record' : 'playback';
    if (session && session.type !== type) session.type = type;
  } catch {
    // As above. getUserMedia reports its own error if this mattered.
  }
}

// The band and Explore can use Tone's clock and output without importing Tone
// into the standalone piano lab. The lab creates its own context on first use.
let playback: AudioContext | undefined;

export function useToneContext(audio: AudioContext): void {
  if (!playback || playback.state === 'closed') playback = audio;
}

export function existingPlaybackContext(): AudioContext | undefined {
  return playback;
}

export function playbackContext(): AudioContext {
  if (!playback || playback.state === 'closed') playback = new AudioContext();
  return playback;
}

export function isAppleTouchDevice(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.maxTouchPoints > 0 && /Macintosh/.test(navigator.userAgent));
}

/** Call resume and prime synchronously, before a user gesture can expire. */
export async function resumePlayback(audio: AudioContext, primeRunning = false): Promise<void> {
  if (audio.state === 'closed') throw new Error('Audio context closed');
  const running = audio.state === 'running';
  const resumed = running ? undefined : audio.resume();
  if ((!running || primeRunning) && isAppleTouchDevice()) {
    try {
      const source = audio.createBufferSource();
      source.buffer = audio.createBuffer(1, 1, audio.sampleRate);
      source.connect(audio.destination);
      source.onended = () => source.disconnect();
      source.start();
    } catch {
      // A route change can briefly prevent node creation. Still await resume.
    }
  }
  await resumed;
}

/** WebKit can leave a resume pending indefinitely. Let the next tap retry. */
export async function startPlayback(audio: AudioContext, loading?: Promise<unknown>): Promise<void> {
  let timeout: number | undefined;
  try {
    await Promise.race([
      Promise.all([resumePlayback(audio), loading]),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => reject(new Error('Audio suspended')), 1200);
      }),
    ]);
    if (audio.state !== 'running') throw new Error('Audio suspended');
  } finally {
    window.clearTimeout(timeout);
  }
}
