/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { PianoView } from './PianoView';

type PianoViewProps = ComponentProps<typeof PianoView>;

const baseProps: PianoViewProps = {
  tonic: null,
  mode: 'guided',
  clef: 'treble',
  minMidi: 21,
  maxMidi: 108,
  targetNotes: [],
  chordTonePitchClasses: [],
  currentScalePitchClasses: [],
  currentScaleGuideLabels: {},
  nextScalePitchClasses: [],
  nextScaleGuideLabels: {},
  activeNotes: new Set<number>(),
  highlightColor: '#0454d5',
};

function renderPiano(overrides: Partial<PianoViewProps> = {}) {
  const onNoteOn = vi.fn();
  const onNoteOff = vi.fn();
  const view = render(<PianoView {...baseProps} onNoteOn={onNoteOn} onNoteOff={onNoteOff} {...overrides} />);
  return { ...view, onNoteOn, onNoteOff };
}

function keyElement(midi: number): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-midi="${midi}"]`);
  if (!element) {
    throw new Error(`missing key ${midi}`);
  }
  return element;
}

afterEach(cleanup);

describe('PianoView pointer input', () => {
  it('sends noteOn on pointerdown and noteOff on pointerup', () => {
    const { onNoteOn, onNoteOff } = renderPiano();

    fireEvent.pointerDown(keyElement(60), { pointerId: 1, pointerType: 'touch', clientY: 8 });
    expect(onNoteOn).toHaveBeenCalledTimes(1);
    const [midi, velocity] = onNoteOn.mock.calls[0];
    expect(midi).toBe(60);
    expect(velocity).toBeGreaterThanOrEqual(0.55);
    expect(velocity).toBeLessThanOrEqual(0.9);

    fireEvent.pointerUp(keyElement(60), { pointerId: 1 });
    expect(onNoteOff).toHaveBeenCalledTimes(1);
    expect(onNoteOff).toHaveBeenCalledWith(60);
  });

  it('uses velocity 0.75 for mouse pointers', () => {
    const { onNoteOn } = renderPiano();

    fireEvent.pointerDown(keyElement(62), { pointerId: 1, pointerType: 'mouse' });
    expect(onNoteOn).toHaveBeenCalledWith(62, 0.75);
  });

  it('captures a five-finger chord and releases just the affected notes in any order', () => {
    const { onNoteOn, onNoteOff } = renderPiano();
    const stage = keyElement(60).closest<HTMLElement>('.piano-stage')!;
    stage.setPointerCapture = vi.fn();
    const chord = [60, 61, 64, 66, 69];
    for (const [index, midi] of chord.entries()) {
      fireEvent.pointerDown(keyElement(midi), { pointerId: index + 1, pointerType: 'touch', isPrimary: !index });
      expect(stage.setPointerCapture).toHaveBeenCalledWith(index + 1);
    }
    expect(onNoteOn.mock.calls.map(([midi]) => midi)).toEqual(chord);
    expect(stage.querySelectorAll('.is-pressed')).toHaveLength(5);

    fireEvent.lostPointerCapture(keyElement(60), { pointerId: 1 });
    expect(onNoteOff).not.toHaveBeenCalled();
    fireEvent.pointerCancel(stage, { pointerId: 3 });
    fireEvent.lostPointerCapture(stage, { pointerId: 3 });
    fireEvent.pointerUp(stage, { pointerId: 1 });
    fireEvent.lostPointerCapture(stage, { pointerId: 5 });
    expect(onNoteOff.mock.calls).toEqual([[64], [60], [69]]);
    expect(keyElement(61)).toHaveClass('is-pressed');
    expect(keyElement(66)).toHaveClass('is-pressed');
    fireEvent.pointerUp(stage, { pointerId: 4 });
    fireEvent.pointerUp(stage, { pointerId: 2 });
    expect(onNoteOff.mock.calls).toEqual([[64], [60], [69], [66], [61]]);
    expect(stage.querySelectorAll('.is-pressed')).toHaveLength(0);
  });

  it('glissandos via pointermove hit-testing with elementFromPoint', () => {
    const { onNoteOn, onNoteOff } = renderPiano();
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = (x) => keyElement(x < 25 ? 60 : 64);

    try {
      fireEvent.pointerDown(keyElement(60), { pointerId: 3, pointerType: 'touch', clientX: 10, clientY: 10 });
      expect(onNoteOn).toHaveBeenCalledWith(60, expect.any(Number));

      fireEvent.pointerMove(keyElement(60), { pointerId: 3, pointerType: 'touch', clientX: 40, clientY: 10 });
      expect(onNoteOff).toHaveBeenCalledTimes(1);
      expect(onNoteOff).toHaveBeenCalledWith(60);
      expect(onNoteOn).toHaveBeenLastCalledWith(64, expect.any(Number));
    } finally {
      document.elementFromPoint = originalElementFromPoint;
    }
  });

  it('tracks adjacent hits, shared notes, slide-out and re-entry even without capture', () => {
    const { onNoteOn, onNoteOff } = renderPiano({ targetNotes: [61] });
    const oldHitTest = document.elementFromPoint;
    const outside = document.createElement('div');
    outside.className = 'piano-key';
    outside.dataset.midi = '70';
    const finger = { pointerId: 21, pointerType: 'touch' };
    try {
      // The event target can be a neighbouring key or the capture element.
      document.elementFromPoint = (x) => {
        if (x < 0) return outside;
        if (x < 10) return keyElement(60);
        return keyElement(61).querySelector('.key-marker');
      };
      fireEvent.pointerDown(keyElement(60), { ...finger, clientX: 12 });
      fireEvent.pointerDown(keyElement(60), { pointerId: 22, pointerType: 'touch', clientX: 3 });
      expect(onNoteOn.mock.calls.map(([midi]) => midi)).toEqual([61, 60]);
      fireEvent.pointerMove(document.body, { ...finger, clientX: 3 });
      expect(onNoteOff.mock.calls).toEqual([[61]]);
      fireEvent.pointerCancel(document.body, { pointerId: 22 });
      expect(keyElement(60)).toHaveClass('is-pressed');
      fireEvent.pointerMove(document.body, { ...finger, clientX: -1 });
      expect(onNoteOff.mock.calls).toEqual([[61], [60]]);
      fireEvent.pointerMove(document.body, { ...finger, clientX: 12 });
      fireEvent.pointerUp(document.body, finger);
      expect(onNoteOn.mock.calls.map(([midi]) => midi)).toEqual([61, 60, 61]);
      expect(onNoteOff.mock.calls).toEqual([[61], [60], [61]]);
    } finally {
      document.elementFromPoint = oldHitTest;
    }
  });

  it('blocks native selection and touch gestures only on the playable surface', () => {
    const { onNoteOn, getByRole } = renderPiano();
    const label = keyElement(60).querySelector('.key-label')!;
    const button = getByRole('button', { name: 'Lower octave' });
    for (const type of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'contextmenu', 'selectstart', 'dragstart']) {
      const event = () => new Event(type, { bubbles: true, cancelable: true });
      expect(fireEvent(label, event())).toBe(false);
      expect(fireEvent(button, event())).toBe(true);
    }
    expect(onNoteOn).not.toHaveBeenCalled();
  });

  it('exposes the white keys between black keys in both styles', () => {
    const { container } = renderPiano();
    const style = document.createElement('style');
    style.textContent = readFileSync('src/styles/piano.css', 'utf8');
    container.appendChild(style);
    const black = keyElement(61);
    const blackRow = black.parentElement!;
    expect(getComputedStyle(blackRow).pointerEvents).toBe('none');
    expect(getComputedStyle(black).pointerEvents).toBe('auto');
    expect(getComputedStyle(black).clipPath).toContain('polygon');
    expect(getComputedStyle(keyElement(60).querySelector('.key-label')!).userSelect).toBe('none');
    container.dataset.keys = 'classic';
    expect(getComputedStyle(black).clipPath).not.toContain('polygon');
    expect(getComputedStyle(blackRow).pointerEvents).toBe('none');
    expect(getComputedStyle(black).pointerEvents).toBe('auto');
  });

  it('does not double-trigger when two fingers hold the same note', () => {
    const { onNoteOn, onNoteOff } = renderPiano();

    fireEvent.pointerDown(keyElement(60), { pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerDown(keyElement(60), { pointerId: 2, pointerType: 'touch' });
    expect(onNoteOn).toHaveBeenCalledTimes(1);

    fireEvent.pointerUp(keyElement(60), { pointerId: 1 });
    expect(onNoteOff).not.toHaveBeenCalled();

    fireEvent.pointerUp(keyElement(60), { pointerId: 2 });
    expect(onNoteOff).toHaveBeenCalledTimes(1);
    expect(onNoteOff).toHaveBeenCalledWith(60);
  });

  it('releases every held pointer on window blur', () => {
    const { onNoteOn, onNoteOff } = renderPiano();

    fireEvent.pointerDown(keyElement(60), { pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerDown(keyElement(64), { pointerId: 2, pointerType: 'touch' });
    expect(onNoteOn).toHaveBeenCalledTimes(2);

    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(onNoteOff).toHaveBeenCalledTimes(2);

    fireEvent.pointerUp(keyElement(60), { pointerId: 1 });
    expect(onNoteOff).toHaveBeenCalledTimes(2);
  });

  it('discards stale fingers on page hide, range change, and switching off input', () => {
    const { onNoteOn, onNoteOff, rerender, getByRole } = renderPiano({ minWhiteKeyWidth: 1000 });
    const finger = { pointerId: 5, pointerType: 'touch' };
    fireEvent.pointerDown(keyElement(60), finger);
    fireEvent(window, new Event('pagehide'));
    fireEvent.pointerDown(keyElement(60), finger);
    fireEvent.click(getByRole('button', { name: 'Lower octave' }));
    fireEvent.pointerDown(keyElement(48), finger);
    rerender(<PianoView {...baseProps} minWhiteKeyWidth={1000} />);
    fireEvent.pointerUp(document.body, finger);
    expect(onNoteOn.mock.calls.map(([midi]) => midi)).toEqual([60, 60, 48]);
    expect(onNoteOff.mock.calls).toEqual([[60], [60], [48]]);
    expect(keyElement(48)).not.toHaveClass('is-pressed');
  });

  it('marks held keys with is-pressed and clears on release', () => {
    const { onNoteOff } = renderPiano();

    fireEvent.pointerDown(keyElement(60), { pointerId: 1, pointerType: 'touch' });
    expect(keyElement(60).className).toContain('is-pressed');

    fireEvent.pointerUp(keyElement(60), { pointerId: 1 });
    expect(keyElement(60).className).not.toContain('is-pressed');
    expect(onNoteOff).toHaveBeenCalledTimes(1);
  });

  it('stays display-only without the callback props', () => {
    render(<PianoView {...baseProps} />);

    const stage = document.querySelector('.piano-stage');
    expect(stage?.className).not.toContain('is-playable');

    expect(() => {
      fireEvent.pointerDown(keyElement(60), { pointerId: 1, pointerType: 'touch' });
      fireEvent.pointerUp(keyElement(60), { pointerId: 1 });
    }).not.toThrow();
  });

  it('shows octave shift controls when the range is narrower than the full keyboard', () => {
    const { getByRole } = renderPiano({ minWhiteKeyWidth: 1000 });

    expect(getByRole('button', { name: 'Lower octave' })).toBeInTheDocument();
    expect(getByRole('button', { name: 'Higher octave' })).toBeInTheDocument();
  });

  it('keeps touch keys at least 44px wide unless a phone needs more room for the octave', () => {
    const media = window.matchMedia('(pointer: coarse)');
    const pointer = vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true });
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390);
    try {
      const { container, rerender } = renderPiano();
      expect(container.querySelectorAll('.piano-key.white')).toHaveLength(8);
      rerender(<PianoView {...baseProps} mode="scale" centerMidi={67} />);
      expect(container.querySelectorAll('.piano-key.white')).toHaveLength(9);
      expect(keyElement(61)).toBeInTheDocument();
      expect(keyElement(73)).toBeInTheDocument();
      width.mockReturnValue(844);
      fireEvent(window, new Event('resize'));
      expect(container.querySelectorAll('.piano-key.white')).toHaveLength(19);
    } finally {
      width.mockRestore();
      pointer.mockRestore();
    }
  });

  it('shifts the visible range with the octave controls', () => {
    const { getByRole } = renderPiano({ minWhiteKeyWidth: 1000 });

    expect(document.querySelector('[data-midi="60"]')).not.toBeNull();
    fireEvent.click(getByRole('button', { name: 'Lower octave' }));
    expect(document.querySelector('[data-midi="48"]')).not.toBeNull();
    expect(document.querySelector('[data-midi="60"]')).toBeNull();
  });
});
