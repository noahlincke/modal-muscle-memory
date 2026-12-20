import { afterEach, expect, it, vi } from 'vitest';
import { ChordCapture } from './chordCapture';
import { MidiAccessController, type MidiInputSummary, type NativeMidi } from './midiAccess';
import { ScaleCapture } from './scaleCapture';

const keys: MidiInputSummary = { id: '1', name: 'Keys', manufacturer: '', state: 'connected' };

afterEach(() => {
  delete window.mmmMidi;
});

async function connect() {
  const bridge: NativeMidi = { inputs: [{ ...keys, id: '2' }, keys] };
  window.mmmMidi = bridge;
  const chord = new ChordCapture();
  const scale = new ScaleCapture();
  const panic = vi.fn(() => {
    chord.clear();
    scale.clear();
  });
  const controller = new MidiAccessController({
    onMessage(message) {
      chord.ingest(message);
      scale.ingest(message);
    },
    onPanic: panic,
  });
  expect(await controller.initialize('1')).toMatchObject({ ready: true, activeInputId: '1' });
  return { bridge, chord, scale, controller, panic };
}

it('routes only selected native keys through chord and scale sustain semantics', async () => {
  const { bridge, chord, scale } = await connect();
  bridge.receive!('2', [0x93, 61, 100]);
  bridge.receive!('1', [0x93, 60, 100]);
  bridge.receive!('1', [0x93, 64, 90]);
  bridge.receive!('1', [0xb3, 64, 127]);
  bridge.receive!('1', [0x83, 60, 16]);
  bridge.receive!('1', [0x93, 64, 0]);
  for (const capture of [chord, scale]) {
    expect([...capture.activeNoteNumbers]).toEqual([60, 64]);
    expect(capture.heldNoteNumbers.size).toBe(0);
  }
  bridge.receive!('1', [0xb3, 64, 0]);
  expect(chord.activeNoteNumbers.size).toBe(0);
  expect(scale.activeNoteNumbers.size).toBe(0);
});

it.each(['unplug', 'detach', 120, 123])('clears held, sustained and pending notes on %s', async (reason) => {
  const { bridge, chord, scale, controller, panic } = await connect();
  bridge.receive!('1', [0xb0, 64, 127]);
  bridge.receive!('1', [0x90, 60, 80]);
  bridge.receive!('1', [0x80, 60, 0]);
  bridge.receive!('1', [0x90, 64, 80]);
  if (reason === 'unplug') {
    bridge.inputs = [];
    bridge.refresh!();
    expect(controller.getState().ready).toBe(false);
    bridge.receive!('1', [0x90, 65, 80]);
  } else if (reason === 'detach') {
    controller.disconnect();
    expect(bridge.receive).toBeUndefined();
  } else {
    bridge.receive!('1', [0xb0, Number(reason), 0]);
  }
  expect(panic).toHaveBeenCalledOnce();
  for (const capture of [chord, scale]) {
    expect(capture.heldNoteNumbers.size).toBe(0);
    expect(capture.activeNoteNumbers.size).toBe(0);
    expect(capture.sustainPedalDown).toBe(false);
  }
  expect(chord.flush(performance.now() + 500)).toBeNull();
});
