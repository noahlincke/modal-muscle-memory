import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generatePhrase } from '../lib/engine/phraseGenerator';
import { generateScalePrompt } from '../lib/engine/scalePromptGenerator';
import { createDefaultProgressState } from '../lib/storage/progressStore';
import { NotationStrip } from './NotationStrip';

const props = {
  hasCompatiblePhrases: true, clef: 'treble', theme: 'dark',
  currentEventIndex: 0, completedEventIds: new Set<string>(),
} as const;

let resize: () => void;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(375);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  // jsdom has no canvas. Keep the actual VexFlow layout and SVG backend.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({
      width: text.length * 11, actualBoundingBoxAscent: 6, actualBoundingBoxDescent: 5,
    }),
  } as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('fits ledger chords and displaces adjacent seconds on a phone', () => {
  const progress = createDefaultProgressState();
  const phrase = generatePhrase({ config: { ...progress.exerciseConfig, rhythm: ['halves'] }, progress, tempo: 80, random: () => 0.3 });
  const token = phrase.tokensById[phrase.events[0].chordTokenId];
  token.spelledVoicing = ['D', 'F', 'G', 'A', 'C'];
  token.midiVoicing = [74, 77, 79, 81, 84];
  const { container } = render(<NotationStrip {...props} phrase={phrase} exerciseMode="guided" />);
  const svg = container.querySelector('svg')!;
  const [, top, width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  const heads = [...svg.querySelectorAll('.vf-notehead > text')];
  expect(heads).toHaveLength(10);
  expect(new Set(heads.slice(0, 5).map(head => head.getAttribute('x'))).size).toBe(2);
  expect(width).toBeLessThan(300);
  expect(height).toBeLessThan(140);
  for (const head of heads) {
    expect(Number(head.getAttribute('x'))).toBeLessThan(width - 10);
    expect(Number(head.getAttribute('y'))).toBeGreaterThan(top + 6);
    expect(Number(head.getAttribute('y'))).toBeLessThan(top + height - 6);
  }
});

it('pages scale fingerings with the current note and reflows when the slot widens', () => {
  const progress = createDefaultProgressState();
  const scalePrompt = generateScalePrompt({
    config: progress.exerciseConfig, progress, scaleIdOverride: 'ionian', tonicOverride: 'C', directionOverride: 'ascending',
  });
  const scale = { ...props, phrase: null, scalePrompt, exerciseMode: 'scale' } as const;
  const { container, rerender } = render(<NotationStrip {...scale} />);
  const fingers = () => [...container.querySelectorAll('svg > text')].map(node => node.textContent).join('');
  expect(fingers()).toBe('1231');
  rerender(<NotationStrip {...scale} currentScaleNoteIndex={4} />);
  expect(fingers()).toBe('2345');
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  resize();
  expect(fingers()).toBe('12312345');
});

it('keeps both ends of a tie when a syncopated chord crosses a page boundary', () => {
  const progress = createDefaultProgressState();
  const phrase = generatePhrase({ config: progress.exerciseConfig, progress, tempo: 80, random: () => 0.3 });
  phrase.events = [
    { ...phrase.events[0], bar: 1, beat: 4.5, durationBeats: 1.5 },
    { ...phrase.events[1], bar: 2, beat: 2, durationBeats: 3 },
  ];
  const { container, rerender } = render(<NotationStrip {...props} phrase={phrase} exerciseMode="guided" />);
  expect(container.querySelector('.vf-stavetie')).toBeInTheDocument();
  rerender(<NotationStrip {...props} phrase={phrase} exerciseMode="guided" currentEventIndex={1} />);
  expect(container.querySelector('.vf-stavetie')).toBeInTheDocument();
  expect(container.querySelector('svg')!.outerHTML).not.toContain('NaN');
});
