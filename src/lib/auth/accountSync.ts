import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProgressState } from '../../types/progress';
import { saveProgressState, storedProgress, withProgressLock } from '../storage/progressStore';
import { loadRemoteProgress, mergeProgress, portableProgress, saveRemoteProgress } from './progressSync';

export type SaveStatus = 'local' | 'pending' | 'syncing' | 'synced' | 'error' | 'storage';

export function sameProgress(a: ProgressState | null, b: ProgressState | null): boolean {
  if (a === b || JSON.stringify(a) === JSON.stringify(b)) return true;
  // Postgres jsonb may reorder object keys. Array order is meaningful.
  function canonical(value: ProgressState | null) {
    return JSON.stringify(value, (_, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
        : item);
  }
  return canonical(a) === canonical(b);
}

// One coordinator per mounted practice surface, including offline guests.
export function accountSync(
  client: SupabaseClient | null,
  id: string | undefined,
  current: () => ProgressState,
  apply: (progress: ProgressState) => void,
  status: (state: SaveStatus) => void,
) {
  // The last local snapshot this tab saw can include unsynced changes. It
  // differs from the shared cloud baseline, which advances only after an ack.
  let seen = current();
  let active = true;
  let running = false;
  let queued = false;
  let timer: number | undefined;

  // Only call inside withProgressLock. Rebase this tab's edits onto the
  // latest device copy, even if we missed every storage event while asleep.
  function pending() {
    const ours = current();
    const device = storedProgress(id);
    if (!device || sameProgress(seen, device)) return ours;
    return seen === ours ? device : mergeProgress(ours, device, seen, 'device');
  }

  function persist(next: ProgressState) {
    const durable = saveProgressState(next, id);
    if (active && next !== current() && !sameProgress(next, current())) apply(next);
    if (durable) seen = current();
    return durable;
  }

  async function sync() {
    if (!active || !client || !id) return;
    window.clearTimeout(timer);
    if (running) {
      queued = true;
      return;
    }
    running = true;
    status('syncing');
    try {
      for (let attempt = 0; attempt < 3; ++attempt) {
        const base = storedProgress(id, true);
        const remote = await loadRemoteProgress(client, id);
        if (!active) return;
        // A different tab may already have acknowledged a newer cloud
        // revision while this read was in flight. Never roll its base back.
        const local = await withProgressLock(id, () => sameProgress(base, storedProgress(id, true)) ? pending() : null);
        if (!active) return;
        if (!local) continue;
        const merged = remote ? mergeProgress(local, remote.progress, base) : local;
        const portable = portableProgress(merged);
        const saved = remote && sameProgress(portable, remote.progress)
          ? remote
          : await saveRemoteProgress(client, id, portable, remote?.updatedAt ?? null);
        if (!active) return;
        if (!saved) continue;
        const finished = await withProgressLock(id, () => {
          if (!active) return true;
          if (!sameProgress(base, storedProgress(id, true))) return false;
          // Either tab may have practiced during the write. Keep those edits
          // pending against exactly what was submitted, including resets.
          const latest = pending();
          const next = sameProgress(latest, local) ? merged : mergeProgress(latest, merged, local);
          const durable = persist(next) && saveProgressState(saved.progress, id, true);
          if (next !== merged && !sameProgress(portableProgress(next), saved.progress)) queued = true;
          status(!durable ? 'storage' : queued ? 'pending' : 'synced');
          return true;
        });
        if (finished) return;
      }
      if (active) status('error');
    } catch {
      if (active) status('error');
    } finally {
      running = false;
      if (active && queued) {
        queued = false;
        void sync();
      }
    }
  }

  return {
    sync,
    changed() {
      if (!active) return Promise.resolve(false);
      if (client && id) {
        status('pending');
        window.clearTimeout(timer);
        timer = window.setTimeout(sync, 500);
      }
      // Finish an accepted local edit even if sign-out unmounts this tab
      // while the lock is queued. Its key is fixed to the original account.
      return withProgressLock(id, () => {
        const durable = persist(pending());
        if (active && !durable) status('storage');
        else if (active && !id) status('local');
        return durable;
      }).catch(() => {
        if (active) status('storage');
        return false;
      });
    },
    stop() {
      active = false;
      window.clearTimeout(timer);
    },
  };
}
