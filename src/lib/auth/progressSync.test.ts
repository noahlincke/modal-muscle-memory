import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { AttemptRecord, ProgressState, SessionRecord } from '../../types/progress';
import { applyMasteryUpdate } from '../engine/mastery';
import { createDefaultProgressState, normalizeProgressState, pushAttempt, pushSession } from '../storage/progressStore';
import { loadRemoteProgress, mergeProgress, portableProgress, saveRemoteProgress } from './progressSync';

function time(index: number) {
  return new Date(Date.UTC(2026, 5, 1, 12, 0, index)).toISOString();
}

function attempt(index: number, success = true): AttemptRecord {
  return {
    id: 'a' + index, at: time(index), lane: 'ionian', tokenId: 'I', transitionFromTokenId: 'V',
    success, accuracy: success ? 1 : 0, latencyMs: 300 + index, focusType: 'weak_node',
  };
}

function practice(state: ProgressState, record: AttemptRecord) {
  const updated = applyMasteryUpdate(state, record.tokenId, {
    ...record, timingBucket: 'on_time', timingDeltaMs: 0, matchedRequired: 0, errors: [],
  }, record.at, record.transitionFromTokenId);
  return pushAttempt(updated, record);
}

function session(index: number): SessionRecord {
  return {
    id: 's' + index, mode: 'guided', curriculumPresetId: 'major_foundations', lane: 'ionian',
    startedAt: time(index - 1), endedAt: time(index), phraseIds: ['p' + index],
    accuracy: 1, medianTransitionLatencyMs: 200,
  };
}

