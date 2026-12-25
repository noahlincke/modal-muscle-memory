import {
  existingPlaybackContext, isAppleTouchDevice, preferPlaybackAudioSession,
  resumePlayback, useToneContext,
} from './audioSession';
import { getLoadedTone, loadTone, type ToneModule } from './toneLoader';

const UNLOCK_EVENT_NAMES = ['pointerdown', 'touchend', 'keydown', 'mousedown'] as const;

let unlockPending = false;

function rawAudioContext(Tone: ToneModule): AudioContext {
  return Tone.getContext().rawContext as AudioContext;
}

// Normally these are the same context. Explore or the band can have started
// before the Tone import finished, in which case both outputs need to wake.
function playbackContexts(): Set<AudioContext> {
  const contexts = new Set<AudioContext>();
  const existing = existingPlaybackContext();
  if (existing) contexts.add(existing);
  const Tone = getLoadedTone();
  if (Tone) contexts.add(rawAudioContext(Tone));
  return contexts;
}

/** Always retry inside the gesture, even if an earlier resume is still pending. */
export function unlockAudio(): void {
  unlockPending = !getLoadedTone();
  for (const audio of playbackContexts()) {
    if (audio.state !== 'running' && audio.state !== 'closed') void resumePlayback(audio).catch(() => {});
  }
}

export function setupAudioUnlock(): () => void {
  let disposed = false;
  let clockCheck: number | undefined;
  let toneContext: AudioContext | undefined;

  function foreground(): void {
    window.clearTimeout(clockCheck);
    if (document.hidden) return;
    preferPlaybackAudioSession();
    unlockPending = !getLoadedTone();
    const clocks = new Map<AudioContext, number>();
    for (const audio of playbackContexts()) {
      if (audio.state === 'closed') continue;
      clocks.set(audio, audio.currentTime);
      void resumePlayback(audio, true).catch(() => {});
    }
    if (!isAppleTouchDevice() || !clocks.size) return;

    // WebKit can report "running" with a frozen clock after a route change
    // or interruption. Only cycle a stalled output, never a healthy one.
    clockCheck = window.setTimeout(() => {
      if (document.hidden) return;
      for (const [audio, time] of clocks) {
        if (audio.state === 'closed' || audio.currentTime !== time) continue;
        void audio.suspend().catch(() => {}).then(() => {
          if (!disposed && !document.hidden) return resumePlayback(audio, true);
        }).catch(() => {});
      }
    }, 200);
  }

  function stateChanged(): void {
    if (!document.hidden && toneContext && toneContext.state !== 'running' && toneContext.state !== 'closed') {
      void resumePlayback(toneContext).catch(() => {});
    }
  }

  void loadTone().then((Tone) => {
    if (disposed) return;
    const audio = rawAudioContext(Tone);
    if (!audio.resume) return; // Tone's dummy context when Web Audio is unavailable.
    toneContext = audio;
    useToneContext(toneContext);
    toneContext.addEventListener('statechange', stateChanged);
    // Native MIDI can deliver the first note with no preceding DOM gesture.
    if (unlockPending || window.location.protocol === 'practice:') {
      unlockPending = false;
      if (!document.hidden) void resumePlayback(toneContext, true).catch(() => {});
    }
  }).catch(() => { unlockPending = false; });

  // A successful first unlock is temporary on iOS. Keep the capture listeners
  // for the app lifetime so the next touch can recover after an interruption.
  for (const name of UNLOCK_EVENT_NAMES) window.addEventListener(name, unlockAudio, true);
  document.addEventListener('visibilitychange', foreground);
  window.addEventListener('pageshow', foreground);
  window.addEventListener('focus', foreground);
  window.addEventListener('mmm-audio-active', foreground);

  return () => {
    disposed = true;
    window.clearTimeout(clockCheck);
    toneContext?.removeEventListener('statechange', stateChanged);
    for (const name of UNLOCK_EVENT_NAMES) window.removeEventListener(name, unlockAudio, true);
    document.removeEventListener('visibilitychange', foreground);
    window.removeEventListener('pageshow', foreground);
    window.removeEventListener('focus', foreground);
    window.removeEventListener('mmm-audio-active', foreground);
  };
}
