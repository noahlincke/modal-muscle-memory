import { useEffect, useRef } from 'react';
import { getScaleOption } from '../content/scales';
import { progressionSubtitle } from '../lib/progressionLabels';
import { displayMusicText, normalizePitchClass } from '../lib/theory/noteUtils';
import type { Phrase, ScalePrompt } from '../types/music';
import { CircleOfFifths } from './CircleOfFifths';

interface Props {
  phrase: Phrase | null;
  scalePrompt: ScalePrompt | null;
  eventIndex: number;
  activeNotes: Set<number>;
  canSkip: boolean;
  onSkip: () => void;
  onClose: () => void;
  onHearInterval: (root: string) => void;
}

function selectionReason(phrase: Phrase | null) {
  if (!phrase) return 'Scales shuffle among the keys and fingerings in your practice set.';
  switch (phrase.selection) {
    case 'manual': return 'Your selection or exercise lock brought this progression into practice.';
    case 'shuffle': return 'Random practice draws from the progressions you checked.';
    case 'chained': return 'This continues the previous progression or follows one of its related chord patterns.';
    case 'review': return `A previous run scored ${Math.round((phrase.reviewAccuracy ?? 0) * 100)}%. Improvement mode gives lower scores another turn.`;
    case 'variety': return 'The app varied the pattern to balance recent repetitions with other checked exercises.';
    case 'progress': return 'You chose this from Progress. Your regular set resumes after this exercise.';
    default: return {
      weak_transition: 'The practice focus is moving between chords. Try keeping shared notes under the same fingers.',
      weak_node: 'The practice focus is individual chords. Build each shape slowly before joining them.',
      new_item: 'The app is introducing material from the more challenging end of your set.',
      due_review: 'The app is revisiting a simpler pattern to build fluency.',
    }[phrase.focusType];
  }
}

export function PracticeInsight({ phrase, scalePrompt, eventIndex, activeNotes, onClose, onSkip, canSkip, onHearInterval }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const event = phrase?.events[eventIndex];
  const chord = event && phrase?.tokensById[event.chordTokenId];
  const nextEvent = phrase?.events.slice(eventIndex + 1).find(item => item.chordTokenId !== event?.chordTokenId);
  const next = nextEvent && phrase?.tokensById[nextEvent.chordTokenId];
  const shared = chord?.spelledVoicing.find(note => next?.spelledVoicing.some(n => normalizePitchClass(n) === normalizePitchClass(note)));
  const notes = scalePrompt ? [...new Set(scalePrompt.noteSequence.map(n => n.spelling))] : chord?.spelledVoicing ?? [];
  const name = scalePrompt ? getScaleOption(scalePrompt.scaleId).label : phrase ? progressionSubtitle(phrase.progressionId) : '';
  const tonic = scalePrompt?.tonic ?? phrase?.tonic ?? 'C';
  const step = event && phrase?.progression.steps[event.progressionStepIndex];
  const hint = shared && next
    ? `Listen for ${shared} in both chords. Keep it ringing as you move to ${next.symbol}.`
    : scalePrompt ? 'Sing the tonic, then play the scale. Listen for which notes pull you home.'
    : step?.recommendedScaleIds.length && chord
      ? `Try ${getScaleOption(step.recommendedScaleIds[0]).label} over ${chord.symbol}. Land on a chord tone at the end of your line.`
      : 'Play each tone separately, then listen to them together.';
  return (
    <dialog className="practice-picker insight" ref={dialog} aria-label="Why this?" aria-modal="true"
      onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <header className="practice-picker-head">
        <h2>Why this?</h2>
        <button type="button" className="primary" onClick={onClose}>Done</button>
      </header>
      <div className="insight-body">
        <div className="insight-wheel">
          <CircleOfFifths currentTonic={tonic} currentChordRoot={chord?.pitchClasses[0] ?? tonic}
            currentChordPitchClasses={chord?.pitchClasses ?? notes} symbol={chord?.symbol}
            activeNotes={activeNotes} visualizationMode="intervals" onHearInterval={onHearInterval} />
          <p>Tap any note to hear its interval from {displayMusicText(tonic)}.</p>
        </div>
        <div className="insight-copy">
          <h3>{name}</h3>
          <p>{selectionReason(phrase)}</p>
          <div className="insight-notes">{displayMusicText(notes.join(' · '))}</div>
          <p>{displayMusicText(hint)}</p>
          {canSkip
            ? <button type="button" onClick={() => { onSkip(); onClose(); }}>Skip for today</button>
            : <p className="settings-help">{phrase?.selection === 'progress' ? 'This is a one-time review.' : 'Check another exercise to make skipping available.'}</p>}
        </div>
      </div>
    </dialog>
  );
}
