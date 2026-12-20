import type { SupabaseClient } from '@supabase/supabase-js';
import type { MasteryStat, ModeLane } from '../../types/music';
import type { AttemptRecord, ProgressState, SessionRecord } from '../../types/progress';
import { edgeMasteryKey, updateMasteryStat } from '../engine/mastery';
import { createDefaultProgressState, normalizeProgressState } from '../storage/progressStore';

export interface RemoteSave {
  progress: ProgressState;
  updatedAt: string;
}

export function portableProgress(progress: ProgressState): ProgressState {
  const normalized = normalizeProgressState(progress);
  // Normalization deliberately preserves unknown local keys. Limit the cloud
  // settings to the fields the practice app actually understands.
  const defaults = createDefaultProgressState().settings;
  for (const key of Object.keys(normalized.settings)) {
    if (!Object.hasOwn(defaults, key)) Reflect.deleteProperty(normalized.settings, key);
  }
  normalized.settings.midiInputId = null;
  normalized.settings.inputMode = 'touch';
  normalized.settings.playInputNotes = false;
  return normalized;
}

export async function loadRemoteProgress(
  supabase: SupabaseClient,
  userId: string,
): Promise<RemoteSave | null> {
  const { data, error } = await supabase
    .from('user_progress')
    .select('progress_json, updated_at')
    .eq('user_id', userId)
    .maybeSingle<{ progress_json: ProgressState; updated_at: string }>();

  if (error) throw error;
  if (!data) return null;
  const raw = data.progress_json;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || raw.schemaVersion > createDefaultProgressState().schemaVersion
    || !Number.isFinite(Date.parse(data.updated_at))) {
    throw new Error('Unsupported account save. Keep local practice and try an updated app.');
  }
  return { progress: portableProgress(raw), updatedAt: data.updated_at };
}

export async function saveRemoteProgress(
  supabase: SupabaseClient,
  userId: string,
  progress: ProgressState,
  expectedUpdatedAt: string | null,
): Promise<RemoteSave | null> {
  const portable = portableProgress(progress);
  // Advance the version even if the previous writer's clock was ahead of ours.
  const now = Date.now();
  const next = expectedUpdatedAt === null ? now : Math.max(now, Date.parse(expectedUpdatedAt) + 1);
  const values = { progress_json: portable, updated_at: new Date(next).toISOString() };
  const table = supabase.from('user_progress');
  const write = expectedUpdatedAt === null
    ? table.insert({ ...values, user_id: userId })
    : table.update(values).eq('user_id', userId).eq('updated_at', expectedUpdatedAt);

  const { data, error } = await write.select('updated_at').maybeSingle<{ updated_at: string }>();
  if (error) {
    if (expectedUpdatedAt === null && error.code === '23505') return null;
    throw error;
  }
  // Keep Postgres' exact timestamp, including any sub-millisecond precision.
  return data ? { progress: portable, updatedAt: data.updated_at } : null;
}

function mergePreferences<T extends object>(local: T, remote: T, base: T | null, defaults: T): T {
  const merged = { ...remote };
  for (const key of Object.keys(local) as (keyof T)[]) {
    // On first contact, import a local preference only into an untouched field.
    // After that, explicit local edits (including resets to defaults) win ties.
    const useLocal = base
      ? JSON.stringify(local[key]) !== JSON.stringify(base[key])
      : JSON.stringify(remote[key]) === JSON.stringify(defaults[key]);
    if (useLocal) merged[key] = local[key];
  }
  return merged;
}

function union<T>(a: T[], b: T[]): T[] {
  return [...new Set([...a, ...b])];
}

// Unlike an ordered practice list, each exclusion is an independent choice.
function mergeExclusions<T>(local: T[] = [], remote: T[] = [], base: T[] = []) {
  return union(remote, local).filter(id => !base.includes(id) || (local.includes(id) && remote.includes(id)));
}

function mergeUnlocks(local: ProgressState['unlocksByLane'], remote: ProgressState['unlocksByLane']) {
  const merged = { ...remote };
  for (const lane of Object.keys(remote) as ModeLane[]) {
    const a = remote[lane];
    const b = local[lane];
    merged[lane] = {
      roots: union(a.roots, b.roots),
      modes: union(a.modes, b.modes),
      voicings: union(a.voicings, b.voicings),
      rhythms: union(a.rhythms, b.rhythms),
      unlockedPackIds: union(a.unlockedPackIds, b.unlockedPackIds),
      borrowedDepth: Math.max(a.borrowedDepth, b.borrowedDepth),
    };
  }
  return merged;
}

