import {PracticeRhythm} from './PracticeRhythm';
import { Wheel, Silhouette } from '../dev/pianogami/Wheel';
import { names } from '../dev/pianogami/music';
import { exerciseLine } from '../lib/improv/guide';
import { Fragment, useState } from 'react';
import { Glyph } from './Glyph';
import { getScaleOption } from '../content/scales';
import { CONTENT_BLOCKS, getContentBlock } from '../content/curriculum';
import { CIRCLE_OF_FIFTHS_CLOCKWISE } from '../content/keys';
import { inPracticeOrder, type PracticeSetEdit } from '../lib/practiceSets';
import { PracticePicker, type PickerItem } from './PracticePicker';
import type { MicConnectionState } from '../lib/audio/micAccess';
import type { MidiConnectionState } from '../lib/midi/midiAccess';
import { intervalColorForTonicAndRoot } from '../lib/theory/intervalRing';
import { displayMusicText } from '../lib/theory/noteUtils';
import type {
  CircleVisualizationMode,
  EvaluationResult,
  ExerciseMode,
  Phrase,
  ScalePrompt,
} from '../types/music';
import type { ExerciseConfig, InputMode, PracticeList } from '../types/progress';
import { PracticeInsight } from './PracticeInsight';
import { CircleOfFifths } from './CircleOfFifths';
import { NotationStrip } from './NotationStrip';
import { PianoView } from './PianoView';
import { QwertyView } from './QwertyView';
import { WalkthroughBubble, type WalkthroughStep } from './WalkthroughBubble';

interface PracticeLayoutProps {
  onSkipToday: () => void;
  exerciseMode: ExerciseMode;
  curriculumLabel: string;
  phrase: Phrase | null;
  scalePrompt?: ScalePrompt | null;
  hasCompatiblePhrases: boolean;
  clef: 'treble' | 'bass';
  currentEventIndex: number;
  completedEventIds: Set<string>;
  completedScaleNoteIndices?: Set<number>;
  currentScaleNoteIndex?: number;
  theme: 'light' | 'dark';
  activeNotes: Set<number>;
  minMidi: number;
  maxMidi: number;
  streak: number;
  deckMasteryPct: number;
  latestEvaluation: EvaluationResult | null;
  midiState: MidiConnectionState;
  micState: MicConnectionState;
  inputMode: InputMode;
  playInputNotes: boolean;
  onTouchNoteOn?: (midi: number, velocity: number) => void;
  onTouchNoteOff?: (midi: number) => void;
  qwertyOctaveShift: number;
  tempo: number;
  keyboardTargetNotes: number[];
  flashcardAcceptedPitchClasses: string[];
  scaleGuideLabelMode: 'degrees' | 'note_names' | 'hidden';
  chordTonePitchClasses: string[];
  currentScalePitchClasses: string[];
  currentScaleGuideLabels: Record<string, string>;
  nextScalePitchClasses: string[];
  nextScaleGuideLabels: Record<string, string>;
  circleVisualizationMode: CircleVisualizationMode;
  notationVisible: boolean;
  showFlashcardScaffolding: boolean;
  keyboardVisible: boolean;
  metronomeEnabled: boolean;
  onHearInterval: (root: string) => void;
  onToggleScaleGuideLabelMode: () => void;
  onToggleCircleVisualizationMode: () => void;
  exercisePickerItems: PickerItem[];
  selectedExercises: string[];
  availableKeyRoots: string[];
  config: ExerciseConfig;
  activeBlockId?: string;
  onEditSet: (list: PracticeList, edit: PracticeSetEdit) => void;
  onStepExerciseBackward: () => void;
  onStepExerciseForward: () => void;
  onToggleMetronome: () => void;
  onPlayReference: () => void;
  onOpenSettings: () => void;
  onOpenInputSettings: () => void;
  walkthroughStep: WalkthroughStep | null;
  onAdvanceWalkthrough: () => void;
  onDismissWalkthrough: () => void;
}

function ChevronLeftIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m14.5 5.5-6.5 6.5 6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9.5 5.5 6.5 6.5-6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.7v12.6c0 .8.9 1.3 1.6.8l9-6.3c.6-.4.6-1.2 0-1.6l-9-6.3c-.7-.5-1.6 0-1.6.8Z" fill="currentColor" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M10.4 3.5h3.2l.4 2.1a6.9 6.9 0 0 1 1.7.7l1.8-1 2.2 2.2-1 1.8c.3.5.6 1.1.7 1.7l2.1.4v3.2l-2.1.4a6.9 6.9 0 0 1-.7 1.7l1 1.8-2.2 2.2-1.8-1a6.9 6.9 0 0 1-1.7.7l-.4 2.1h-3.2l-.4-2.1a6.9 6.9 0 0 1-1.7-.7l-1.8 1-2.2-2.2 1-1.8a6.9 6.9 0 0 1-.7-1.7l-2.1-.4v-3.2l2.1-.4a6.9 6.9 0 0 1 .7-1.7l-1-1.8 2.2-2.2 1.8 1c.5-.3 1.1-.6 1.7-.7l.4-2.1Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.7" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/* Quality-mark digits (V7, ii7) render as real superscript figures. */
function RomanFigures({ roman }: { roman: string }) {
  const formatted = roman.replace(/^b/, '♭');
  const match = formatted.match(/^(.*?)(\d+)$/);
  if (!match) {
    return <>{formatted}</>;
  }

  return (
    <>
      {match[1]}
      <sup className="roman-figure">{match[2]}</sup>
    </>
  );
}

function enDashProgression(label: string): string {
  return label.split('-').map(roman => roman.replace(/^b/, '♭').replace(/7/g, '⁷')).join(' – ');
}

function timingBucketLabel(bucket: EvaluationResult['timingBucket']): string {
  if (bucket === 'on_time') {
    return 'On Time';
  }
  if (bucket === 'early') {
    return 'Early';
  }
  return 'Late';
}

function chordStatusLabel(evaluation: EvaluationResult | null): string {
  if (!evaluation) {
    return '—';
  }

  const hasNonTimingError = evaluation.errors.some((error) => error.code !== 'early' && error.code !== 'late');
  return hasNonTimingError ? '✕' : '✓';
}

function FlashcardPrompt({
  symbol,
  revealed,
}: {
  symbol: string;
  revealed: boolean;
}) {
  return (
    <article className={`flashcard-prompt ${revealed ? 'is-revealed' : ''}`.trim()}>
      <p className="flashcard-prompt-caption">Play this chord</p>
      <strong>{displayMusicText(symbol)}</strong>
      <span>{revealed ? 'Try again with the highlighted notes.' : 'Play from memory. A hint appears on a miss.'}</span>
    </article>
  );
}

