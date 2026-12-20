import { act, cleanup, renderHook } from '@testing-library/react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProgressState } from '../../types/progress';
import { createDefaultProgressState, loadProgressState, saveProgressState, storedProgress } from '../storage/progressStore';
import { loadRemoteProgress, portableProgress, saveRemoteProgress } from './progressSync';
import { usePracticeSave } from './usePracticeSave';

vi.mock('./progressSync', async importOriginal => ({
  ...await importOriginal<typeof import('./progressSync')>(),
  loadRemoteProgress: vi.fn(),
  saveRemoteProgress: vi.fn(),
}));
const read = vi.mocked(loadRemoteProgress);
const write = vi.mocked(saveRemoteProgress);
const client = {} as SupabaseClient;

function tab(id?: string) {
  let progress = loadProgressState(id);
  const current = () => progress;
  const apply = (next: ProgressState) => { progress = next; };
  const hook = renderHook(() => usePracticeSave(id ? client : null, id, current, apply));
  return {
    ...hook, current,
    edit(settings: Partial<ProgressState['settings']>) {
      act(() => {
        hook.result.current.commitProgress({ ...progress, settings: { ...progress.settings, ...settings } });
      });
    },
  };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('tabs sharing a device save', () => {
  it('rereads inside the per-user Web Lock and retains queued edits across unmount', async () => {
    vi.useFakeTimers();
    const waiting: (() => void)[] = [];
    const request = vi.fn((_name: string, operation: () => unknown) =>
      new Promise(resolve => waiting.push(() => resolve(operation()))));
    vi.stubGlobal('navigator', { locks: { request } });
    const first = tab('one');
    const second = tab('one');
    first.edit({ tempo: 118 });
    second.edit({ volume: 0.25 });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
    expect(storedProgress('one')).toBeNull();
    expect(first.current().settings.tempo).toBe(118);
    second.unmount();
    await act(async () => { waiting.forEach(release => release()); });
    expect(loadProgressState('one').settings).toMatchObject({ tempo: 118, volume: 0.25 });
    expect(storedProgress()).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it.each(['one', undefined])('preserves both offline edits after all tabs close (id %s)', id => {
    vi.useFakeTimers();
    const first = tab(id);
    const second = tab(id);
    first.edit({ tempo: 118, inputMode: 'midi', midiInputId: 'piano' });
    second.edit({ volume: 0.25 });
    first.unmount();
    second.unmount();
    expect(loadProgressState(id).settings).toMatchObject({
      tempo: 118, volume: 0.25, inputMode: 'midi', midiInputId: 'piano',
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps an edit in memory through a failed write and merges it on the next save', () => {
    const first = tab();
    const second = tab();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    first.edit({ tempo: 118 });
    expect(first.result.current.status).toBe('storage');
    second.edit({ volume: 0.25 });
    first.edit({ instrument: 'grand' });
    expect(first.result.current.status).toBe('local');
    expect(loadProgressState().settings).toMatchObject({ tempo: 118, volume: 0.25, instrument: 'grand' });
  });

  it('includes another tab’s pending work before submission and when the acknowledgement arrives', async () => {
    vi.useFakeTimers();
    let remote = portableProgress(createDefaultProgressState());
    saveProgressState(remote, 'one', true);
    const first = tab('one');
    const second = tab('one');
    first.edit({ tempo: 118 });
    second.edit({ volume: 0.25 });
    read.mockImplementation(async () => ({ progress: remote, updatedAt: 'v1' }));
    write.mockImplementation(async (_client, _id, progress) => {
      if (write.mock.calls.length === 1) second.edit({ tempo: 78, instrument: 'grand' });
      remote = progress;
      return { progress, updatedAt: 'v2' };
    });
    await act(async () => { await first.result.current.syncNow(); });
    expect(write.mock.calls[0][2].settings).toMatchObject({ tempo: 118, volume: 0.25 });
    const expected = { tempo: 78, volume: 0.25, instrument: 'grand' };
    expect(loadProgressState('one').settings).toMatchObject(expected);
    expect(storedProgress('one', true)?.settings).toMatchObject(expected);
    expect(remote.settings).toMatchObject(expected);
  });

  it.each(['read', 'write'])('discards a late cloud %s after another tab advances the baseline', async stage => {
    vi.useFakeTimers();
    let remote = portableProgress(createDefaultProgressState());
    saveProgressState(remote, 'one', true);
    const first = tab('one');
    const second = tab('one');
    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    let started!: () => void;
    const inFlight = new Promise<void>(resolve => { started = resolve; });
    read.mockImplementation(async () => {
      const snapshot = remote;
      if (stage === 'read' && read.mock.calls.length === 1) {
        started();
        await delayed;
      }
      return { progress: snapshot, updatedAt: 'v1' };
    });
    write.mockImplementation(async (_client, _id, progress) => {
      remote = progress;
      if (stage === 'write' && write.mock.calls.length === 1) {
        started();
        await delayed;
      }
      return { progress, updatedAt: 'v2' };
    });
    if (stage === 'write') first.edit({ tempo: 112 });
    await act(async () => {
      const pending = first.result.current.syncNow();
      await inFlight;
      second.edit({ tempo: 118 });
      await second.result.current.syncNow();
      release();
      await pending;
    });
    expect(first.current().settings.tempo).toBe(118);
    expect(remote.settings.tempo).toBe(118);
    expect(loadProgressState('one').settings.tempo).toBe(118);
    expect(storedProgress('one', true)?.settings.tempo).toBe(118);
  });

  it('uses the latest shared baseline for a stale tab and preserves another device’s unrelated changes', async () => {
    vi.useFakeTimers();
    let remote = portableProgress(createDefaultProgressState());
    const first = tab('one');
    const second = tab('one');
    read.mockImplementation(async () => ({ progress: remote, updatedAt: 'v1' }));
    write.mockImplementation(async (_client, _id, progress) => {
      remote = progress;
      return { progress, updatedAt: 'v2' };
    });
    first.edit({ tempo: 118 });
    await act(async () => { await first.result.current.syncNow(); });
    remote = { ...remote, settings: { ...remote.settings, tempo: 129 } };
    second.edit({ volume: 0.25 });
    await act(async () => { await second.result.current.syncNow(); });
    expect(remote.settings).toMatchObject({ tempo: 129, volume: 0.25 });
    expect(loadProgressState('one').settings).toMatchObject({ tempo: 129, volume: 0.25 });
  });
});
