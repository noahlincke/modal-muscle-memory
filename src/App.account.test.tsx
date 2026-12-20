import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';
import { PreviewPlayback } from './lib/audio/previewPlayback';
import { getSupabaseClient } from './lib/auth/supabaseClient';
import type { RemoteSave } from './lib/auth/progressSync';
import { createDefaultProgressState, loadProgressState, saveProgressState } from './lib/storage/progressStore';
import type { ProgressState } from './types/progress';

const mocks = vi.hoisted(() => ({
  listener: vi.fn<(event: string, session: { user: { id: string; email: string } } | null) => void>(),
  load: vi.fn(async (): Promise<RemoteSave | null> => null),
  save: vi.fn(async (_client: unknown, _id: string, progress: ProgressState) => ({ progress, updatedAt: 'v1' })),
  verify: vi.fn(async () => ({ error: null })),
  signOut: vi.fn(async () => ({ error: null })),
}));
vi.mock('./components/NotationStrip', () => ({ NotationStrip: () => null }));
vi.mock('./lib/audio/audioUnlock', () => ({ setupAudioUnlock: () => {}, unlockAudio: () => {} }));
vi.mock('./lib/audio/instruments', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/audio/instruments')>(),
  createInstrument: () => ({
    noteOn: vi.fn(), noteOff: vi.fn(), setSustain: vi.fn(), setVolume: vi.fn(), releaseAll: vi.fn(), dispose: vi.fn(),
  }),
}));
vi.mock('./lib/auth/progressSync', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/auth/progressSync')>(),
  loadRemoteProgress: mocks.load,
  saveRemoteProgress: mocks.save,
}));
vi.mock('./lib/auth/supabaseClient', () => ({
  getSupabaseClient: vi.fn(() => ({ auth: {
    onAuthStateChange: (callback: typeof mocks.listener) => {
      mocks.listener = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    },
    verifyOtp: mocks.verify,
    signOut: mocks.signOut,
  } })),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function openAccount() {
  fireEvent.click(screen.getByRole('button', { name: 'Practice settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Account preferences' }));
}

it('keeps guest practice private until confirmed, signs in by code and keeps the same session on refresh', async () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const guest = createDefaultProgressState();
  guest.settings.tempo = 127;
  saveProgressState(guest);
  render(<App />);
  openAccount();
  expect(mocks.load).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'reader@example.org' } });
  fireEvent.change(screen.getByLabelText('Email code'), { target: { value: '12345678' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in & sync' }));
  await waitFor(() => expect(mocks.verify).toHaveBeenCalledWith({ email:'reader@example.org', type:'email', token:'12345678' }));
  const session = { user: { id: 'a', email: 'reader@example.org' } };
  act(() => {
    mocks.listener('SIGNED_IN', session);
    mocks.listener('INITIAL_SESSION', session);
  });
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
  expect(loadProgressState('a').settings.tempo).not.toBe(127);
  act(() => mocks.listener('TOKEN_REFRESHED', session));
  openAccount();
  fireEvent.click(screen.getByText('Import guest practice…'));
  expect(mocks.load).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Merge into reader@example.org'));
  await waitFor(() => expect(loadProgressState('a').settings.tempo).toBe(127));
  fireEvent.click(screen.getByText('Sign Out'));
  expect(mocks.signOut).toHaveBeenCalledWith({ scope:'local' });
  act(() => mocks.listener('SIGNED_OUT', null));
  openAccount();
  expect(screen.getByText('Local only')).toBeVisible();
});

it('recovers an initially unavailable account on refresh without interrupting same-user practice', async () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const session = { user: { id: 'a', email: 'reader@example.org' } };
  render(<App />);
  act(() => mocks.listener('INITIAL_SESSION', null));
  expect(mocks.load).not.toHaveBeenCalled();
  act(() => mocks.listener('TOKEN_REFRESHED', session));
  await waitFor(() => expect(mocks.load).toHaveBeenCalledWith(expect.anything(), 'a'));
  openAccount();
  expect(screen.getByText(/Signed in as reader@example.org/)).toBeVisible();
  act(() => mocks.listener('TOKEN_REFRESHED', { user: { ...session.user } }));
  expect(screen.getByText(/Signed in as reader@example.org/)).toBeVisible();
  expect(mocks.load).toHaveBeenCalledTimes(1);
});

it('replaces a live Guided phrase with the restored F-only flashcard and plays it at the saved tempo', async () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const remote = deferred<RemoteSave>();
  mocks.load.mockReturnValueOnce(remote.promise);
  const preview = vi.spyOn(PreviewPlayback.prototype, 'playPhrase').mockResolvedValue();
  const local = createDefaultProgressState();
  local.exerciseConfig.keySet = 'custom';
  local.exerciseConfig.includedKeyRoots = ['Bb'];
  saveProgressState(local, 'a');
  render(<App />);
  act(() => mocks.listener('SIGNED_IN', { user: { id: 'a', email: 'reader@example.org' } }));
  await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
  const play = () => fireEvent.click(screen.getByRole('button', { name: 'Reference playback' }));
  play();
  expect(preview.mock.calls[0][0]).toMatchObject({ tonic: 'Bb', tempo: 78 });

  const progress = createDefaultProgressState();
  progress.exerciseConfig.mode = 'chord_flashcards';
  progress.exerciseConfig.keySet = 'custom';
  progress.exerciseConfig.includedKeyRoots = ['F'];
  progress.settings.tempo = 136;
  await act(async () => remote.resolve({ progress, updatedAt: 'v1' }));
  expect(screen.getByRole('button', { name: 'Choose current key' })).toHaveTextContent('F');
  play();
  const restored = preview.mock.calls[1][0];
  expect(restored).toMatchObject({ tonic: 'F', tempo: 136 });
  expect(restored.events).toHaveLength(1);
  expect(restored.events[0].id).toContain(':flashcard:');
});