export function PracticeLayout({
  exerciseMode,
  curriculumLabel,
  phrase,
  scalePrompt = null,
  hasCompatiblePhrases,
  clef,
  currentEventIndex,
  completedEventIds,
  completedScaleNoteIndices = new Set<number>(),
  currentScaleNoteIndex = 0,
  theme,
  activeNotes,
  minMidi,
  maxMidi,
  streak,
  deckMasteryPct,
  latestEvaluation,
  midiState,
  micState,
  inputMode,
  playInputNotes,
  onTouchNoteOn,
  onTouchNoteOff,
  qwertyOctaveShift,
  tempo,
  keyboardTargetNotes,
  flashcardAcceptedPitchClasses,
  scaleGuideLabelMode,
  chordTonePitchClasses,
  currentScalePitchClasses,
  currentScaleGuideLabels,
  nextScalePitchClasses,
  nextScaleGuideLabels,
  circleVisualizationMode,
  notationVisible,
  showFlashcardScaffolding,
  keyboardVisible,
  metronomeEnabled,
  onHearInterval,
  onSkipToday,
  onToggleScaleGuideLabelMode,
  onToggleCircleVisualizationMode,
  exercisePickerItems,
  selectedExercises,
  availableKeyRoots,
  config,
  activeBlockId,
  onEditSet,
  onStepExerciseBackward,
  onStepExerciseForward,
  onToggleMetronome,
  onPlayReference,
  onOpenSettings,
  onOpenInputSettings,
  walkthroughStep,
  onAdvanceWalkthrough,
  onDismissWalkthrough,
}: PracticeLayoutProps) {
  const [fifths,setFifths] = useState(true);
  const line=exerciseLine(phrase,scalePrompt);
  const guide=line[scalePrompt?0:currentEventIndex]
  const register=scalePrompt?scalePrompt.noteSequence.map(n=>n.midi):line.flatMap(step=>step.notes)
  const center=register.length?(Math.min(...register)+Math.max(...register))/2:60
  const hasPrimaryPrompt = Boolean(phrase || scalePrompt);
  const currentEvent = phrase ? phrase.events[currentEventIndex] : null;
  const currentToken = currentEvent ? phrase?.tokensById[currentEvent.chordTokenId] ?? null : null;
  const isScaleMode = exerciseMode === 'scale';
  const progressionSteps = isScaleMode
    ? (scalePrompt ? [getScaleOption(scalePrompt.scaleId).label] : [])
    : (phrase ? phrase.progression.steps.map((step) => step.roman) : []);
  const tonicLabel = scalePrompt?.tonic ?? phrase?.tonic ?? '—';

  const timingLabel = latestEvaluation ? timingBucketLabel(latestEvaluation.timingBucket) : '—';
  const chordLabel = chordStatusLabel(latestEvaluation);
  const chordHighlightColor = intervalColorForTonicAndRoot(
    scalePrompt?.tonic ?? phrase?.tonic ?? null,
    currentToken?.pitchClasses[0] ?? scalePrompt?.tonic ?? null,
  );
  const modeLabel = exerciseMode === 'improvisation'
    ? 'Improvisation'
    : (exerciseMode === 'chord_flashcards' ? 'Chord Flashcards' : (exerciseMode === 'scale' ? 'Scale' : 'Guided'));
  const showPerformanceStats = exerciseMode !== 'improvisation' && exerciseMode !== 'scale';
  const isFlashcardMode = exerciseMode === 'chord_flashcards';
  const isStandalonePromptMode = isFlashcardMode || isScaleMode;
  const showWheel=guide && (!isFlashcardMode||showFlashcardScaffolding) && (circleVisualizationMode!=='hidden'||isScaleMode);
  const [openPicker, setOpenPicker] = useState<'exercise' | 'key' | 'content' | 'lesson' | null>(null);
  const midiDeviceName = midiState.activeInputId
    ? midiState.inputs.find((input) => input.id === midiState.activeInputId)?.name ?? null
    : null;
  const inputLabel = inputMode === 'touch'
    ? 'Touch'
    : inputMode === 'midi'
      ? (midiDeviceName ? `MIDI · ${midiDeviceName}` : 'MIDI')
      : inputMode === 'qwerty' ? 'Keys' : 'Mic';
  const inputDotState = inputMode === 'touch' || inputMode === 'qwerty'
    ? 'ready'
    : inputMode === 'midi'
      ? (midiState.error ? 'error' : (midiState.ready ? 'ready' : 'idle'))
      : (micState.error ? 'error' : (micState.ready ? 'ready' : 'idle'));
  const keyboardLaneIsLabelCycleTarget = exerciseMode === 'improvisation';
  const keyboardLaneLabel = scaleGuideLabelMode === 'degrees'
    ? 'Scale guides shown as interval numbers. Click keyboard to show note names.'
    : (scaleGuideLabelMode === 'note_names'
      ? 'Scale guides shown as note names. Click keyboard to hide guide labels.'
      : 'Scale guide labels hidden. Click keyboard to show interval numbers.');
  const notationStripLabel = circleVisualizationMode === 'intervals'
    ? 'Circle view shown. Click staff to switch to Chord view.'
    : (circleVisualizationMode === 'chord_arrows'
      ? 'Chord view shown. Click staff to hide the circle of fifths.'
      : 'Circle of fifths hidden. Click staff to show Circle view.');
  const currentKeyDisplay = scalePrompt?.tonic ?? phrase?.tonic;
  const canStepExercise = selectedExercises.length > 1 && hasPrimaryPrompt;
  const closePicker = () => setOpenPicker(null);
  const walkthroughActive = walkthroughStep !== null;
  const walkthroughMessage = walkthroughStep === 'exercise'
    ? 'Tap the exercise to choose and reorder your practice set. The arrows follow the checked items.'
    : walkthroughStep === 'key'
      ? 'Tap the key to edit your key set or jump around the circle of fifths.'
      : walkthroughStep === 'content'
        ? 'Choose a curriculum and a practice mode here.'
        : walkthroughStep === 'settings'
          ? 'Set your sound, tempo and practice preferences here. Open Why this? to explore the music.'
          : null;
  const walkthroughActionLabel = walkthroughStep === 'settings' ? 'Done' : 'Next';

  return (
    <section className="practice-screen">
      <header className="practice-topbar">
            <div className="walkthrough-anchor block-selector">
              <button
                type="button"
                className={`topbar-nav-sub ${walkthroughStep === 'content' ? 'walkthrough-target' : ''}`.trim()}
                onClick={() => {
                  if (walkthroughActive) {
                    return;
                  }
                  setOpenPicker('content');
                }}
                aria-label="Choose content" title="Curriculum and practice mode"
              >
                <Glyph name="library"/><span>{modeLabel}</span>
                <strong>{curriculumLabel}{config.enabledContentBlockIds.length > 1 ? ` +${config.enabledContentBlockIds.length - 1}` : ''}</strong>
              </button>
              {walkthroughStep === 'content' && walkthroughMessage ? (
                <WalkthroughBubble
                  message={walkthroughMessage}
                  actionLabel={walkthroughActionLabel}
                  onAction={onAdvanceWalkthrough}
                  onSkip={onDismissWalkthrough}
                />
              ) : null}
            </div>


        <nav className="topbar-nav" aria-label="Exercise navigator">
          <button
            type="button"
            className="icon-button nav-chevron"
            onClick={onStepExerciseBackward}
            disabled={!canStepExercise}
            aria-label="Previous exercise"
            title="Previous exercise ( , )"
          >
            <ChevronLeftIcon />
          </button>

          <div className="topbar-nav-center">
            <div className="topbar-nav-row">
              <div className="walkthrough-anchor nav-progression-slot">
                <button
                  type="button"
                  className={`nav-progression ${walkthroughStep === 'exercise' ? 'walkthrough-target' : ''}`.trim()}
                  onClick={() => {
                    if (walkthroughActive) {
                      return;
                    }
                    setOpenPicker('exercise');
                  }}
                  disabled={exercisePickerItems.length === 0}
                  aria-label="Choose current exercise"
                >
                  {progressionSteps.map((step, index) => (
                    <Fragment key={`${step}-${index}`}>
                      {index > 0 ? <span aria-hidden="true"> – </span> : null}
                      <RomanFigures roman={step} />
                    </Fragment>
                  ))}
                  {progressionSteps.length === 0 ? (isScaleMode ? 'Choose scales' : 'Choose progressions') : null}
                </button>
                {walkthroughStep === 'exercise' && walkthroughMessage ? (
                  <WalkthroughBubble
                    message={walkthroughMessage}
                    actionLabel={walkthroughActionLabel}
                    onAction={onAdvanceWalkthrough}
                    onSkip={onDismissWalkthrough}
                  />
                ) : null}
              </div>

              <div className="walkthrough-anchor nav-key-slot">
                <button
                  type="button"
                  className={`nav-key ${walkthroughStep === 'key' ? 'walkthrough-target' : ''}`.trim()}
                  onClick={() => {
                    if (walkthroughActive) {
                      return;
                    }
                    setOpenPicker('key');
                  }}
                  aria-label="Choose current key"
                >
                  {tonicLabel === '—' ? 'Key' : displayMusicText(tonicLabel)} <span aria-hidden="true">⌄</span>
                </button>
                {walkthroughStep === 'key' && walkthroughMessage ? (
                  <WalkthroughBubble
                    message={walkthroughMessage}
                    actionLabel={walkthroughActionLabel}
                    onAction={onAdvanceWalkthrough}
                    onSkip={onDismissWalkthrough}
                  />
                ) : null}
              </div>
            </div>

          </div>

          <button
            type="button"
            className="icon-button nav-chevron"
            onClick={onStepExerciseForward}
            disabled={!canStepExercise}
            aria-label="Next exercise"
            title="Next exercise ( . )"
          >
            <ChevronRightIcon />
          </button>
        </nav>

        <div className="topbar-actions">
          {metronomeEnabled && <button type="button" className="tempo-live" aria-label="Stop metronome"
            title="Stop metronome" onClick={onToggleMetronome}>♩ {tempo}</button>}
          <button type="button" className="open-lesson" aria-label="Why this?" title="Why this? Explore the circle of fifths"
            disabled={!hasPrimaryPrompt} onClick={() => setOpenPicker('lesson')}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" fill="none" strokeWidth="1.6" />
              <circle cx="12" cy="3" r="2.2" fill="var(--signal)" />
              <path d="M9 9a3 3 0 116 0c0 2-3 2-3 4M12 16v.2" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
            </svg><span>Why this?</span>
          </button>

          <button
            type="button"
            className="icon-button"
            aria-label="Reference playback"
            onClick={onPlayReference}
            disabled={!hasPrimaryPrompt}
            title="Play reference"
          >
            <PlayIcon />
          </button>

          <button
            type="button"
            className="input-indicator"
            onClick={onOpenInputSettings}
            aria-label={`Input ${inputLabel}. ${inputMode === 'mic' ? '' : `Note playback ${playInputNotes ? 'on' : 'off'}. `}Open input settings`}
            title="Input settings"
          >
            <span className="input-dot" data-state={inputDotState} aria-hidden="true" />
            <Glyph name={inputMode==='mic'?'mic':inputMode==='touch'?'touch':'midi'}/>
            <span className="input-indicator-label">{inputLabel}</span>
          </button>

          <div className="walkthrough-anchor walkthrough-anchor-topbar">
            <button
              type="button"
              className={`icon-button ${walkthroughStep === 'settings' ? 'walkthrough-target' : ''}`.trim()}
              aria-label="Practice settings"
              title="Settings"
              onClick={() => {
                if (walkthroughActive) {
                  return;
                }
                onOpenSettings();
              }}
            >
              <SettingsIcon />
            </button>
            {walkthroughStep === 'settings' && walkthroughMessage ? (
              <WalkthroughBubble
                message={walkthroughMessage}
                actionLabel={walkthroughActionLabel}
                onAction={onAdvanceWalkthrough}
                onSkip={onDismissWalkthrough}
                align="end"
              />
            ) : null}
          </div>
        </div>
      </header>

      {showPerformanceStats ? (
        <p className="stats-line">
          <span>Timing <span className="stats-value">{timingLabel}</span></span>
          <span aria-hidden="true">·</span>
          <span>Chord <span className={`stats-value ${chordLabel === '✓' ? 'is-good' : (chordLabel === '✕' ? 'is-bad' : '')}`.trim()}>{chordLabel}</span></span>
          <span aria-hidden="true">·</span>
          <span>Streak <span className="stats-value">{streak}</span></span>
          <span aria-hidden="true">·</span>
          <span>Mastery <span className="stats-value">{Math.round(deckMasteryPct)}%</span></span>
        </p>
      ) : <span aria-hidden="true" />}

      {openPicker === 'lesson' && (
        <PracticeInsight phrase={phrase} scalePrompt={scalePrompt} eventIndex={currentEventIndex}
          activeNotes={activeNotes} onHearInterval={onHearInterval} onClose={closePicker}
          canSkip={selectedExercises.length > 1 && selectedExercises.includes(scalePrompt?.scaleId ?? phrase?.progressionId ?? '')}
          onSkip={onSkipToday} />
      )}
      {openPicker === 'exercise' && (
        <PracticePicker
          title={isScaleMode ? 'Scales' : 'Progressions'}
          noun={isScaleMode ? 'scale' : 'progression'}
          items={isScaleMode ? exercisePickerItems : exercisePickerItems.map(item => ({ ...item, label: enDashProgression(item.label) }))}
          selected={exercisePickerItems.filter(item =>
            !(isScaleMode ? config.excludedScaleIds as string[] : config.excludedProgressionIds)?.includes(item.id)
          ).map(item => item.id)}
          current={scalePrompt?.scaleId ?? phrase?.progressionId}
          onClose={closePicker}
          onSave={edit => onEditSet(isScaleMode ? 'scales' : 'progressions', edit)}
        />
      )}

      {openPicker === 'key' && (
        <PracticePicker
          title="Keys"
          noun="key"
          items={inPracticeOrder(CIRCLE_OF_FIFTHS_CLOCKWISE, config.practiceOrder?.keys).map(id => ({
            id, label: id === 'Gb' ? 'F♯ / G♭' : displayMusicText(id),
          }))}
          current={currentKeyDisplay}
          selected={availableKeyRoots}
          keyOptions={{ keySet: config.keySet, lane: phrase?.lane ?? config.lane, scaleId: scalePrompt?.scaleId }}
          onClose={closePicker}
          onSave={edit => onEditSet('keys', edit)}
        />
      )}

      {openPicker === 'content' && (
        <PracticePicker
          title="Curriculum"
          noun="block"
          items={inPracticeOrder(CONTENT_BLOCKS.map(block => block.id), config.practiceOrder?.blocks).map(id => {
            const block = getContentBlock(id)!;
            const empty = isScaleMode
              ? block.scaleModeScaleIds.every(scale => config.excludedScaleIds?.includes(scale))
              : block.progressionIds.every(progression => config.excludedProgressionIds?.includes(progression));
            return {
              id, label: block.label, subtitle: block.description,
              unavailable: empty ? `No ${isScaleMode ? 'scales' : 'progressions'} checked in this block.` : undefined,
            };
          })}
          selected={config.enabledContentBlockIds}
          current={activeBlockId}
          options={config}
          onClose={closePicker}
          onSave={edit => onEditSet('blocks', edit)}
        />
      )}

      {walkthroughActive ? <div className="walkthrough-overlay" aria-hidden="true" /> : null}

      <div data-keys-visible={keyboardVisible} className={`practice-workstack ${!showWheel ? 'is-circle-hidden' : ''}`.trim()}>
        <div
          className={`practice-notation-slot ${!isStandalonePromptMode ? 'is-circle-cycle-target' : ''}`.trim()}
          role={!isStandalonePromptMode ? 'button' : undefined}
          tabIndex={!isStandalonePromptMode ? 0 : undefined}
          aria-label={!isStandalonePromptMode ? notationStripLabel : undefined}
          title={!isStandalonePromptMode ? notationStripLabel : undefined}
          onClick={!isStandalonePromptMode ? onToggleCircleVisualizationMode : undefined}
          onKeyDown={!isStandalonePromptMode
            ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onToggleCircleVisualizationMode();
                }
              }
            : undefined}
        >
          {isFlashcardMode && currentToken ? (
            <FlashcardPrompt symbol={currentToken.symbol} revealed={showFlashcardScaffolding} />
          ) : null}
          {!hasPrimaryPrompt && exercisePickerItems.length > 0 && !selectedExercises.length ? (
            <div className="notation-strip empty">
              <button type="button" className="primary" onClick={() => setOpenPicker('exercise')}>
                {isScaleMode ? 'Choose scales' : 'Choose progressions'}
              </button>
            </div>
          ) : notationVisible ? (
            <NotationStrip
              phrase={phrase}
              scalePrompt={scalePrompt}
              hasCompatiblePhrases={hasCompatiblePhrases}
              clef={clef}
              exerciseMode={exerciseMode}
              currentEventIndex={currentEventIndex}
              completedEventIds={completedEventIds}
              completedScaleNoteIndices={completedScaleNoteIndices}
              currentScaleNoteIndex={currentScaleNoteIndex}
              theme={theme}
            />
          ) : null}
        </div>

        {showWheel ? (
          <aside className="practice-sidebar">
            {circleVisualizationMode!=='chord_arrows'||isStandalonePromptMode?<div className="pg lesson-fold">
              <Wheel pitches={guide.notes} root={guide.root} spelling={guide.spellings} mode="Exercise" fifths={fifths}
                fold={()=>setFifths(!fifths)} onPitch={n=>onHearInterval(names[n])}
                sounding={[...activeNotes]} veil={false} clues={[]}/>
              <div className="lesson-shapes">
                <b>{guide.symbol}</b>
                <span>{guide.spellings.join(' · ')}</span>
                {line.length>1 && <div className="lesson-line">{line.map((step,i)=>
                  <span key={i} aria-current={i===currentEventIndex?'step':undefined}><Silhouette chord={step} fifths={fifths}/>{step.symbol}</span>)}</div>}
              </div>
            </div>:<CircleOfFifths
              currentTonic={phrase?.tonic ?? null}
              currentChordRoot={currentToken?.pitchClasses[0] ?? null}
              currentChordPitchClasses={currentToken?.pitchClasses ?? []}
              visualizationMode={circleVisualizationMode}
              symbol={currentToken?.symbol}
              activeNotes={activeNotes}
              onHearInterval={onHearInterval}
            />}
          </aside>
        ) : null}

        {keyboardVisible ? (
          <div
            className={`keyboard-lane ${keyboardLaneIsLabelCycleTarget ? 'is-label-cycle-target' : ''}`.trim()}
            role={keyboardLaneIsLabelCycleTarget ? 'button' : undefined}
            tabIndex={keyboardLaneIsLabelCycleTarget ? 0 : undefined}
            aria-label={keyboardLaneIsLabelCycleTarget ? keyboardLaneLabel : undefined}
            title={keyboardLaneIsLabelCycleTarget ? keyboardLaneLabel : undefined}
            onClick={keyboardLaneIsLabelCycleTarget ? onToggleScaleGuideLabelMode : undefined}
            onKeyDown={keyboardLaneIsLabelCycleTarget
              ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onToggleScaleGuideLabelMode();
                  }
                }
              : undefined}
          >
            {inputMode === 'qwerty' ? (
              <QwertyView
                tonic={scalePrompt?.tonic ?? phrase?.tonic ?? null}
                mode={exerciseMode}
                clef={clef}
                octaveShift={qwertyOctaveShift}
                targetNotes={keyboardTargetNotes}
                scalePrompt={scalePrompt}
                completedScaleNoteIndices={completedScaleNoteIndices}
                flashcardAcceptedPitchClasses={flashcardAcceptedPitchClasses}
                chordTonePitchClasses={chordTonePitchClasses}
                currentScalePitchClasses={currentScalePitchClasses}
                currentScaleGuideLabels={currentScaleGuideLabels}
                nextScalePitchClasses={nextScalePitchClasses}
                nextScaleGuideLabels={nextScaleGuideLabels}
                activeNotes={activeNotes}
                highlightColor={chordHighlightColor}
              />
            ) : (
              <PianoView
                tonic={scalePrompt?.tonic ?? phrase?.tonic ?? null}
                mode={exerciseMode}
                clef={clef}
                rhythm={metronomeEnabled ? null : <PracticeRhythm tempo={tempo} />}
                centerMidi={center}
                minMidi={minMidi}
                maxMidi={maxMidi}
                targetNotes={keyboardTargetNotes}
                scalePrompt={scalePrompt}
                completedScaleNoteIndices={completedScaleNoteIndices}
                flashcardAcceptedPitchClasses={flashcardAcceptedPitchClasses}
                chordTonePitchClasses={chordTonePitchClasses}
                currentScalePitchClasses={currentScalePitchClasses}
                currentScaleGuideLabels={currentScaleGuideLabels}
                nextScalePitchClasses={nextScalePitchClasses}
                nextScaleGuideLabels={nextScaleGuideLabels}
                activeNotes={activeNotes}
                highlightColor={chordHighlightColor}
                onNoteOn={onTouchNoteOn}
                onNoteOff={onTouchNoteOff}
              />
            )}
          </div>
        ) : null}
      </div>

    </section>
  );
}
