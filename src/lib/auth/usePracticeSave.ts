import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProgressState } from '../../types/progress';
import {
  dismissLegacyRecovery, legacyProgress, legacyRecoveryState, normalizeProgressState, storedProgress,
} from '../storage/progressStore';
import { accountSync, type SaveStatus } from './accountSync';
import { mergeProgress } from './progressSync';

export type ImportResult = 'saved' | 'missing' | 'storage';

// The parent keys the entire practice surface by user ID. Unmount also
// releases input, timers and pending practice state before a user switch.
export function usePracticeSave(
  client: SupabaseClient | null, id: string | undefined,
  current: () => ProgressState, apply: (next: ProgressState) => void,
) {
  const [status, setStatus] = useState<SaveStatus>(id ? 'pending' : 'local');
  const [recovery, setRecovery] = useState(legacyRecoveryState);
  const coordinator = useRef<ReturnType<typeof accountSync> | null>(null);

  useEffect(() => {
    const sync = accountSync(client, id, current, apply, setStatus);
    coordinator.current = sync;
    const retry = () => { void sync.sync(); };
    const resume = () => { if (document.visibilityState === 'visible') retry(); };
    // Wait until outside the auth callback and React's development remount.
    let start: number | undefined;
    if (client && id) {
      start = window.setTimeout(retry, 0);
      window.addEventListener('online', retry);
      document.addEventListener('visibilitychange', resume);
    }
    return () => {
      window.clearTimeout(start);
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', resume);
      coordinator.current = null;
      sync.stop();
    };
  }, [client, id, current, apply]);

  const commitProgress = useCallback((next: ProgressState) => {
    apply(normalizeProgressState(next));
    return coordinator.current?.changed();
  }, [apply]);

  const dismissRecovery = () => {
    dismissLegacyRecovery();
    setRecovery(previous => ({ ...previous, showRecovery: false }));
  };

  async function importPractice(source: 'guest' | 'legacy'): Promise<ImportResult> {
    const incoming = source === 'legacy' ? legacyProgress() : id && storedProgress();
    if (!incoming) return 'missing';
    const local = current();
    let merged: ProgressState;
    try {
      merged = mergeProgress(incoming, local, null);
    } catch {
      return 'missing';
    }
    const { midiInputId, inputMode, playInputNotes } = local.settings;
    Object.assign(merged.settings, { midiInputId, inputMode, playInputNotes });
    if (!await commitProgress(merged)) return 'storage';
    if (source === 'legacy') dismissRecovery();
    void coordinator.current?.sync();
    return 'saved';
  }

  return {
    commitProgress, status, ...recovery, dismissRecovery, signedIn: !!id,
    importGuest: () => importPractice('guest'),
    recoverLegacy: () => importPractice('legacy'),
    syncNow: () => coordinator.current?.sync(),
  };
}
