import { createContext, useSyncExternalStore } from 'react';

declare global {
  interface Window {
    // Absent on the web. iOS uses null while the level is unknown.
    mmmBattery?: { percent: number; charging: boolean } | null;
  }
}

interface Preferences {
  enabled: boolean;
  threshold: number;
}

export const BatterySettings = createContext<{
  preferences: Preferences;
  update: (next: Preferences) => void;
} | null>(null);

export const batteryStorageKey = 'modal-muscle-memory-battery';

export function loadBatterySettings(): Preferences {
  const defaults = { enabled: true, threshold: 50 };
  try {
    const saved = JSON.parse(localStorage.getItem(batteryStorageKey) ?? 'null');
    if (typeof saved?.enabled === 'boolean' && Number.isInteger(saved.threshold)
      && saved.threshold >= 1 && saved.threshold <= 100) return saved;
  } catch {
    // A damaged or inaccessible local preference shouldn't hide a low battery.
  }
  return defaults;
}

function subscribe(notify: () => void) {
  window.addEventListener('mmm-battery', notify);
  return () => window.removeEventListener('mmm-battery', notify);
}

export function useBatteryReading() {
  return useSyncExternalStore(subscribe, () => window.mmmBattery);
}