it('updates the tempo of a manual selection without drawing another exercise', async () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const remote = deferred<RemoteSave>();
  mocks.load.mockReturnValueOnce(remote.promise);
  const preview = vi.spyOn(PreviewPlayback.prototype, 'playPhrase').mockResolvedValue();
  render(<App />);
  act(() => mocks.listener('SIGNED_IN', { user: { id: 'a', email: 'reader@example.org' } }));
  await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  const play = screen.getByRole('button', { name: 'Reference playback' });
  fireEvent.click(play);
  const selected = preview.mock.calls[0][0];
  expect(selected.selection).toBe('manual');

  const progress = createDefaultProgressState();
  progress.settings.tempo = 109;
  await act(async () => remote.resolve({ progress, updatedAt: 'v1' }));
  fireEvent.click(play);
  expect(preview.mock.calls[1][0]).toEqual({ ...selected, tempo: 109 });
});

it('keeps the current scale across an unrelated save update', async () => {
  const remote = deferred<RemoteSave>();
  mocks.load.mockReturnValueOnce(remote.promise);
  const progress = createDefaultProgressState();
  progress.exerciseConfig.mode = 'scale';
  saveProgressState(progress, 'a');
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  render(<App />);
  act(() => mocks.listener('SIGNED_IN', { user: { id: 'a', email: 'reader@example.org' } }));
  await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
  const key = screen.getByRole('button', { name: 'Choose current key' });
  const exercise = screen.getByRole('button', { name: 'Choose current exercise' });
  const initial = [key.textContent, exercise.textContent];
  random.mockReturnValue(0.999);
  progress.settings.volume = 0.2;
  await act(async () => remote.resolve({ progress, updatedAt: 'v1' }));
  expect(loadProgressState('a').settings.volume).toBe(0.2);
  expect([key.textContent, exercise.textContent]).toEqual(initial);
});