describe('progress merge', () => {
  it('uses remote preferences on first contact and imports local choices where the remote is at default', () => {
    const local = createDefaultProgressState();
    local.settings.tempo = 90;
    local.settings.instrument = 'epiano';
    local.exerciseConfig.mode = 'scale';
    local.exerciseConfig.rhythm = ['all'];
    local.exerciseConfig.practiceOrder = { scales: ['dorian', 'ionian'] };
    const remote = createDefaultProgressState();
    remote.settings.tempo = 110;
    remote.exerciseConfig.mode = 'improvisation';
    remote.exerciseConfig.practiceOrder = { keys: ['G', 'C'] };

    const merged = mergeProgress(local, remote, null);
    expect(merged.settings).toMatchObject({ tempo: 110, instrument: 'epiano' });
    expect(merged.exerciseConfig).toMatchObject({
      mode: 'improvisation', rhythm: ['all'],
      practiceOrder: { scales: ['dorian', 'ionian'], keys: ['G', 'C'] },
    });
  });

  it('keeps independent edits, explicit resets, and local choices on a simultaneous edit', () => {
    const base = createDefaultProgressState();
    base.settings.tempo = 92;
    base.exerciseConfig.mode = 'scale';
    const local = structuredClone(base);
    const remote = structuredClone(base);
    local.settings.tempo = 78;
    local.exerciseConfig.mode = 'guided';
    local.exerciseConfig.chainMovement = 20;
    remote.settings.volume = 0.75;
    remote.exerciseConfig.chainMovement = 30;
    remote.exerciseConfig.scaleOctaveSpan = 2;

    const merged = mergeProgress(local, remote, base);
    expect(merged.settings).toMatchObject({ tempo: 78, volume: 0.75 });
    expect(merged.exerciseConfig).toMatchObject({ mode: 'guided', chainMovement: 20, scaleOctaveSpan: 2 });
  });

  it('combines additions and removals to exclusions and skips on the same day', () => {
    const day = new Date().toDateString();
    const base = createDefaultProgressState();
    base.exerciseConfig.excludedScaleIds = ['ionian'];
    base.exerciseConfig.skipped = { day, exercises: ['ionian'] };
    const local = createDefaultProgressState();
    local.exerciseConfig.excludedScaleIds = ['lydian'];
    local.exerciseConfig.skipped = { day, exercises: ['dorian'] };
    const remote = createDefaultProgressState();
    remote.exerciseConfig.excludedScaleIds = ['ionian', 'phrygian'];
    remote.exerciseConfig.skipped = { day, exercises: ['ionian', 'aeolian'] };

    const { exerciseConfig } = mergeProgress(local, remote, base);
    expect(exerciseConfig.excludedScaleIds?.toSorted()).toEqual(['lydian', 'phrygian']);
    expect(exerciseConfig.skipped?.exercises.toSorted()).toEqual(['aeolian', 'dorian']);
  });

  it('keeps device settings private in either direction without changing either input', () => {
    const local = createDefaultProgressState();
    Object.assign(local.settings, { inputMode: 'midi', midiInputId: 'my-piano', playInputNotes: true });
    const remote = createDefaultProgressState();
    Object.assign(remote.settings, { inputMode: 'mic', midiInputId: 'old-piano', playInputNotes: false });
    const before = structuredClone([local, remote]);

    expect(portableProgress(local).settings).toMatchObject({ inputMode: 'touch', midiInputId: null, playInputNotes: false });
    expect(mergeProgress(local, remote, null).settings).toEqual(local.settings);
    expect(mergeProgress(remote, local, portableProgress(remote)).settings).toEqual(remote.settings);
    expect([local, remote]).toEqual(before);
  });

  it('unions unlocks by lane and retains the highest borrowed depth', () => {
    const local = createDefaultProgressState();
    const remote = createDefaultProgressState();
    local.unlocksByLane.ionian.roots.push('G');
    local.unlocksByLane.dorian.voicings.push('triad_root');
    remote.unlocksByLane.ionian.roots.push('F');
    remote.unlocksByLane.dorian.unlockedPackIds.push('new-pack');
    remote.unlocksByLane.ionian_aeolian_mixture.borrowedDepth = 2;
    const { unlocksByLane } = mergeProgress(local, remote, null);
    expect(unlocksByLane.ionian.roots.sort()).toEqual(['C', 'F', 'G']);
    expect(unlocksByLane.dorian.voicings).toContain('triad_root');
    expect(unlocksByLane.dorian.unlockedPackIds).toContain('new-pack');
    expect(unlocksByLane.ionian_aeolian_mixture.borrowedDepth).toBe(2);
  });

  it('deduplicates history by ID and retains the newest 300 attempts and 120 sessions', () => {
    const local = createDefaultProgressState();
    const remote = createDefaultProgressState();
    local.recentAttempts = Array.from({ length: 201 }, (_, i) => attempt(i));
    remote.recentAttempts = Array.from({ length: 151 }, (_, i) => attempt(i + 200));
    local.sessionHistory = Array.from({ length: 101 }, (_, i) => session(i));
    remote.sessionHistory = Array.from({ length: 51 }, (_, i) => session(i + 100));
    remote.lastSessionAt = time(150);
    const merged = mergeProgress(local, remote, null);
    expect(merged.recentAttempts).toEqual(Array.from({ length: 300 }, (_, i) => attempt(i + 51)));
    expect(merged.sessionHistory).toEqual(Array.from({ length: 120 }, (_, i) => session(i + 31)));
    expect(merged.lastSessionAt).toBe(time(350));
  });

  it('keeps an extended session and combines concurrent extensions without counting their common phrases twice', () => {
    const base = pushSession(createDefaultProgressState(), session(1));
    const local = pushSession(base, { ...session(2), accuracy: 0, medianTransitionLatencyMs: 500 });
    const remote = pushSession(base, { ...session(3), accuracy: 0.5, medianTransitionLatencyMs: 800 });
    expect(mergeProgress(base, local, null).sessionHistory).toEqual(local.sessionHistory);
    expect(mergeProgress(local, base, base).sessionHistory).toEqual(local.sessionHistory);

    const merged = mergeProgress(local, remote, base);
    expect(merged.sessionHistory).toHaveLength(1);
    expect(merged.sessionHistory[0]).toMatchObject({
      id: 's1', startedAt: time(0), endedAt: time(3), accuracy: 0.5, medianTransitionLatencyMs: 500,
    });
    expect(merged.sessionHistory[0].phraseIds).toEqual(['p1', 'p2', 'p3']);
    expect(mergeProgress(local, merged, base)).toEqual(merged);
  });

  it('replays distinct attempts on shared nodes and edges, retaining changes unique to either device', () => {
    const base = practice(createDefaultProgressState(), attempt(1));
    const local = practice(practice(base, attempt(3)), { ...attempt(4), tokenId: 'IV' });
    const remote = practice(practice(base, attempt(2, false)), { ...attempt(5), tokenId: 'vi' });
    const merged = mergeProgress(local, remote, base);
    const expected = practice(practice(base, attempt(2, false)), attempt(3));
    expect(merged.nodeMastery.I).toEqual(expected.nodeMastery.I);
    expect(merged.edgeMastery['V->I']).toEqual(expected.edgeMastery['V->I']);
    expect(merged.nodeMastery.IV).toEqual(local.nodeMastery.IV);
    expect(merged.nodeMastery.vi).toEqual(remote.nodeMastery.vi);
    expect(mergeProgress(local, merged, base)).toEqual(merged);
    expect(mergeProgress(merged, remote, base)).toEqual(merged);
    expect(mergeProgress(merged, local, base)).toEqual(merged);
    expect(mergeProgress(merged, merged, null)).toEqual(merged);
  });

  it('combines independent first-contact attempts and avoids summing unknown pre-sync history twice', () => {
    const local = practice(createDefaultProgressState(), attempt(1));
    const remote = practice(createDefaultProgressState(), attempt(2));
    expect(mergeProgress(local, remote, null).nodeMastery.I.attempts).toBe(2);

    local.nodeMastery.I = { ...local.nodeMastery.I, attempts: 450, successes: 400 };
    remote.nodeMastery.I = { ...remote.nodeMastery.I, attempts: 451, successes: 401 };
    expect(mergeProgress(local, remote, null).nodeMastery.I).toEqual(remote.nodeMastery.I);
  });

  it('adds only mastery deltas after history rolls over and keeps the latest moving averages', () => {
    const base = practice(createDefaultProgressState(), attempt(1));
    const local = practice(base, attempt(2, false));
    const remote = practice(base, attempt(3));
    local.recentAttempts = [];
    remote.recentAttempts = [];
    const merged = mergeProgress(local, remote, base);
    expect(merged.nodeMastery.I).toEqual({ ...remote.nodeMastery.I, attempts: 3, successes: 2 });
    expect(merged.edgeMastery['V->I']).toEqual({ ...remote.edgeMastery['V->I'], attempts: 3, successes: 2 });
    expect(mergeProgress(merged, merged, base)).toEqual(merged);
  });
});