function mergeSession(a: SessionRecord, b: SessionRecord, base?: SessionRecord): SessionRecord {
  const latest = Date.parse(a.endedAt) >= Date.parse(b.endedAt) ? a : b;
  const phraseIds = latest === a ? union(b.phraseIds, a.phraseIds) : union(a.phraseIds, b.phraseIds);
  const left = a.phraseIds.length;
  const right = b.phraseIds.length;
  if (phraseIds.length === left && left === right) return latest;
  if (phraseIds.length === left) return a;
  if (phraseIds.length === right) return b;

  // pushSession stores a phrase-weighted mean. Subtract the shared prefix
  // exactly once when both devices continued the same synced practice block.
  const shared = left + right - phraseIds.length;
  const common = base && shared === base.phraseIds.length
    && base.phraseIds.every(id => a.phraseIds.includes(id) && b.phraseIds.includes(id)) ? shared : 0;
  function mean(key: 'accuracy' | 'medianTransitionLatencyMs') {
    return (a[key] * left + b[key] * right - (base?.[key] ?? 0) * common) / (left + right - common);
  }
  return { ...latest, phraseIds, accuracy: mean('accuracy'), medianTransitionLatencyMs: mean('medianTransitionLatencyMs') };
}

function mergeSessions(local: SessionRecord[], remote: SessionRecord[], base: SessionRecord[]) {
  const previous = new Map(base.map(session => [session.id, session]));
  const sessions = new Map<string, SessionRecord>();
  for (const session of [...remote, ...local]) {
    const existing = sessions.get(session.id);
    sessions.set(session.id, existing ? mergeSession(existing, session, previous.get(session.id)) : session);
  }
  return [...sessions.values()].sort((a, b) => Date.parse(a.endedAt) - Date.parse(b.endedAt) || a.id.localeCompare(b.id));
}

function mergeMastery(
  field: 'nodeMastery' | 'edgeMastery',
  local: ProgressState,
  remote: ProgressState,
  base: ProgressState | null,
  attempts: AttemptRecord[],
) {
  const priorIds = new Set(base?.recentAttempts.map(a => a.id));
  const localIds = new Set(local.recentAttempts.map(a => a.id));
  const remoteIds = new Set(remote.recentAttempts.map(a => a.id));
  const changes = new Map<string, AttemptRecord[]>();
  for (const attempt of attempts) {
    if (priorIds.has(attempt.id)) continue;
    const { tokenId, transitionFromTokenId } = attempt;
    if (field === 'edgeMastery' && !transitionFromTokenId) continue;
    const key = field === 'edgeMastery' && transitionFromTokenId
      ? edgeMasteryKey(transitionFromTokenId, tokenId)
      : tokenId;
    const records = changes.get(key) ?? [];
    records.push(attempt);
    changes.set(key, records);
  }

  const merged = { ...remote[field] };
  for (const [key, ours] of Object.entries(local[field])) {
    const theirs = remote[field][key];
    if (!theirs) {
      merged[key] = ours;
      continue;
    }
    const before = base?.[field][key];
    if (ours.attempts === before?.attempts) continue;
    if (theirs.attempts === before?.attempts) {
      merged[key] = ours;
      continue;
    }
    const records = changes.get(key) ?? [];
    // A retry can see attempts already present on both sides of the merge.
    const shared = records.filter(a => localIds.has(a.id) && remoteIds.has(a.id));
    if (shared.length === records.length && ours.attempts === theirs.attempts
      && ours.successes === theirs.successes && ours.lastSeenAt === theirs.lastSeenAt) continue;
    const count = (success: boolean) => {
      const total = (stat: MasteryStat) => success ? stat.successes : stat.attempts - stat.successes;
      const known = records.filter(a => a.success === success).length;
      const prior = before ? total(before) : 0;
      const overlap = shared.filter(a => a.success === success).length;
      // Without a common snapshot, the older counts may refer to the same
      // practice. Only add what the distinct attempt IDs can substantiate.
      return Math.max(total(ours), total(theirs), prior + known,
        base ? total(ours) + total(theirs) - prior - overlap : 0);
    };
    const successes = count(true);
    const attempts = successes + count(false);
    // A complete copy is authoritative even when a partial copy has the
    // same lastSeenAt, or a device has since adjusted its clock.
    if (attempts === theirs.attempts) continue;
    if (attempts === ours.attempts) {
      merged[key] = ours;
      continue;
    }
    const latest = Date.parse(ours.lastSeenAt) > Date.parse(theirs.lastSeenAt) ? ours : theirs;
    let stat = latest;
    if (attempts === (before?.attempts ?? 0) + records.length) {
      // Replay concurrent edits in time order when the capped histories
      // still contain every new event needed for the moving averages.
      let replayed = before;
      for (const record of records) {
        replayed = updateMasteryStat(replayed, {
          ...record, timingBucket: 'on_time', timingDeltaMs: 0, matchedRequired: 0, errors: [],
        }, record.at);
      }
      stat = replayed ?? latest;
    }
    merged[key] = { ...stat, attempts, successes, lastSeenAt: latest.lastSeenAt };
  }
  return merged;
}

