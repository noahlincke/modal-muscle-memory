import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountSync } from './accountSync';
import { loadRemoteProgress, portableProgress, saveRemoteProgress } from './progressSync';
import { createDefaultProgressState, loadProgressState, saveProgressState, storedProgress } from '../storage/progressStore';

vi.mock('./progressSync', async importOriginal => ({
  ...await importOriginal<typeof import('./progressSync')>(),
  loadRemoteProgress: vi.fn(),
  saveRemoteProgress: vi.fn(),
}));
const read = vi.mocked(loadRemoteProgress);
const write = vi.mocked(saveRemoteProgress);
const client = {} as SupabaseClient;

function setup() {
  let local = loadProgressState('one');
  const status = vi.fn();
  const sync = accountSync(client, 'one', () => local, next => { local = next; }, status);
  return { sync, status, current: () => local, edit: (tempo: number) => {
    local = { ...local, settings: { ...local.settings, tempo } };
    saveProgressState(local, 'one');
    sync.changed();
  } };
}

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('account save lifecycle', () => {
  it('never seeds an account from a guest or another account, including after a reload', async () => {
    const guest = createDefaultProgressState();
    guest.settings.tempo = 135;
    saveProgressState(guest);
    saveProgressState(guest, 'two');
    const { sync, status } = setup();
    read.mockResolvedValue(null);
    write.mockImplementation(async (_c, _id, progress) => ({ progress, updatedAt: 'v1' }));
    await sync.sync();
    expect(write.mock.calls[0][2].settings.tempo).toBe(createDefaultProgressState().settings.tempo);
    expect(status).toHaveBeenLastCalledWith('synced');
    expect(loadProgressState().settings.tempo).toBe(135);
    expect(loadProgressState('two').settings.tempo).toBe(135);
    expect(loadProgressState('one').settings.tempo).not.toBe(135);
    sync.stop();
  });

  it('stops a late read at sign-out', async () => {
    const { sync } = setup();
    read.mockResolvedValue(null);
    const promise = sync.sync();
    sync.stop();
    await promise;
    expect(write).not.toHaveBeenCalled();
    expect(storedProgress('one')).toBeNull();
  });

  it('does not upload after a failed read and retains pending work for reconnect', async () => {
    const first = setup();
    first.edit(114);
    read.mockRejectedValueOnce(new Error('offline'));
    await first.sync.sync();
    first.sync.stop();
    expect(write).not.toHaveBeenCalled();
    expect(first.status).toHaveBeenLastCalledWith('error');
    const second = setup();
    read.mockResolvedValue(null);
    write.mockImplementation(async (_c, _id, progress) => ({ progress, updatedAt: 'v1' }));
    await second.sync.sync();
    expect(write.mock.calls[0][2].settings.tempo).toBe(114);
    expect(second.status).toHaveBeenLastCalledWith('synced');
    second.sync.stop();
  });

  it('rereads a racing device and merges it before retrying', async () => {
    const { sync, current, edit } = setup();
    edit(103);
    const other = createDefaultProgressState();
    other.settings.volume = 0.26;
    read.mockResolvedValueOnce(null).mockResolvedValue({ progress: other, updatedAt: 'v1' });
    write.mockResolvedValueOnce(null).mockImplementation(async (_c, _id, progress) => ({ progress, updatedAt: 'v2' }));
    await sync.sync();
    expect(write.mock.calls.map(call => call[3])).toEqual([null, 'v1']);
    expect(current().settings).toMatchObject({ tempo: 103, volume: 0.26 });
    sync.stop();
  });

  it('serializes a local edit during a pending write and keeps both edits', async () => {
    const { sync, current, edit, status } = setup();
    edit(102);
    let persisted = portableProgress(createDefaultProgressState());
    persisted.settings.volume = 0.28;
    read.mockImplementation(async () => ({ progress: persisted, updatedAt: 'v1' }));
    write.mockImplementation(async (_c, _id, progress) => {
      if (write.mock.calls.length === 1) {
        edit(117);
        void sync.sync();
      }
      persisted = progress;
      return { progress, updatedAt: 'v2' };
    });
    await sync.sync();
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith('synced'));
    expect(write.mock.calls.map(c => c[2].settings.tempo)).toEqual([102, 117]);
    expect(current().settings).toMatchObject({ tempo:117, volume:0.28 });
    sync.stop();
  });

  it('reports a failed device save instead of claiming success', async () => {
    const { sync, status } = setup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    read.mockResolvedValue(null);
    write.mockImplementation(async (_c, _id, progress) => ({ progress, updatedAt: 'v1' }));
    await sync.sync();
    expect(status).toHaveBeenLastCalledWith('storage');
    sync.stop();
  });
});
