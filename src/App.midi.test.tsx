import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';
import type { MidiInputSummary } from './lib/midi/midiAccess';
import { createDefaultProgressState, loadProgressState, saveProgressState } from './lib/storage/progressStore';
import { progressReview } from './lib/engine/progressReview';

const attack = vi.hoisted(() => vi.fn());
vi.mock('./lib/auth/supabaseClient', () => ({ getSupabaseClient: () => null }));
vi.mock('./components/NotationStrip', () => ({ NotationStrip: () => null }));
vi.mock('./lib/audio/audioUnlock', () => ({ setupAudioUnlock: () => {}, unlockAudio: () => {} }));
vi.mock('./lib/audio/instruments', async importOriginal => ({
  ...await importOriginal<typeof import('./lib/audio/instruments')>(),
  createInstrument: () => ({
    noteOn: attack, noteOff: vi.fn(), setSustain: vi.fn(), setVolume: vi.fn(), releaseAll: vi.fn(), dispose: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  delete window.mmmMidi;
  localStorage.clear();
  attack.mockClear();
});

const keys: MidiInputSummary = { id: '2', name: 'Digital Piano', manufacturer: '', state: 'connected', transport: 'local' };

it('auto-selects the attached piano, keeps its echo opt-in and honors a manual Touch override', () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const bridge = window.mmmMidi = { inputs: [] } as NonNullable<Window['mmmMidi']>;
  const attach = (inputs: MidiInputSummary[]) => act(() => {
    bridge.inputs = inputs;
    bridge.refresh!();
  });
  const note = (midi: number) => act(() => {
    bridge.receive!('2', [0x90, midi, 96]);
    bridge.receive!('2', [0x80, midi, 0]);
  });
  render(<App />);
  expect(screen.getByText('Touch')).toBeInTheDocument();
  act(() => {
    attach([{ ...keys, id: '1', name: 'Network', transport: 'network' }, keys]);
    note(58); // USB data can follow the source list before the next React render.
  });
  fireEvent.click(screen.getByText('MIDI · Digital Piano'));
  const echo = screen.getByRole('checkbox', { name: 'Play MIDI through the app' });
  expect(echo).not.toBeChecked();
  note(60);
  expect(attack).not.toHaveBeenCalled();
  fireEvent.click(echo);
  expect(echo).toBeChecked();
  act(() => bridge.receive!('2', [0xb0, 123, 0]));
  expect(echo).toBeChecked();
  note(61);
  expect(attack).toHaveBeenCalledTimes(1);
  fireEvent.click(echo);
  expect(echo).not.toBeChecked();
  note(62);
  expect(attack).toHaveBeenCalledTimes(1);
  fireEvent.click(echo);
  act(() => {
    attach([]);
    attach([keys]);
    note(63);
  });
  expect(attack).toHaveBeenCalledTimes(1);
  expect(echo).not.toBeChecked();
  attach([]);
  expect(screen.getByRole('checkbox', { name: 'Play my notes' })).toBeChecked();
  attach([keys]);
  expect(screen.getByRole('checkbox', { name: 'Play MIDI through the app' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Touch' }));
  attach([keys]);
  expect(screen.getByRole('checkbox', { name: 'Play my notes' })).toBeChecked();
});

it('restores Touch on native startup if the previous keyboard is absent', () => {
  const progress = createDefaultProgressState();
  progress.settings.inputMode = 'midi';
  saveProgressState(progress);
  window.mmmMidi = { inputs: [] };
  render(<App />);
  expect(screen.getByText('Touch')).toBeInTheDocument();
});

it('listens to muted MIDI for a Guided chord review and returns to scales when the chord is released', () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const progress = createDefaultProgressState();
  progress.exerciseConfig.mode = 'scale';
  const id = 'ionian:F:ii7:shell_137:0:v1';
  progress.nodeMastery[id] = {
    attempts: 2, successes: 1, accuracyEwma: 0.5, latencyEwmaMs: 500, lastSeenAt: new Date().toISOString(), intervalBucket: 0,
  };
  saveProgressState(progress);
  const bridge = window.mmmMidi = { inputs: [keys] } as NonNullable<Window['mmmMidi']>;
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Practice settings' }));
  fireEvent.click(screen.getByText(/View progress/));
  fireEvent.click(screen.getByRole('button', { name: /Practice Gm7 in Guided/ }));
  expect(loadProgressState().exerciseConfig.mode).toBe('guided');
  const review = progressReview(progress, { tokenIds: [id] });
  const notes = review.tokensById[review.events[0].chordTokenId].midiVoicing;
  act(() => {
    for (const note of notes) bridge.receive!('2', [0x90, note, 100]);
    for (const note of notes) bridge.receive!('2', [0x90, note, 0]);
  });
  expect(attack).not.toHaveBeenCalled();
  expect(loadProgressState().exerciseConfig.mode).toBe('scale');
});