// Exercise the installed PostgREST client with an entirely local transport.
function mockDatabase(body: unknown, status = 200) {
  const requests: Request[] = [];
  const client = createClient('https://progress.invalid', 'synthetic-key', {
    accessToken: async () => 'synthetic-token',
    global: {
      fetch: async (input, init) => {
        requests.push(new Request(input, init));
        return Response.json(body, { status });
      },
    },
  });
  return { client, requests };
}

describe('Supabase progress sync', () => {
  const version = '2026-06-01T12:00:00.123456+00:00';

  it('reads only the requested user, normalizes older saves and retains the exact database timestamp', async () => {
    const { client, requests } = mockDatabase([{
      progress_json: { settings: { tempo: 111, midiInputId: 'old-piano', inputMode: 'midi' } }, updated_at: version,
    }]);
    const result = await loadRemoteProgress(client, 'user-a');
    expect(result?.progress.settings).toMatchObject({ tempo: 111, inputMode: 'touch', midiInputId: null });
    expect(result?.progress.schemaVersion).toBe(createDefaultProgressState().schemaVersion);
    expect(result?.updatedAt).toBe(version);
    const url = new URL(requests[0].url);
    expect(url.pathname).toBe('/rest/v1/user_progress');
    expect(url.searchParams.get('user_id')).toBe('eq.user-a');
    expect(url.searchParams.get('select')).toBe('progress_json,updated_at');
    expect(await loadRemoteProgress(mockDatabase([]).client, 'user-a')).toBeNull();
  });

  it('inserts a missing row without upsert or device settings, returning the database version', async () => {
    const { client, requests } = mockDatabase({ updated_at: version }, 201);
    const local = createDefaultProgressState();
    local.settings.midiInputId = 'private-piano';
    Object.assign(local.settings, { oldDeviceLabel: 'private-piano' });
    local.settings.inputMode = 'midi';
    const saved = await saveRemoteProgress(client, 'user-a', local, null);
    expect(saved).toEqual({ progress: portableProgress(local), updatedAt: version });
    expect(requests[0].method).toBe('POST');
    expect(requests[0].headers.get('Prefer')).not.toContain('merge-duplicates');
    const row = await requests[0].json();
    expect(row.user_id).toBe('user-a');
    expect(row.progress_json).toEqual(JSON.parse(JSON.stringify(saved?.progress)));
    expect(JSON.stringify(row)).not.toContain('private-piano');
  });

  it('advances the version for a slow client clock and filters PATCH by user and the original timestamp', async () => {
    const { client, requests } = mockDatabase({ updated_at: time(1) });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(time(-60)));
    try {
      await saveRemoteProgress(client, 'user-a', normalizeProgressState({}), version);
    } finally {
      now.mockRestore();
    }
    expect(requests[0].method).toBe('PATCH');
    const url = new URL(requests[0].url);
    expect(url.searchParams.get('user_id')).toBe('eq.user-a');
    expect(url.searchParams.get('updated_at')).toBe('eq.' + version);
    expect(Date.parse((await requests[0].json()).updated_at)).toBeGreaterThan(Date.parse(version));
  });

  it('returns null on a concurrent insert or when the row no longer matches the update', async () => {
    const local = createDefaultProgressState();
    const insert = mockDatabase({ code: '23505', message: 'duplicate key' }, 409);
    const stale = mockDatabase({ code: 'PGRST116', details: 'The result contains 0 rows' }, 406);
    expect(await saveRemoteProgress(insert.client, 'user-a', local, null)).toBeNull();
    expect(await saveRemoteProgress(stale.client, 'user-a', local, version)).toBeNull();
    expect(insert.requests).toHaveLength(1);
    expect(stale.requests).toHaveLength(1);
  });

  it('refuses to overwrite future or malformed account saves', async () => {
    for (const progress_json of [null, [], { schemaVersion: 9999 }]) {
      const { client } = mockDatabase([{ progress_json, updated_at: version }]);
      await expect(loadRemoteProgress(client, 'user-a')).rejects.toThrow('Unsupported account save');
    }
  });

  it('surfaces access and database errors', async () => {
    const denied = mockDatabase({ code: '42501', message: 'denied' }, 403);
    const local = createDefaultProgressState();
    await expect(loadRemoteProgress(denied.client, 'user-a')).rejects.toMatchObject({ code: '42501' });
    await expect(saveRemoteProgress(denied.client, 'user-a', local, null)).rejects.toMatchObject({ code: '42501' });
    await expect(saveRemoteProgress(denied.client, 'user-a', local, version)).rejects.toMatchObject({ code: '42501' });
  });
});
