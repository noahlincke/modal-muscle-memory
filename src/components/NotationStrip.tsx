import { useLayoutEffect, useMemo, useRef } from 'react';
import { Accidental, Dot, Formatter, Renderer, Stave, StaveNote, StaveTie, Voice } from 'vexflow';
import { getScaleOption } from '../content/scales';
import { intervalColorForTonicAndRoot } from '../lib/theory/intervalRing';
import { displayMusicText, midiToPitchClass, octaveForSpellingAtMidi } from '../lib/theory/noteUtils';
import { resolveRomanToChord } from '../lib/theory/roman';
import type { ExerciseMode, Phrase, ScalePrompt } from '../types/music';

interface NotationStripProps {
  phrase: Phrase | null;
  scalePrompt?: ScalePrompt | null;
  hasCompatiblePhrases: boolean;
  currentEventIndex: number;
  completedEventIds: Set<string>;
  completedScaleNoteIndices?: Set<number>;
  currentScaleNoteIndex?: number;
  clef: 'treble' | 'bass';
  exerciseMode: ExerciseMode;
  theme: 'light' | 'dark' | 'focus';
}

const CHORD_FONT = '600 16px "Source Serif 4", Georgia, serif';
const FINGER_FONT = '600 12px system-ui, sans-serif';
const EMPTY_SCALE_NOTES = new Set<number>();
const NOTE_GAP = 9;

function durationFromBeats(durationBeats: number): string {
  if (durationBeats === 4) return 'w';
  if (durationBeats === 3) return 'hd';
  if (durationBeats === 2) return 'h';
  if (durationBeats === 1.5) return 'qd';
  if (durationBeats === 1) return 'q';
  return '8';
}

function durationFromBeatsRest(durationBeats: number): string {
  return `${durationFromBeats(durationBeats)}r`;
}

function dotCountForBeats(durationBeats: number): number {
  if (durationBeats === 3 || durationBeats === 1.5) {
    return 1;
  }

  return 0;
}

function durationsForNotation(durationBeats: number): number[] {
  if (durationBeats === 4 || durationBeats === 3 || durationBeats === 2 || durationBeats === 1.5 || durationBeats === 1 || durationBeats === 0.5) {
    return [durationBeats];
  }

  if (durationBeats === 2.5) {
    return [0.5, 2];
  }

  if (durationBeats === 3.5) {
    return [3, 0.5];
  }

  return [durationBeats];
}