it('applies another tab’s key change when saving a local tempo edit', async () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const progress = createDefaultProgressState();
  progress.exerciseConfig.keySet = 'custom';
  progress.exerciseConfig.includedKeyRoots = ['C'];
  saveProgressState(progress);
  render(<App />);
  expect(screen.getByRole('button', { name: 'Choose current key' })).toHaveTextContent('C');
  progress.exerciseConfig.includedKeyRoots = ['F'];
  saveProgressState(progress);
  fireEvent.click(screen.getByRole('button', { name: 'Practice settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sound preferences' }));
  fireEvent.click(screen.getByRole('button', { name: 'Faster tempo' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Choose current key' })).toHaveTextContent('F'));
  expect(loadProgressState().settings.tempo).toBe(79);
});

it('lets only the current account bind a shared MIDI input when the first permission request finishes last', async () => {
  const first = deferred<MIDIAccess>();
  const second = deferred<MIDIAccess>();
  const requestMIDIAccess = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  vi.stubGlobal('navigator', { requestMIDIAccess, userAgent: 'test' });
  const input = { id: 'piano', state: 'connected', onmidimessage: null } as unknown as MIDIInput;
  const access = { inputs: new Map([[input.id, input]]) } as unknown as MIDIAccess;
  const progress = createDefaultProgressState();
  progress.settings.inputMode = 'midi';
  saveProgressState(progress, 'a');
  saveProgressState(progress, 'b');
  render(<App />);
  act(() => mocks.listener('SIGNED_IN', { user: { id: 'a', email: 'a@example.org' } }));
  act(() => mocks.listener('SIGNED_IN', { user: { id: 'b', email: 'b@example.org' } }));
  expect(requestMIDIAccess).toHaveBeenCalledTimes(2);
  await act(async () => second.resolve(access));
  const listener = input.onmidimessage;
  expect(listener).toBeTypeOf('function');
  await act(async () => first.resolve(access));
  expect(input.onmidimessage).toBe(listener);

  act(() => {
    // A chromatic cluster includes every required pitch, so it submits immediately.
    for (let note = 60; note < 72; note++) {
      input.onmidimessage!({ data: Uint8Array.of(0x90, note, 90), timeStamp: performance.now() } as MIDIMessageEvent);
    }
  });
  expect(loadProgressState('a').recentAttempts).toHaveLength(0);
  expect(loadProgressState('b').recentAttempts.length).toBeGreaterThan(0);
});

it('does not open the microphone when permission is reported after unmount', async () => {
  const permission = deferred<{ state: string }>();
  const query = vi.fn(() => permission.promise);
  const getUserMedia = vi.fn();
  vi.stubGlobal('navigator', { permissions: { query }, mediaDevices: { getUserMedia }, userAgent: 'test' });
  vi.stubGlobal('AudioContext', class {});
  const progress = createDefaultProgressState();
  progress.settings.inputMode = 'mic';
  saveProgressState(progress);
  const app = render(<App />);
  expect(query).toHaveBeenCalledWith({ name: 'microphone' });
  app.unmount();
  await act(async () => permission.resolve({ state: 'granted' }));
  expect(getUserMedia).not.toHaveBeenCalled();
});

it('keeps recovery available in Account after dismissing the hint without a cloud client', async () => {
  vi.mocked(getSupabaseClient).mockReturnValueOnce(null);
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const legacy = createDefaultProgressState();
  legacy.exerciseConfig.mode = 'scale';
  legacy.exerciseConfig.keySet = 'custom';
  legacy.exerciseConfig.includedKeyRoots = ['F'];
  localStorage.setItem('modal-muscle-memory-progress', JSON.stringify(legacy));
  render(<App />);
  const hint = screen.getByText(/Older practice is saved on this device/);
  expect(hint).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(hint).not.toBeInTheDocument();
  openAccount();
  expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Recover older practice…' }));
  expect(loadProgressState().exerciseConfig.mode).toBe('guided');
  fireEvent.click(screen.getByRole('button', { name: 'Recover to guest practice' }));
  await screen.findByText('Older practice added to guest practice on this device.');
  expect(loadProgressState().exerciseConfig.mode).toBe('scale');
  expect(screen.getByRole('button', { name: 'Choose current key' })).toHaveTextContent('F');
  expect(mocks.load).not.toHaveBeenCalled();
});