export function mergeProgress(
  local: ProgressState, remote: ProgressState, base: ProgressState | null, source: 'cloud' | 'device' = 'cloud',
): ProgressState {
  const defaults = normalizeProgressState({});
  const ours = normalizeProgressState(local);
  const theirs = normalizeProgressState(remote);
  const previous = base && normalizeProgressState(base);
  const settings = mergePreferences(ours.settings, theirs.settings, previous?.settings ?? null, defaults.settings);
  const exerciseConfig = mergePreferences(
    ours.exerciseConfig, theirs.exerciseConfig, previous?.exerciseConfig ?? null, defaults.exerciseConfig,
  );
  exerciseConfig.practiceOrder = mergePreferences(
    ours.exerciseConfig.practiceOrder ?? {}, theirs.exerciseConfig.practiceOrder ?? {},
    previous?.exerciseConfig.practiceOrder ?? null, defaults.exerciseConfig.practiceOrder ?? {},
  );
  if (previous) {
    const a = ours.exerciseConfig;
    const b = theirs.exerciseConfig;
    const prior = previous.exerciseConfig;
    exerciseConfig.excludedScaleIds = mergeExclusions(a.excludedScaleIds, b.excludedScaleIds, prior.excludedScaleIds);
    exerciseConfig.excludedProgressionIds = mergeExclusions(
      a.excludedProgressionIds, b.excludedProgressionIds, prior.excludedProgressionIds,
    );
    if (a.skipped && b.skipped && a.skipped.day === b.skipped.day) {
      exerciseConfig.skipped = {
        day: a.skipped.day,
        exercises: mergeExclusions(a.skipped.exercises, b.skipped.exercises, prior.skipped?.exercises),
      };
    }
  }

  const byId = new Map([...ours.recentAttempts, ...theirs.recentAttempts].map(a => [a.id, a]));
  const recentAttempts = [...byId.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  const sessionHistory = mergeSessions(ours.sessionHistory, theirs.sessionHistory, previous?.sessionHistory ?? []);
  const lastSessionAt = [ours.lastSessionAt, theirs.lastSessionAt, recentAttempts.at(-1)?.at, sessionHistory.at(-1)?.endedAt]
    .filter((at): at is string => !!at)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

  // Apply the store's history caps only after accounting for all visible attempts.
  return normalizeProgressState({
    exerciseConfig,
    // Another tab on this device can edit the input preferences too. A cloud
    // save only contains placeholders for them and must never override them.
    settings: source === 'device' ? settings : {
      ...settings,
      midiInputId: ours.settings.midiInputId,
      inputMode: ours.settings.inputMode,
      playInputNotes: ours.settings.playInputNotes,
    },
    unlocksByLane: mergeUnlocks(ours.unlocksByLane, theirs.unlocksByLane),
    recentAttempts,
    sessionHistory,
    lastSessionAt,
    nodeMastery: mergeMastery('nodeMastery', ours, theirs, previous, recentAttempts),
    edgeMastery: mergeMastery('edgeMastery', ours, theirs, previous, recentAttempts),
    schemaVersion: defaults.schemaVersion,
  });
}
