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

it('moves from a lesson into ungraded Improv, saves the performance and replays without scoring', async () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const bridge = window.mmmMidi = { inputs: [keys] } as NonNullable<Window['mmmMidi']>;
  const { Band } = await import('./lib/improv/sound');
  const start = vi.spyOn(Band.prototype, 'start').mockResolvedValue(true);
  const time = vi.spyOn(Band.prototype, 'elapsed', 'get').mockReturnValue(1);
  try {
    const {container} = render(<App />);
    const lesson = container.querySelector('.lesson-shapes b')?.textContent;
    expect(lesson).toBeTruthy();
    const before = loadProgressState().nodeMastery;
    const click = (name:string) => fireEvent.click(screen.getByRole('button',{name}));
    click('Improv');
    expect(container.querySelector('.jam-title h2')?.textContent).toBe(lesson);
    click('Shapes');
    expect(container.querySelector('.jam-title')).toBeNull();
    click('Blank');
    expect(container.querySelector('.jam-wheel')).toBeNull();
    expect(screen.getByLabelText('Grand staff, 0 notes')).toBeInTheDocument();
    await act(async () => {click('Record');});
    act(() => {
      for (const midi of [60,64,67]) bridge.receive!('2', [0x90, midi, 100]);
      bridge.receive!('2', [0xb0, 64, 127]);
      for (const midi of [60,64,67]) bridge.receive!('2', [0x80, midi, 0]);
    });
    expect(screen.getByLabelText('Grand staff, 3 notes')).toBeInTheDocument();
    expect(container.querySelector('.is-hit-wrong')).toBeNull();
    click('Piano roll');
    expect(screen.getByLabelText('Piano roll, 3 notes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:/Stop/}));
    const [take] = JSON.parse(localStorage.getItem('pianogami.takes.v1.guest')!);
    expect(take.notes).toEqual([60,64,67].map(midi => expect.objectContaining({midi,end:1,velocity:100/127})));
    click('Practice');
    click('Improv');
    fireEvent.change(screen.getByLabelText('Local takes'), {target:{value:'0'}});
    await act(async () => {click('Replay');});
    expect(start).toHaveBeenLastCalledWith(undefined,0.5,take.notes);
    expect(loadProgressState().nodeMastery).toEqual(before);
    expect(attack).not.toHaveBeenCalled();
  } finally {
    start.mockRestore();
    time.mockRestore();
  }
});

it('remembers the local ink and key shape and keeps onscreen sound separate from MIDI echo', () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  window.mmmMidi = { inputs: [keys] };
  const button = (name: string) => screen.getByRole('button', { name });
  const first = render(<App />);
  fireEvent.click(button('Colors and display'));
  fireEvent.click(button('Iris'));
  fireEvent.click(button('Classic'));
  first.unmount();
  const second = render(<App />);
  expect(second.container.querySelector('.pg-app')).toHaveAttribute('data-keys', 'classic');
  fireEvent.click(button('Colors and display'));
  expect(button('Iris')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Classic')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(button('Sound preferences'));
  const touch = screen.getByRole('checkbox', { name: 'Onscreen keys' });
  const echo = screen.getByRole('checkbox', { name: 'Play MIDI through the app' });
  expect(touch).toBeChecked();
  expect(echo).not.toBeChecked();
  fireEvent.click(echo);
  fireEvent.click(touch);
  expect(touch).not.toBeChecked();
  expect(echo).toBeChecked();
});

it('plays simultaneous Explore keys through the selected instrument, independent of MIDI echo', () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  window.mmmMidi = { inputs: [keys] };
  const { container } = render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
  const chord = [60, 62, 64, 67, 69].map(n => container.querySelector(`.pg-keys [data-midi="${n}"]`)!);
  chord.forEach((key, i) => fireEvent.pointerDown(key, { pointerId: i + 1, pointerType: 'touch' }));
  expect(attack).toHaveBeenCalledTimes(5);
  for (const key of chord) expect(key).toHaveAttribute('data-playing', 'true');
  chord.forEach((key, i) => fireEvent.pointerUp(key, { pointerId: i + 1, pointerType: 'touch' }));
  for (const key of chord) expect(key).toHaveAttribute('data-playing', 'false');
});
