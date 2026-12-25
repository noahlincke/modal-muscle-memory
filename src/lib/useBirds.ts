import { useCallback, useEffect, useRef, useState } from 'react';

export const birdSkins = [
  { name: 'Crane', unlockAt: 0 },
  { name: 'Finch', unlockAt: 20 * 60 },
  { name: 'Swallow', unlockAt: 40 * 60 },
] as const;

const storageKey = 'modal-muscle-memory-birds';
const maxMs = birdSkins[birdSkins.length - 1].unlockAt * 1000;
const maxGapMs = 5000;

interface Progress {
  bird: number;
  ms: number;
}

function unlocked(index: number, ms: number) {
  return Number.isInteger(index) && index >= 0 && index < birdSkins.length
    && ms >= birdSkins[index].unlockAt * 1000;
}

function load(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (Number.isFinite(saved?.ms) && saved.ms >= 0) {
      const ms = Math.min(saved.ms, maxMs);
      return { bird: unlocked(saved.bird, ms) ? saved.bird : 0, ms };
    }
  } catch {
    // Missing or malformed local data starts a fresh collection.
  }
  return { bird: 0, ms: 0 };
}

function save(progress: Progress) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(progress));
  } catch {
    // Keep playing and selecting birds for this session.
  }
}

export function useBirds() {
  const [progress, setProgress] = useState(load);
  const latest = useRef(progress);
  const previous = useRef<number | null>(null);

  const choose = useCallback((index: number) => {
    const { bird, ms } = latest.current;
    if (index === bird || !unlocked(index, ms)) return;
    latest.current = { bird: index, ms };
    save(latest.current);
    setProgress(latest.current);
  }, []);

  // Count time between nearby inputs, including pulses from held keys. There
  // is no timer to run after the last note or to count overlapping chords twice.
  const practice = useCallback(() => {
    const { bird, ms } = latest.current;
    if (document.hidden || ms >= maxMs) return;
    const now = performance.now();
    const gap = previous.current === null ? 0 : now - previous.current;
    previous.current = now;
    if (gap <= 0 || gap > maxGapMs) return;
    const next = Math.min(ms + gap, maxMs);
    latest.current = { bird, ms: next };
    if (Math.floor(ms / 1000) !== Math.floor(next / 1000)) {
      save(latest.current);
      setProgress(latest.current);
    }
  }, []);

  useEffect(() => {
    function pause() {
      if (previous.current !== null) save(latest.current);
      previous.current = null;
    }
    document.addEventListener('visibilitychange', pause);
    window.addEventListener('pagehide', pause);
    window.addEventListener('blur', pause);
    return () => {
      document.removeEventListener('visibilitychange', pause);
      window.removeEventListener('pagehide', pause);
      window.removeEventListener('blur', pause);
      pause();
    };
  }, []);

  return { bird: progress.bird, seconds: Math.floor(progress.ms / 1000), choose, practice };
}