function roundBeat(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function splitDurationAcrossBars(startAbsoluteBeat: number, durationBeats: number): Array<{
  bar: number;
  startBeatInBar: number;
  durationBeats: number;
}> {
  const segments: Array<{
    bar: number;
    startBeatInBar: number;
    durationBeats: number;
  }> = [];

  let cursor = startAbsoluteBeat;
  let remaining = durationBeats;

  while (remaining > 0.0001) {
    const bar = Math.floor(cursor / 4) + 1;
    const barStart = (bar - 1) * 4;
    const startBeatInBar = roundBeat(cursor - barStart);
    const availableInBar = 4 - startBeatInBar;
    const segmentDuration = roundBeat(Math.min(remaining, availableInBar));

    segments.push({
      bar,
      startBeatInBar,
      durationBeats: segmentDuration,
    });

    cursor = roundBeat(cursor + segmentDuration);
    remaining = roundBeat(remaining - segmentDuration);
  }

  return segments;
}

function restKeyForClef(clef: 'treble' | 'bass'): string {
  return clef === 'bass' ? 'd/3' : 'b/4';
}

function spelledMidiToVexKey(noteSpelling: string, midi: number): { key: string; accidental: string | null } {
  const match = noteSpelling.match(/^([A-G])([#b]*)$/);
  if (!match) {
    return { key: 'c/4', accidental: null };
  }

  const [, letter, accidental] = match;
  const octave = octaveForSpellingAtMidi(noteSpelling, midi);
  return {
    key: `${letter.toLowerCase()}/${octave}`,
    accidental: accidental || null,
  };
}

function noteInk(color: string, current: boolean): string {
  return `color-mix(in srgb, ${color} ${current ? 78 : 58}%, var(--ink))`;
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

interface ScaleDisplay {
  rootPitchClass: string;
  primaryLabel: string | null;
  alternateLabels: string[];
}

function ScaleHudRow({ label, scaleDisplay, variant }: {
  label: 'Now' | 'Next';
  scaleDisplay: ScaleDisplay;
  variant: 'now' | 'next';
}) {
  const alternateText = scaleDisplay.alternateLabels.join(' / ');

  return (
    <p className={`notation-scale-row ${variant}`.trim()}>
      <span className="notation-scale-tag">{label}</span>
      <span className="notation-scale-summary">
        <span className="notation-scale-main">
          <strong className="notation-scale-root">{displayMusicText(scaleDisplay.rootPitchClass)}</strong>
          {scaleDisplay.primaryLabel ? <strong className="notation-scale-primary">{displayMusicText(scaleDisplay.primaryLabel)}</strong> : null}
        </span>
        {alternateText ? (
          <span className="notation-scale-alternates">
            {scaleDisplay.primaryLabel ? `/ ${displayMusicText(alternateText)}` : displayMusicText(alternateText)}
          </span>
        ) : null}
      </span>
    </p>
  );
}

function scaleDisplayForStep(phrase: Phrase, stepIndex: number): ScaleDisplay | null {
  const step = phrase.progression.steps[stepIndex];
  if (!step) {
    return null;
  }

  const rootPitchClass = resolveRomanToChord(phrase.tonic, step.roman).rootSpelling;
  const labels = unique([...step.recommendedScaleIds, ...step.colorScaleIds]).map((scaleId) => getScaleOption(scaleId).label);

  return {
    rootPitchClass,
    primaryLabel: labels[0] ?? null,
    alternateLabels: labels.slice(1),
  };
}

export function NotationStrip({
  phrase,
  scalePrompt = null,
  hasCompatiblePhrases,
  currentEventIndex,
  completedEventIds,
  completedScaleNoteIndices = EMPTY_SCALE_NOTES,
  currentScaleNoteIndex = 0,
  clef,
  exerciseMode,
  theme,
}: NotationStripProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const currentStepIndex = phrase?.events[currentEventIndex]?.progressionStepIndex ?? currentEventIndex;
  const currentScaleDisplay = useMemo(
    () => (phrase && exerciseMode === 'improvisation' ? scaleDisplayForStep(phrase, currentStepIndex) : null),
    [phrase, exerciseMode, currentStepIndex],
  );
  const nextScaleDisplay = useMemo(
    () => (phrase && exerciseMode === 'improvisation' ? scaleDisplayForStep(phrase, currentStepIndex + 1) : null),
    [phrase, exerciseMode, currentStepIndex],
  );

  useLayoutEffect(() => {
    const canvas = containerRef.current;
    if (!canvas) return;

    const scale = exerciseMode === 'scale' ? scalePrompt : null;
    const barCount = scale ? Math.ceil(scale.noteSequence.length / 4) : Math.max(0, ...(phrase?.events.map(event => event.bar) ?? []));
    const focus = scale ? Math.floor(currentScaleNoteIndex / 4) : (phrase?.events[currentEventIndex]?.bar ?? 1) - 1;
    if (!barCount) {
      canvas.replaceChildren();
      return;
    }

    let width = 0;
    let height = 0;
    const draw = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (!width || !height) return;
      // Page in whole measures. In short, wide layouts the smaller vertical
      // scale leaves room to read ahead, including during a scale exercise.
      const preferredScale = Math.min(2.1, Math.max(1.15, height / 110));
      const capacity = Math.max(1, Math.floor((width / preferredScale - 64) / 125));
      const first = Math.max(0, Math.floor(Math.min(focus, barCount - 1) / capacity) * capacity);
      const last = Math.min(barCount, first + capacity);
      const bars = scale
        ? scaleBars(scale, first, last, currentScaleNoteIndex, completedScaleNoteIndices)
        : phraseBars(phrase!, first, last, currentEventIndex, completedEventIds);
      drawBars(canvas, bars, clef, scale?.hand, width, height);
    };

    draw();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      if (width !== canvas.clientWidth || height !== canvas.clientHeight) draw();
    }) : null;
    observer?.observe(canvas);
    // The embedded music font may finish loading after our first measurement.
    document.fonts?.addEventListener('loadingdone', draw);
    return () => {
      observer?.disconnect();
      document.fonts?.removeEventListener('loadingdone', draw);
    };
  }, [
    phrase,
    scalePrompt,
    currentEventIndex,
    completedEventIds,
    completedScaleNoteIndices,
    currentScaleNoteIndex,
    clef,
    exerciseMode,
    theme,
  ]);

  if (exerciseMode === 'scale' && !scalePrompt) {
    return (
      <div className="notation-strip empty">
        {hasCompatiblePhrases ? 'Scale prompt loading…' : 'No compatible scale prompts for the current settings.'}
      </div>
    );
  }

  if (exerciseMode !== 'scale' && !phrase) {
    return (
      <div className="notation-strip empty">
        {hasCompatiblePhrases ? 'Phrase loading…' : 'No compatible phrases for the current settings.'}
      </div>
    );
  }

  return (
    <div className={`notation-strip ${exerciseMode === 'improvisation' ? `improvisation ${clef}` : ''}`.trim()}>
      {exerciseMode === 'scale' && scalePrompt ? (
        <div className="notation-scale-hud">
          <p className="notation-scale-row now">
            <span className="notation-scale-tag">Now</span>
            <span className="notation-scale-summary">
              <span className="notation-scale-main">
                <strong className="notation-scale-root">{displayMusicText(scalePrompt.tonic)}</strong>
                <strong className="notation-scale-primary">{displayMusicText(getScaleOption(scalePrompt.scaleId).label)}</strong>
              </span>
            </span>
          </p>
        </div>
      ) : null}
      {exerciseMode === 'improvisation' && currentScaleDisplay ? (
        <div className="notation-scale-hud">
          {nextScaleDisplay ? <ScaleHudRow label="Next" scaleDisplay={nextScaleDisplay} variant="next" /> : null}
          <ScaleHudRow label="Now" scaleDisplay={currentScaleDisplay} variant="now" />
        </div>
      ) : null}
      <div className="notation-strip-canvas" ref={containerRef} aria-label="Notation strip" />
    </div>
  );
}

interface ScoreNote {
  beats: number;
  keys?: ReturnType<typeof spelledMidiToVexKey>[];
  label?: string;
  color?: string;
  tieFrom?: boolean;
  tieTo?: boolean;
}

function scaleBars(prompt: ScalePrompt, first: number, last: number, current: number, completed: Set<number>): ScoreNote[][] {
  return Array.from({ length: last - first }, (_, bar) =>
    Array.from({ length: 4 }, (_, beat) => {
      const index = (first + bar) * 4 + beat;
      const note = prompt.noteSequence[index];
      if (!note) return { beats: 1 };
      const color = intervalColorForTonicAndRoot(prompt.tonic, midiToPitchClass(note.midi));
      return {
        beats: 1,
        keys: [spelledMidiToVexKey(note.spelling, note.midi)],
        color: completed.has(index) ? 'var(--ink-3)' : noteInk(color, index === current),
        label: note.finger > 0 ? String(note.finger) : undefined,
      };
    }),
  );
}

function phraseBars(phrase: Phrase, first: number, last: number, current: number, completed: Set<string>): ScoreNote[][] {
  const bars = Array.from({ length: last - first }, () => [] as ScoreNote[]);
  function fillRests(bar: ScoreNote[], toBeat: number) {
    const gap = roundBeat(toBeat - bar.reduce((total, note) => total + note.beats, 0));
    if (gap > 0) bar.push(...durationsForNotation(gap).map(beats => ({ beats })));
  }

  phrase.events.forEach((event, index) => {
    const start = (event.bar - 1) * 4 + event.beat - 1;
    if (start >= last * 4 || start + event.durationBeats <= first * 4) return;
    const token = phrase.tokensById[event.chordTokenId];
    const color = intervalColorForTonicAndRoot(phrase.tonic, token.pitchClasses[0] ?? null);
    const keys = token.midiVoicing
      .map((midi, i) => ({ midi, spelling: token.spelledVoicing[i] ?? token.pitchClasses[i] ?? 'C' }))
      .sort((a, b) => a.midi - b.midi)
      .map(({ midi, spelling }) => spelledMidiToVexKey(spelling, midi));

    splitDurationAcrossBars(start, event.durationBeats).forEach((segment, part) => {
      const bar = bars[segment.bar - 1 - first];
      if (!bar) return;
      fillRests(bar, segment.startBeatInBar);
      const durations = durationsForNotation(segment.durationBeats);
      durations.forEach((beats, i) => {
        const tieFrom = part > 0 || i > 0;
        bar.push({
          beats, keys, tieFrom,
          tieTo: i < durations.length - 1 || start + event.durationBeats > segment.bar * 4,
          color: completed.has(event.id) ? 'var(--ink-3)' : noteInk(color, index === current),
          label: !tieFrom || (segment.bar === first + 1 && !bar.length) ? displayMusicText(token.symbol) : undefined,
        });
      });
    });
  });
  bars.forEach(bar => fillRests(bar, 4));
  return bars;
}

function drawBars(
  canvas: HTMLDivElement, bars: ScoreNote[][], clef: NotationStripProps['clef'],
  hand: ScalePrompt['hand'] | undefined, width: number, height: number,
) {
  canvas.replaceChildren();
  const context = new Renderer(canvas, Renderer.Backends.SVG).getContext();
  const ink = 'var(--ink)';
  const labelFont = hand ? FINGER_FONT : CHORD_FONT;
  context.setFont(labelFont);
  // VexFlow puts the staff at y=40..80. Include the clef's overhang, then
  // grow the bounds only where actual stems, ledger notes or signs need it.
  let top = clef === 'treble' ? 24 : 38;
  let bottom = clef === 'treble' ? 97 : 82;
  const measures = bars.map((bar, index) => {
    const stave = new Stave(0, 0, width, { leftBar: index === 0 }).setContext(context);
    if (index === 0) stave.addClef(clef).addTimeSignature('4/4');
    stave.setDefaultLedgerLineStyle({ strokeStyle: 'color-mix(in srgb, var(--ink) 75%, transparent)', lineWidth: 1.15 });
    const signs = new Map<string, string | null>();
    const notes = bar.map(({ keys, beats, color, label, tieFrom, tieTo }) => {
      const note = new StaveNote({
        clef, autoStem: true,
        keys: keys?.map(key => key.key) ?? [restKeyForClef(clef)],
        duration: keys ? durationFromBeats(beats) : durationFromBeatsRest(beats),
      });
      if (keys) {
        // Keep a sliver of space between stacked thirds. Let VexFlow use
        // the same head metrics for stem attachment and displaced seconds.
        note.noteHeads.forEach(head => head.setFontSize(28));
        note.calcNoteDisplacements();
        note.setStyle({ fillStyle: color, strokeStyle: ink });
        note.setStemStyle({ strokeStyle: ink });
        note.setStave(stave);
        const ys = note.getYs();
        keys.forEach(({ key, accidental }, i) => {
          const changed = (signs.get(key) ?? null) !== accidental;
          if (changed) note.addModifier(new Accidental(accidental ?? 'n'), i);
          signs.set(key, accidental);
          const clearance = changed ? 16 : tieFrom || tieTo ? 14 : 6;
          top = Math.min(top, ys[i] - clearance);
          bottom = Math.max(bottom, ys[i] + clearance);
        });
        if (note.hasStem()) {
          const tip = note.getStemExtents().topY;
          top = Math.min(top, tip - 2);
          bottom = Math.max(bottom, tip + 2);
        }
      }
      if (dotCountForBeats(beats)) Dot.buildAndAttach([note], { all: true });
      return { note, label, color, tieFrom, tieTo, weight: Math.sqrt(beats), labelWidth: label ? context.measureText(label).width : 0 };
    });

    const voice = new Voice({ numBeats: 4, beatValue: 4 }).addTickables(notes.map(entry => entry.note));
    // Start at VexFlow's collision-free minimum, including accidentals,
    // displaced heads, dots and flags. Share extra space across the attacks.
    const formatter = new Formatter().joinVoices([voice]).format([voice], 0, { stave });
    const musicWidth = stave.getNoteStartX() + Stave.defaultPadding + formatter.getMinTotalWidth() + (notes.length - 1) * NOTE_GAP;
    const minWidth = Math.max(musicWidth, ...notes.map(entry => entry.labelWidth + 6));
    return { stave, voice, notes, minWidth, musicWidth };
  });

  const labelY = hand === 'lh' ? bottom + 16 : top - 6;
  if (hand === 'lh') bottom += 20;
  else top -= hand ? 19 : 23;
  const naturalHeight = bottom - top + 8;
  const minWidth = measures.reduce((sum, bar) => sum + bar.minWidth, 0);
  const naturalWidth = Math.max(minWidth + 6, width / Math.min(2.5, height / naturalHeight));
  const spare = (naturalWidth - 6 - minWidth) / measures.length;
  const svg = canvas.querySelector('svg')!;
  svg.setAttribute('viewBox', [0, top - 4, naturalWidth, naturalHeight].join(' '));
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');

  let x = 3;
  let previous: StaveNote | undefined;
  for (const { stave, voice, notes, minWidth, musicWidth } of measures) {
    const barWidth = minWidth + spare;
    stave.setX(x).setWidth(barWidth);
    context.setFillStyle(ink).setStrokeStyle(ink);
    stave.draw();
    // Give longer values proportionally more breathing room, while retaining
    // a minimum gap for short rests, ledger lines and syncopated attacks.
    const unit = (barWidth - musicWidth) / notes.reduce((sum, entry) => sum + entry.weight, 0);
    let offset = Math.min(notes[0].weight, notes[notes.length - 1].weight) * unit / 2;
    notes.forEach(({ note, weight }) => {
      const tick = note.checkTickContext();
      tick.setX(tick.getX() + offset);
      offset += NOTE_GAP + weight * unit;
    });
    voice.draw(context, stave);
    let labelEnd = x;
    for (const { note, color, label, labelWidth, tieFrom, tieTo } of notes) {
      if (tieFrom || tieTo) {
        const indexes = note.getKeys().map((_, i) => i);
        if (tieFrom) {
          context.setFillStyle(ink);
          new StaveTie({ firstNote: previous, lastNote: note, firstIndexes: indexes, lastIndexes: indexes })
            .setContext(context).draw();
        }
        previous = tieTo ? note : undefined;
      }
      if (!label) continue;
      const center = (note.getNoteHeadBeginX() + note.getNoteHeadEndX()) / 2;
      const left = Math.max(x, Math.min(center - labelWidth / 2, x + barWidth - labelWidth - 3));
      if (left < labelEnd) continue;
      context.setFont(labelFont);
      context.setFillStyle(hand ? ink : `color-mix(in srgb, ${color} 70%, var(--ink))`);
      context.fillText(label, left, labelY);
      labelEnd = left + labelWidth + 6;
    }
    x += barWidth;
  }
  if (previous) {
    context.setFillStyle(ink);
    const indexes = previous.getKeys().map((_, i) => i);
    new StaveTie({ firstNote: previous, firstIndexes: indexes, lastIndexes: indexes })
      .setContext(context).draw();
  }
}
