import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePracticeSave } from '../lib/auth/usePracticeSave';
import { loadRemoteProgress, saveRemoteProgress } from '../lib/auth/progressSync';
import {
  createDefaultProgressState, legacyRecoveryState, loadProgressState, saveProgressState, storedProgress,
} from '../lib/storage/progressStore';
import type { ProgressState } from '../types/progress';
import { AccountControls } from './AccountControls';

vi.mock('../lib/auth/progressSync', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/auth/progressSync')>(),
  loadRemoteProgress: vi.fn(),
  saveRemoteProgress: vi.fn(),
}));

const legacyKey = 'modal-muscle-memory-progress';
const original = JSON.stringify({
  schemaVersion: 9, settings: { tempo: 112, inputMode: 'midi', midiInputId: 'private' },
  sessionHistory: [{
    id: 'older-session', mode: 'guided', curriculumPresetId: 'major_foundations', lane: 'ionian',
    startedAt: '2026-03-01T09:00:00Z', endedAt: '2026-03-01T09:02:00Z', phraseIds: ['p'],
    accuracy: 0.9, medianTransitionLatencyMs: 250,
  }],
});
const write = vi.mocked(saveRemoteProgress);

function showAccount(id?: string) {
  let state = loadProgressState(id);
  const current = () => state;
  const apply = (next: ProgressState) => { state = next; };
  const client = id ? {} as SupabaseClient : null;
  function Settings() {
    const save = usePracticeSave(client, id, current, apply);
    return <AccountControls account={{ ...save, client, email: id && id + '@example.org' }} />;
  }
  return render(<Settings />);
}

beforeEach(() => {
  localStorage.setItem(legacyKey, original);
  vi.mocked(loadRemoteProgress).mockResolvedValue(null);
  write.mockImplementation(async (_client, _id, progress) => ({ progress, updatedAt: 'v1' }));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it('offers explicit local recovery without Supabase and merges without erasing newer guest progress', async () => {
  const guest = createDefaultProgressState();
  guest.settings.volume = 0.3;
  guest.unlocksByLane.ionian.roots.push('F');
  saveProgressState(guest);
  showAccount();
  expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Recover older practice…'));
  expect(screen.getByText(/visible to anyone/)).toBeVisible();
  fireEvent.click(screen.getByText('Cancel'));
  expect(loadProgressState().sessionHistory).toHaveLength(0);
  expect(legacyRecoveryState().showRecovery).toBe(true);

  fireEvent.click(screen.getByText('Recover older practice…'));
  fireEvent.click(screen.getByText('Recover to guest practice'));
  expect(await screen.findByText(/Older practice added/)).toBeVisible();
  const merged = loadProgressState();
  expect(merged.settings).toMatchObject({ tempo: 112, volume: 0.3, inputMode: 'touch', midiInputId: null });
  expect(merged.unlocksByLane.ionian.roots).toContain('F');
  expect(merged.sessionHistory.map(session => session.id)).toEqual(['older-session']);
  expect(legacyRecoveryState()).toEqual({ hasLegacy: true, showRecovery: false });
  expect(localStorage.getItem(legacyKey)).toBe(original);
  expect(loadRemoteProgress).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it('never uploads the shared save until confirmed for a named account, leaving guest and other users isolated', async () => {
  const first = showAccount('one');
  await screen.findByText(/Synced/);
  expect(screen.queryByText('Import guest practice…')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Recover older practice…'));
  expect(screen.getByText(/syncs it to that account/)).toBeVisible();
  expect(write.mock.calls[0][2].sessionHistory).toHaveLength(0);
  expect(write.mock.calls[0][2].settings.tempo).toBe(78);
  expect(write).toHaveBeenCalledTimes(1);
  await act(async () => { fireEvent.click(screen.getByText('Recover into one@example.org')); });
  expect(write.mock.calls[1][1]).toBe('one');
  expect(write.mock.calls[1][2].sessionHistory[0].id).toBe('older-session');
  expect(write.mock.calls[1][2].settings).toMatchObject({ tempo: 112, midiInputId: null });
  first.unmount();
  showAccount('two');
  await screen.findByText(/Synced/);
  expect(write.mock.calls[2][1]).toBe('two');
  expect(write.mock.calls[2][2].sessionHistory).toHaveLength(0);
  expect(storedProgress()).toBeNull();
  expect(localStorage.getItem(legacyKey)).toBe(original);
});

it('leaves the hint and original intact if local recovery cannot be saved', async () => {
  showAccount();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  fireEvent.click(screen.getByText('Recover older practice…'));
  fireEvent.click(screen.getByText('Recover to guest practice'));
  expect(await screen.findByText(/Couldn’t save to this device/)).toBeVisible();
  expect(legacyRecoveryState().showRecovery).toBe(true);
  expect(localStorage.getItem(legacyKey)).toBe(original);
  expect(storedProgress()).toBeNull();
});

it('warns instead of recovering a newer save format as empty progress', async () => {
  localStorage.setItem(legacyKey, JSON.stringify({ schemaVersion: 9999 }));
  showAccount();
  fireEvent.click(screen.getByText('Recover older practice…'));
  fireEvent.click(screen.getByText('Recover to guest practice'));
  expect(await screen.findByText(/Couldn’t read that save/)).toBeVisible();
  expect(legacyRecoveryState().showRecovery).toBe(true);
  expect(storedProgress()).toBeNull();
});
