import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  getContentBlock,
  SCALE_FAMILY_OPTIONS,
} from './content/curriculum';
import {
  currentBlock, practiceBlocks, practiceExercises, practiceRoots,
} from './lib/engine/practiceNavigation';
import { editPracticeSet, normalizePracticeSets, skipExercise, skippedToday, stepInSet, type PracticeSetEdit } from './lib/practiceSets';
import { getScaleOption } from './content/scales';
import { PracticeLayout } from './components/PracticeLayout';
import { PracticeSettingsDrawer, type ThemeMode } from './components/PracticeSettingsDrawer';

import { PianogamiBar, type Room } from './components/PianogamiBar';
import { useBirds } from './lib/useBirds';
import { useAppearance } from './lib/useAppearance';
import { Studio } from './dev/pianogami/Studio';
import type { Chord as DraftChord } from './dev/pianogami/music';
import { Improv } from './components/Improv';
import { exerciseLine, type Guide, type LivePort } from './lib/improv/guide';
import './dev/pianogami/studio.css';
import './styles/pianogami.css';
import { ProgressScreen } from './components/ProgressScreen';
import { progressReview } from './lib/engine/progressReview';
import type { WalkthroughStep } from './components/WalkthroughBubble';
import { createMicFallbackState, microphonePermissionGranted, MicAccessController, type MicConnectionState } from './lib/audio/micAccess';
import { setupAudioUnlock, unlockAudio } from './lib/audio/audioUnlock';
import { createInstrument, volumeToDb, type InstrumentId, type InstrumentPlayer } from './lib/audio/instruments';
import { Metronome } from './lib/audio/metronome';
import type { PitchObservation } from './lib/audio/pitchDetection';
import { PreviewPlayback } from './lib/audio/previewPlayback';
import {
  evaluateAttempt,
  evaluateFlashcardAttempt,
  evaluateMicAttempt,
  evaluateMicFlashcardAttempt,
} from './lib/engine/evaluator';
import {
  evaluateImprovisationAttempt,
  evaluateMicImprovisationAttempt,
} from './lib/engine/improvisationEvaluator';
import {
  activeVoicingFamiliesForPractice,
  availableVoicingFamiliesForConfig,
  countPotentialProgressions,
  generatePhrase,
  listPotentialPhraseVariants,
  playableProgressionIds,
} from './lib/engine/phraseGenerator';
import { generateScalePrompt, listPlayableScaleTargets } from './lib/engine/scalePromptGenerator';
import { applyMasteryUpdate } from './lib/engine/mastery';
import { applyUnlockDecision } from './lib/engine/unlocks';
import { createMidiFallbackState, MidiAccessController, type MidiConnectionState } from './lib/midi/midiAccess';
import { ChordCapture } from './lib/midi/chordCapture';
import { carryoverNotesAfterAdvance, hasAcceptedNotesStillHeld } from './lib/midi/chordAdvance';
import type { ParsedMidiMessage } from './lib/midi/midiParser';
import { ScaleCapture } from './lib/midi/scaleCapture';
import {
  createSyntheticNoteMessage,
  defaultQwertyOctaveShiftForClef,
  isTextInputTarget,
  noteNumberForBinding,
  octaveShiftForAction,
  qwertyBindingForKey,
  qwertyControlActionForKey,
  qwertyFriendlyRangeForOctaveShift,
} from './lib/input/qwertyInput';
import { MicCapture, type MicCaptureDebugEvent } from './lib/input/micCapture';
import { filterMicOverlapPitchClasses } from './lib/input/micOverlap';
import { usePracticeSave } from './lib/auth/usePracticeSave';
import { getSupabaseClient } from './lib/auth/supabaseClient';
import { buildProgressionMasterySummaries, MASTERY_MIN_ATTEMPTS } from './lib/progressionMastery';
import { createDefaultProgressState, loadProgressState, pushAttempt, pushSession } from './lib/storage/progressStore';
import { median, midiToPitchClass, pitchClassToSemitone } from './lib/theory/noteUtils';
import { preferredCenterForClef, registerForClef } from './lib/theory/voicingPlacement';
import { buildChordToken } from './lib/theory/chordToken';
import { orderedVoicingFamilies } from './lib/voicingFamilies';
import {
  degreeLabelsForScale,
  intersectPitchClasses,
  pitchClassesForScale,
  pitchClassesForScaleIds,
} from './lib/theory/scaleMap';
import { progressionSubtitle } from './lib/progressionLabels';
import { resolveRomanToChord } from './lib/theory/roman';
import type { ContentBlockId, EvaluationResult, Phrase, PhraseEvent, ScaleId, ScalePrompt, VoicingFamily } from './types/music';
import type { AttemptRecord, InputMode, PracticeList, ProgressState } from './types/progress';

type Screen = Room | 'progress';
const FOOTPEDAL_RELEASE_WINDOW_MS = 650;
const THEME_STORAGE_KEY = 'modal-muscle-memory-theme';
const WALKTHROUGH_STORAGE_KEY = 'modal-muscle-memory-walkthrough-seen';
const WALKTHROUGH_DEBUG_PARAM = 'walkthrough';
const MIC_DEBUG_QUERY_PARAM = 'micdebug';
const MIC_DEBUG_STORAGE_KEY = 'modal-muscle-memory-mic-debug';
const WALKTHROUGH_STEPS: WalkthroughStep[] = ['exercise', 'key', 'content', 'settings'];
const MIC_OVERLAP_GRACE_MS = 260;

interface ExercisePickerItem {
  id: string;
  label: string;
  subtitle: string;
  masteryLabel: string;
  detailLabel: string;
  mastered: boolean;
}

function readPreference(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function savePreference(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* Session-only preference. */ }
}

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'system';
  }

  const savedTheme = readPreference(THEME_STORAGE_KEY);
  if (savedTheme === 'light' || savedTheme === 'dark') {
    return savedTheme;
  }
  // 'focus' was removed; stored values migrate to dark.
  if (savedTheme === 'focus') {
    return 'dark';
  }

  return 'system';
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function walkthroughDebugEnabled(): boolean {
  if (typeof window === 'undefined' || !import.meta.env.DEV) {
    return false;
  }

  const value = new URLSearchParams(window.location.search).get(WALKTHROUGH_DEBUG_PARAM);
  return truthyDebugValue(value);
}

function truthyDebugValue(value: string | null): boolean {
  if (value === null) {
    return false;
  }

  return value === '1' || value === 'true' || value === 'debug';
}

function micDebugEnabled(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  const searchValue = new URLSearchParams(window.location.search).get(MIC_DEBUG_QUERY_PARAM);
  if (truthyDebugValue(searchValue)) {
    return true;
  }

  return truthyDebugValue(readPreference(MIC_DEBUG_STORAGE_KEY));
}

function loadInitialWalkthroughStep(): WalkthroughStep | null {
  if (typeof window === 'undefined') {
    return null;
  }

  if (walkthroughDebugEnabled()) {
    return WALKTHROUGH_STEPS[0];
  }

  return readPreference(WALKTHROUGH_STORAGE_KEY) === 'done'
    ? null
    : WALKTHROUGH_STEPS[0];
}

interface PendingChordAdvance {
  nextIndex: number | null;
  acceptedNotes: number[];
  submittedAtMs: number;
  completedPhrase?: Phrase;
  requiresSustainRelease?: boolean;
  eventId?: string;
  tokenId?: string;
  transitionFromTokenId?: string | null;
  pendingResult?: EvaluationResult;
  pendingAttemptRecord?: AttemptRecord;
}

interface AttemptSubmissionOptions {
  inputSource?: InputMode;
  detectedPitchClasses?: string[];
}

interface MicOverlapState {
  pitchClasses: string[];
  expiresAt: number;
}

interface ImprovisationOverlayContext {
  chordTonePitchClasses: string[];
  currentScalePitchClasses: string[];
  currentScaleDegreeLabels: Record<string, string>;
  currentScaleNoteLabels: Record<string, string>;
  nextScalePitchClasses: string[];
  nextScaleDegreeLabels: Record<string, string>;
  nextScaleNoteLabels: Record<string, string>;
  sharedScalePitchClasses: string[];
  allowedPitchClasses: string[];
}

interface SelectionLocks {
  exercise: boolean;
  key: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeAttemptId(): string {
  return `attempt:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
}

function makeSessionId(): string {
  return `session:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeTempo(input: number): number {
  if (!Number.isFinite(input)) {
    return 78;
  }
  const rounded = Math.round(input);
  return Math.min(220, Math.max(40, rounded));
}

function unique(items: string[]): string[] {
  return [...new Set(items)];
}

function activeMicOverlapPitchClasses(
  overlap: MicOverlapState,
  now: number,
): string[] {
  return overlap.expiresAt > now ? overlap.pitchClasses : [];
}

function nextMicOverlapState(
  pitchClasses: string[],
  submittedAtMs: number,
): MicOverlapState {
  return {
    pitchClasses,
    expiresAt: submittedAtMs + MIC_OVERLAP_GRACE_MS,
  };
}

function cycleIndex(length: number, currentIndex: number, direction: 'forward' | 'backward'): number {
  if (length <= 0) {
    return -1;
  }

  const offset = direction === 'forward' ? 1 : -1;
  const baseIndex = currentIndex >= 0 ? currentIndex : 0;
  return (baseIndex + offset + length) % length;
}

const DISPLAY_NOTE_LABELS: Record<string, string> = {
  C: 'C',
  'C#': 'Db',
  D: 'D',
  'D#': 'Eb',
  E: 'E',
  F: 'F',
  'F#': 'Gb',
  G: 'G',
  'G#': 'Ab',
  A: 'A',
  'A#': 'Bb',
  B: 'B',
};

const SPECIFIC_RHYTHM_IDS = [
  'block_whole',
  'halves',
  'quarters',
  'charleston',
  'tresillo_332',
  'backbeat_2_4',
  'push_2and_hold',
  'anticipation_4and',
  'push_4and_hold',
  'hold_from_3',
  'offbeat_1and_3',
  'syncopated_2and_4',
  'late_pickup_4',
  'floating_2and',
] as const;
const FLASHCARD_DEFAULT_VOICINGS: VoicingFamily[] = ['closed_7th', 'inversion_1', 'inversion_2'];

function normalizeVoicingSelection(
  exerciseConfig: ProgressState['exerciseConfig'],
  resetToAvailable: boolean,
): ProgressState['exerciseConfig'] {
  const availableVoicings = availableVoicingFamiliesForConfig(exerciseConfig);
  const flashcardDefaults = orderedVoicingFamilies(
    FLASHCARD_DEFAULT_VOICINGS.filter((voicing) => availableVoicings.includes(voicing)),
  );
  const preferredSelection = exerciseConfig.mode === 'chord_flashcards' && flashcardDefaults.length > 0
    ? flashcardDefaults
    : availableVoicings;
  const nextSelected = orderedVoicingFamilies(
    (resetToAvailable ? preferredSelection : exerciseConfig.selectedVoicings)
      .filter((voicing) => availableVoicings.includes(voicing)),
  );

  return {
    ...exerciseConfig,
    selectedVoicings: nextSelected.length > 0 ? nextSelected : preferredSelection,
  };
}

function normalizeRhythmSelection(selection: ProgressState['exerciseConfig']['rhythm']): ProgressState['exerciseConfig']['rhythm'] {
  if (selection.includes('all')) {
    return ['all'];
  }

  const specifics = [...new Set(selection.filter((item): item is typeof SPECIFIC_RHYTHM_IDS[number] => item !== 'all'))];
  if (specifics.length === 0) {
    return ['all'];
  }

  if (SPECIFIC_RHYTHM_IDS.every((id) => specifics.includes(id))) {
    return ['all'];
  }

  return specifics;
}

function toggleRhythmSelection(
  current: ProgressState['exerciseConfig']['rhythm'],
  option: 'all' | typeof SPECIFIC_RHYTHM_IDS[number],
): ProgressState['exerciseConfig']['rhythm'] {
  if (option === 'all') {
    return ['all'];
  }

  if (current.includes('all')) {
    return [option];
  }

  const next = current.includes(option)
    ? current.filter((id) => id !== option)
    : [...current, option];

  return normalizeRhythmSelection(next);
}

function labelMapFromPitchClasses(pitchClasses: string[]): Record<string, string> {
  return unique(pitchClasses).reduce<Record<string, string>>((result, pitchClass) => {
    result[pitchClass] = DISPLAY_NOTE_LABELS[pitchClass] ?? pitchClass;
    return result;
  }, {});
}

function improvisationOverlayForEvent(
  phrase: Phrase | null,
  currentEventIndex: number,
): ImprovisationOverlayContext {
  if (!phrase) {
    return {
      chordTonePitchClasses: [],
      currentScalePitchClasses: [],
      currentScaleDegreeLabels: {},
      currentScaleNoteLabels: {},
      nextScalePitchClasses: [],
      nextScaleDegreeLabels: {},
      nextScaleNoteLabels: {},
      sharedScalePitchClasses: [],
      allowedPitchClasses: [],
    };
  }

  const event = phrase.events[currentEventIndex];
  const token = event ? phrase.tokensById[event.chordTokenId] : null;
  const currentStep = event ? phrase.progression.steps[event.progressionStepIndex] : null;
  if (!event || !token || !currentStep) {
    return {
      chordTonePitchClasses: [],
      currentScalePitchClasses: [],
      currentScaleDegreeLabels: {},
      currentScaleNoteLabels: {},
      nextScalePitchClasses: [],
      nextScaleDegreeLabels: {},
      nextScaleNoteLabels: {},
      sharedScalePitchClasses: [],
      allowedPitchClasses: [],
    };
  }

  const currentRoot = resolveRomanToChord(phrase.tonic, currentStep.roman).rootPitchClass;
  const currentScalePitchClasses = pitchClassesForScaleIds(
    currentRoot,
    [...currentStep.recommendedScaleIds, ...currentStep.colorScaleIds],
  );
  const currentGuideScaleId = currentStep.recommendedScaleIds[0] ?? currentStep.colorScaleIds[0] ?? null;
  const currentGuidePitchClasses = currentGuideScaleId ? pitchClassesForScale(currentRoot, currentGuideScaleId) : [];
  const currentScaleNoteLabels = labelMapFromPitchClasses(currentGuidePitchClasses);
  const currentScaleGuideLabels = currentGuideScaleId ? degreeLabelsForScale(currentRoot, currentGuideScaleId) : {};

  const nextStep = phrase.progression.steps[event.progressionStepIndex + 1];
  const nextScalePitchClasses = nextStep
    ? pitchClassesForScaleIds(
      resolveRomanToChord(phrase.tonic, nextStep.roman).rootPitchClass,
      [...nextStep.recommendedScaleIds, ...nextStep.colorScaleIds],
    )
    : [];
  const nextGuideScaleId = nextStep ? (nextStep.recommendedScaleIds[0] ?? nextStep.colorScaleIds[0] ?? null) : null;
  const nextGuideRoot = nextStep ? resolveRomanToChord(phrase.tonic, nextStep.roman).rootPitchClass : null;
  const nextGuidePitchClasses = nextGuideScaleId && nextGuideRoot ? pitchClassesForScale(nextGuideRoot, nextGuideScaleId) : [];
  const nextScaleNoteLabels = labelMapFromPitchClasses(nextGuidePitchClasses);
  const nextScaleGuideLabels = nextGuideScaleId && nextGuideRoot ? degreeLabelsForScale(nextGuideRoot, nextGuideScaleId) : {};

  const sharedScalePitchClasses = intersectPitchClasses(currentScalePitchClasses, nextScalePitchClasses);
  const chordTonePitchClasses = unique(token.pitchClasses);
  const allowedPitchClasses = unique([
    ...chordTonePitchClasses,
    ...currentScalePitchClasses,
    ...nextScalePitchClasses,
  ]);

  return {
    chordTonePitchClasses,
    currentScalePitchClasses,
    currentScaleDegreeLabels: currentScaleGuideLabels,
    currentScaleNoteLabels,
    nextScalePitchClasses,
    nextScaleDegreeLabels: nextScaleGuideLabels,
    nextScaleNoteLabels,
    sharedScalePitchClasses,
    allowedPitchClasses,
  };
}

function acceptedFlashcardTokensForEvent(
  phrase: Phrase | null,
  currentEventIndex: number,
  config: ProgressState['exerciseConfig'],
  settings: ProgressState['settings'],
): Phrase['tokensById'][string][] {
  if (!phrase) {
    return [];
  }

  const event = phrase.events[currentEventIndex];
  const step = event ? phrase.progression.steps[event.progressionStepIndex] : null;
  if (!event || !step) {
    return [];
  }

  const selectedVoicings = activeVoicingFamiliesForPractice({
    ...createDefaultProgressState(),
    exerciseConfig: config,
    settings,
  });
  const allowedVoicings = orderedVoicingFamilies(
    selectedVoicings.filter((voicing) => phrase.progression.allowedVoicings.includes(voicing)),
  );
  if (allowedVoicings.length === 0) {
    return [];
  }

  const midiRange = {
    min: settings.registerMin,
    max: settings.registerMax,
  };
  const preferredCenterMidi = preferredCenterForClef(settings.staffClef, midiRange);

  return allowedVoicings.map((voicingFamily) => buildChordToken({
    tonic: phrase.tonic,
    lane: phrase.lane,
    roman: step.roman,
    voicingFamily,
    midiRange,
    maxVoiceMotionSemitones: phrase.progression.maxVoiceMotionSemitones,
    preferredCenterMidi,
  }));
}

function flashcardAttemptStillPossible(
  playedNotes: number[],
  acceptableTokens: Phrase['tokensById'][string][],
): boolean {
  const playedPitchClasses = unique(playedNotes.map((note) => midiToPitchClass(note)));
  if (playedPitchClasses.length === 0) {
    return false;
  }

  return acceptableTokens.some((token) => {
    const allowedPitchClasses = new Set([...token.requiredPitchClasses, ...token.optionalPitchClasses]);
    return playedPitchClasses.every((pitchClass) => allowedPitchClasses.has(pitchClass));
  });
}

function exerciseSignature({ exerciseConfig, settings }: ProgressState) {
  // A new device may still have the default config without the optional lists.
  return JSON.stringify([settings.staffClef, settings.registerMin, settings.registerMax,
    { ...normalizePracticeSets(), ...exerciseConfig }]);
}

export default function App() {
  const client = useMemo(() => getSupabaseClient(), []);
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    if (!client) return;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      // A refresh can restore a session after an offline INITIAL_SESSION.
      // The user ID key below preserves live practice for the same account.
      const next = session?.user ?? null;
      setUser(current => current?.id === next?.id && current?.email === next?.email ? current : next);
    });
    return () => subscription.unsubscribe();
  }, [client]);

  return <Practice key={user?.id ?? 'guest'} client={client} user={user} />;
}

function Practice({ client, user }: { client: SupabaseClient | null; user: User | null }) {
  const [progress, setProgress] = useState(() => loadProgressState(user?.id));
  const progressRef = useRef(progress);
  const currentProgress = useCallback(() => progressRef.current, []);
  const walkthroughDebug = useMemo(() => walkthroughDebugEnabled(), []);
  const micDebugTraceEnabled = useMemo(() => micDebugEnabled(), []);
  const [screen, setScreen] = useState<Screen>('practice');
  const skins = useBirds();
  const appearance = useAppearance(skins.bird);
  const {practice: creditPlay} = skins;
  const collection = useRef<HTMLDialogElement>(null);
  const livePort = useRef<LivePort>(null);
  const [draft, setDraft] = useState<DraftChord[]>([]);
  const [improvLine,setImprovLine] = useState<Guide[]>([]);
  const heldSince = useRef(new Map<number, number>());
  useEffect(()=>{
    const held=heldSince.current;
    const clear=()=>held.clear();
    const interval=window.setInterval(()=>{
      const now=performance.now();
      for(const start of held.values())if(now-start<30000){creditPlay();break}
    },1000)
    document.addEventListener('visibilitychange',clear)
    return ()=>{clearInterval(interval);document.removeEventListener('visibilitychange',clear)}
  },[creditPlay])
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'input' | 'display' | 'account' | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const [walkthroughStep, setWalkthroughStep] = useState<WalkthroughStep | null>(() => loadInitialWalkthroughStep());

  const [phrase, setPhrase] = useState<Phrase | null>(null);
  const phraseRef = useRef<Phrase | null>(null);
  const modeBeforeReview = useRef<ProgressState['exerciseConfig']['mode']>('guided');
  const [scalePromptSeed, setScalePromptSeed] = useState(() => ({ nonce: 0, draw: Math.random() }));
  const [scalePromptOverrides, setScalePromptOverrides] = useState<{
    scaleId?: ScaleId;
    tonic?: string;
  }>({});
  const [completedScaleNoteIndices, setCompletedScaleNoteIndices] = useState<Set<number>>(new Set());
  const [currentScaleNoteIndex, setCurrentScaleNoteIndex] = useState(0);
  const currentScaleNoteIndexRef = useRef(0);
  const [currentEventIndex, setCurrentEventIndex] = useState(0);
  const currentEventIndexRef = useRef(0);
  const [completedEventIds, setCompletedEventIds] = useState<Set<string>>(new Set());
  const [latestEvaluation, setLatestEvaluation] = useState<EvaluationResult | null>(null);
  const [flashcardScaffoldingVisible, setFlashcardScaffoldingVisible] = useState(false);

  const [midiNotes, setMidiNotes] = useState<Set<number>>(new Set());
  const [keyboardTargetOverrideNotes, setKeyboardTargetOverrideNotes] = useState<number[] | null>(null);
  const [streak, setStreak] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  // TODO: Add a voicing lock alongside exercise/key locks so players can drill one
  // progression + voicing shape across all 12 keys without the voicing rotating.
  const [selectionLocks, setSelectionLocks] = useState<SelectionLocks>({ exercise: false, key: false });
  const isRunningRef = useRef(false);

  const [midiState, setMidiState] = useState<MidiConnectionState>(createMidiFallbackState());
  const [micState, setMicState] = useState<MicConnectionState>(createMicFallbackState());
  const [qwertyOctaveShift, setQwertyOctaveShift] = useState(() => defaultQwertyOctaveShiftForClef(progress.settings.staffClef));
  const micEnabledRef = useRef(false);

  const metronomeRef = useRef<Metronome>(new Metronome());
  const previewRef = useRef<PreviewPlayback>(new PreviewPlayback());
  const instrumentPlayerRef = useRef<InstrumentPlayer | null>(null);
  const instrumentPreviewTimeoutRef = useRef<number | null>(null);

  /**
   * The one shared instrument voice for user notes and reference playback, created
   * before the first key is played. Reads the current settings, wires
   * master volume, and attaches the player to preview playback.
   */
  const ensureInstrumentPlayer = useCallback((): InstrumentPlayer => {
    const existing = instrumentPlayerRef.current;
    if (existing) {
      return existing;
    }

    const settings = progressRef.current.settings;
    const player = createInstrument(settings.instrument, { baseUrl: import.meta.env.BASE_URL });
    player.setVolume(volumeToDb(settings.volume));
    instrumentPlayerRef.current = player;
    previewRef.current.setInstrumentPlayer(player);
    return player;
  }, []);
  const captureRef = useRef<ChordCapture>(new ChordCapture({ simultaneityWindowMs: 90 }));
  const micCaptureRef = useRef<MicCapture>(new MicCapture());
  const scaleCaptureRef = useRef<ScaleCapture>(new ScaleCapture());
  const midiControllerRef = useRef<MidiAccessController | null>(null);
  const micControllerRef = useRef<MicAccessController | null>(null);
  const qwertyOctaveShiftRef = useRef(defaultQwertyOctaveShiftForClef(progress.settings.staffClef));
  const qwertyPressedNotesRef = useRef<Map<string, number>>(new Map());
  const phraseStartAtMsRef = useRef(0);
  const phraseStartedAtIsoRef = useRef<string | null>(null);
  const previousTokenIdRef = useRef<string | null>(null);
  const previousEventEndNotesRef = useRef<number[]>([]);
  const phraseAttemptHistoryRef = useRef<AttemptRecord[]>([]);
  const pendingAdvanceRef = useRef<PendingChordAdvance | null>(null);
  const carryoverNotesRef = useRef<Set<number>>(new Set());
  const micOverlapRef = useRef<MicOverlapState>({ pitchClasses: [], expiresAt: 0 });
  const suppressCarryoverDisplayRef = useRef(false);
  const previewRequestIdRef = useRef(0);
  const selectionLocksRef = useRef<SelectionLocks>({ exercise: false, key: false });
  const scaleAdvanceTimerRef = useRef<number | null>(null);

  const [preferredBlock, setPreferredBlock] = useState<ContentBlockId>();

  const potentialPhraseVariants = useMemo(() => listPotentialPhraseVariants(progress), [progress]);
  const potentialProgressionCount = useMemo(() => countPotentialProgressions(progress), [progress]);
  const playableScaleTargetCount = useMemo(
    () => listPlayableScaleTargets(progress.exerciseConfig).length,
    [progress.exerciseConfig],
  );
  const inputMode = progress.settings.inputMode;
  const midiInputId = progress.settings.midiInputId;
  const [playMidiNotes, setMidiPlaybackEnabled] = useState(false);
  const midiPlaybackRef = useRef(false);
  const setPlayMidiNotes = useCallback((enabled: boolean) => {
    // MIDI packets can arrive between a source change and the next render.
    midiPlaybackRef.current = enabled;
    setMidiPlaybackEnabled(enabled);
  }, []);
  const playInputNotes = inputMode === 'midi' ? playMidiNotes : progress.settings.playInputNotes;
  const practiceCountsTowardProgress = progress.settings.practiceTrackingMode === 'test';

  const deckMasteryPct = useMemo(() => {
    const stats = Object.values(progress.nodeMastery).map((stat) => stat.accuracyEwma);
    if (stats.length === 0) {
      return 0;
    }

    const average = stats.reduce((sum, value) => sum + value, 0) / stats.length;
    return average * 100;
  }, [progress.nodeMastery]);

  // Preload Tone and hook capture-phase gesture listeners so the first tap can
  // unlock WebKit's suspended AudioContext synchronously.
  useEffect(() => setupAudioUnlock(), []);

  useEffect(() => () => {
    if (scaleAdvanceTimerRef.current !== null) {
      window.clearTimeout(scaleAdvanceTimerRef.current);
    }
  }, []);

  useEffect(() => {
    selectionLocksRef.current = selectionLocks;
  }, [selectionLocks]);

  useEffect(() => {
    qwertyOctaveShiftRef.current = qwertyOctaveShift;
  }, [qwertyOctaveShift]);

  useEffect(() => {
    currentEventIndexRef.current = currentEventIndex;
  }, [currentEventIndex]);

  useEffect(() => () => {
    previewRef.current.stopInputNotes();
    previewRef.current.stop();
    metronomeRef.current.stop();
    if (instrumentPreviewTimeoutRef.current !== null) {
      window.clearTimeout(instrumentPreviewTimeoutRef.current);
    }
    instrumentPlayerRef.current?.dispose();
    instrumentPlayerRef.current = null;
  }, []);

  useEffect(() => {
    isRunningRef.current = isRunning;
  }, [isRunning]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  const resolvedTheme: 'light' | 'dark' = theme === 'system'
    ? (systemPrefersDark ? 'dark' : 'light')
    : theme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
    savePreference(THEME_STORAGE_KEY, theme);
  }, [theme, resolvedTheme]);

  useEffect(() => {
    document.documentElement.dataset.immersive = progress.settings.immersiveMode ? 'true' : 'false';
  }, [progress.settings.immersiveMode]);

  const completeWalkthrough = useCallback(() => {
    if (!walkthroughDebug) {
      savePreference(WALKTHROUGH_STORAGE_KEY, 'done');
    }
    setWalkthroughStep(null);
  }, [walkthroughDebug]);

  const dismissWalkthrough = useCallback(() => {
    completeWalkthrough();
  }, [completeWalkthrough]);

  const advanceWalkthrough = useCallback(() => {
    if (!walkthroughStep) {
      return;
    }

    const currentIndex = WALKTHROUGH_STEPS.indexOf(walkthroughStep);
    const nextStep = WALKTHROUGH_STEPS[currentIndex + 1] ?? null;
    if (!nextStep) {
      completeWalkthrough();
      return;
    }

    setWalkthroughStep(nextStep);
  }, [completeWalkthrough, walkthroughStep]);

  const updateCurrentEventIndex = useCallback((nextIndex: number) => {
    currentEventIndexRef.current = nextIndex;
    setCurrentEventIndex(nextIndex);
  }, []);

  const resetPracticeSurface = useCallback((nextPhrase: Phrase | null) => {
    if (scaleAdvanceTimerRef.current !== null) {
      window.clearTimeout(scaleAdvanceTimerRef.current);
      scaleAdvanceTimerRef.current = null;
    }
    phraseRef.current = nextPhrase;
    setPhrase(nextPhrase);
    setCompletedScaleNoteIndices(new Set());
    currentScaleNoteIndexRef.current = 0;
    setCurrentScaleNoteIndex(0);
    updateCurrentEventIndex(0);
    setCompletedEventIds(new Set());
    setLatestEvaluation(null);
    setFlashcardScaffoldingVisible(false);
    setMidiNotes(new Set(
      progressRef.current.exerciseConfig.mode === 'scale'
        ? scaleCaptureRef.current.activeNoteNumbers
        : captureRef.current.activeNoteNumbers,
    ));
    metronomeRef.current.stop();
    setIsRunning(false);
    isRunningRef.current = false;
    phraseStartAtMsRef.current = 0;
    phraseStartedAtIsoRef.current = null;
    previousTokenIdRef.current = null;
    previousEventEndNotesRef.current = [];
    phraseAttemptHistoryRef.current = [];
    pendingAdvanceRef.current = null;
    captureRef.current.clearRecent();
    micCaptureRef.current.clearRecent();
    micOverlapRef.current = { pitchClasses: [], expiresAt: 0 };
    scaleCaptureRef.current.clear();
  }, [updateCurrentEventIndex]);

  const scalePrompt = useMemo<ScalePrompt | null>(() => {
    if (progress.exerciseConfig.mode !== 'scale' || !playableScaleTargetCount) {
      return null;
    }

    try {
      return generateScalePrompt({
        config: progress.exerciseConfig,
        progress,
        // A history or tempo update may rebuild progress without advancing the scale.
        promptNonce: scalePromptSeed.nonce,
        random: () => scalePromptSeed.draw,
        scaleIdOverride: scalePromptOverrides.scaleId,
        tonicOverride: scalePromptOverrides.tonic,
      });
    } catch (error) {
      console.error('Unable to generate scale prompt.', error);
      return null;
    }
  }, [
    progress,
    scalePromptOverrides,
    scalePromptSeed,
    playableScaleTargetCount,
  ]);

  useEffect(() => {
    currentScaleNoteIndexRef.current = 0;
  }, [scalePrompt?.id]);

  const regenerateScalePrompt = useCallback((overrides: {
    scaleId?: ScaleId;
    tonic?: string;
  }) => {
    setScalePromptOverrides(overrides);
    const draw = Math.random();
    setScalePromptSeed(current => ({ nonce: current.nonce + 1, draw }));
  }, []);

  const syncVisibleMidiNotes = useCallback(() => {
    if (inputMode === 'mic') {
      setMidiNotes(new Set(micCaptureRef.current.activeNoteNumbers));
      return;
    }

    setMidiNotes(new Set(
      progressRef.current.exerciseConfig.mode === 'scale'
        ? scaleCaptureRef.current.activeNoteNumbers
      : captureRef.current.activeNoteNumbers,
    ));
  }, [inputMode]);
  const keyboardActiveNotes = midiNotes;

  useEffect(() => {
    if (!micDebugTraceEnabled) {
      micCaptureRef.current.setDebugLogger(null);
      return;
    }

    micCaptureRef.current.setDebugLogger((event: MicCaptureDebugEvent) => {
      console.debug('[mic-chord-debug]', event.type, {
        t: Math.round(event.timestamp),
        ...event.payload,
      });
    });
  }, [micDebugTraceEnabled]);

  const reconcileCarryoverDisplay = useCallback(() => {
    if (!suppressCarryoverDisplayRef.current) {
      return;
    }

    const activeNotes = captureRef.current.activeNoteNumbers;
    carryoverNotesRef.current = new Set(
      Array.from(carryoverNotesRef.current).filter((note) => activeNotes.has(note)),
    );

    if (carryoverNotesRef.current.size === 0) {
      suppressCarryoverDisplayRef.current = false;
      setKeyboardTargetOverrideNotes(null);
    }
  }, []);

  const currentRequiredPitchClasses = useCallback(() => {
    const workingPhrase = phraseRef.current;
    const targetEvent = workingPhrase?.events[currentEventIndexRef.current] ?? null;
    return targetEvent
      ? workingPhrase?.tokensById[targetEvent.chordTokenId]?.requiredPitchClasses ?? []
      : [];
  }, []);

  const beatOffsetForEvent = useCallback((event: PhraseEvent) => (
    ((event.bar - 1) * 4) + (event.beat - 1)
  ), []);

  const currentMetronomeBeatOffset = useCallback((atMs = performance.now()) => {
    const workingPhrase = phraseRef.current;
    if (!workingPhrase || phraseStartAtMsRef.current <= 0) {
      return 0;
    }

    const msPerBeat = 60000 / workingPhrase.tempo;
    return Math.max(0, (atMs - phraseStartAtMsRef.current) / msPerBeat);
  }, []);

  const unlockSelectionLocks = useCallback(() => {
    const nextLocks: SelectionLocks = { exercise: false, key: false };
    selectionLocksRef.current = nextLocks;
    setSelectionLocks(nextLocks);
  }, []);

  const toggleSelectionLock = useCallback((target: keyof SelectionLocks) => {
    setSelectionLocks((current) => {
      const next = { ...current, [target]: !current[target] };
      selectionLocksRef.current = next;
      return next;
    });
  }, []);

  const generateNextPhrase = useCallback((state: ProgressState) => {
    if (state.exerciseConfig.mode === 'scale') {
      setKeyboardTargetOverrideNotes(null);
      resetPracticeSurface(null);
      regenerateScalePrompt({
        scaleId: selectionLocksRef.current.exercise ? scalePrompt?.scaleId : undefined,
        tonic: selectionLocksRef.current.key ? scalePrompt?.tonic : undefined,
      });
      return;
    }

    if (playableProgressionIds(state.exerciseConfig, state).length === 0) {
      setKeyboardTargetOverrideNotes(null);
      resetPracticeSurface(null);
      return;
    }

    carryoverNotesRef.current = new Set(captureRef.current.activeNoteNumbers);
    suppressCarryoverDisplayRef.current = carryoverNotesRef.current.size > 0;
    if (suppressCarryoverDisplayRef.current) {
      const persistedCarryoverTarget = previousEventEndNotesRef.current.length > 0
        ? [...previousEventEndNotesRef.current]
        : Array.from(carryoverNotesRef.current).sort((a, b) => a - b);
      setKeyboardTargetOverrideNotes(persistedCarryoverTarget);
    } else {
      setKeyboardTargetOverrideNotes(null);
    }
    const useKeyboardFriendlyRange = inputMode === 'qwerty';
    const lockedPhrase = phraseRef.current;
    const progressionOverrideId = selectionLocksRef.current.exercise ? lockedPhrase?.progressionId : undefined;
    const tonicOverride = selectionLocksRef.current.key ? lockedPhrase?.tonic : undefined;
    let nextPhrase: Phrase;
    try {
      nextPhrase = generatePhrase({
        config: state.exerciseConfig,
        progress: state,
        tempo: state.settings.tempo,
        midiRange: useKeyboardFriendlyRange
          ? qwertyFriendlyRangeForOctaveShift(qwertyOctaveShiftRef.current)
          : undefined,
        previousPhrase: phraseRef.current?.selection !== 'progress' && (
          (state.exerciseConfig.mode === 'improvisation'
            && state.exerciseConfig.improvisationProgressionMode === 'chained')
          || (state.exerciseConfig.mode === 'guided'
            && state.exerciseConfig.guidedFlowMode === 'musical_chaining')
          || state.exerciseConfig.mode === 'chord_flashcards'
        )
          ? phraseRef.current
          : null,
        progressionOverrideId,
        tonicOverride,
      });
    } catch (error) {
      console.error('Unable to generate next phrase.', error);
      setKeyboardTargetOverrideNotes(null);
      resetPracticeSurface(null);
      return;
    }
    resetPracticeSurface(nextPhrase);
  }, [inputMode, regenerateScalePrompt, resetPracticeSurface, scalePrompt]);

  const generateSelectedPhrase = useCallback((
    config: ProgressState['exerciseConfig'],
    options: {
      tonicOverride?: string;
      progressionOverrideId?: string;
      voicingFamilyOverride?: VoicingFamily;
    } = {},
  ) => {
    if (config.mode === 'scale') {
      setKeyboardTargetOverrideNotes(null);
      resetPracticeSurface(null);
      regenerateScalePrompt({
        scaleId: options.progressionOverrideId as ScaleId | undefined,
        tonic: options.tonicOverride,
      });
      return;
    }

    const useKeyboardFriendlyRange = progressRef.current.settings.inputMode === 'qwerty';

    carryoverNotesRef.current = new Set(captureRef.current.activeNoteNumbers);
    suppressCarryoverDisplayRef.current = false;
    setKeyboardTargetOverrideNotes(null);

    try {
      const nextPhrase = generatePhrase({
        config,
        progress: {
          ...progressRef.current,
          exerciseConfig: config,
        },
        tempo: progressRef.current.settings.tempo,
        midiRange: useKeyboardFriendlyRange
          ? qwertyFriendlyRangeForOctaveShift(qwertyOctaveShiftRef.current)
          : undefined,
        tonicOverride: options.tonicOverride,
        progressionOverrideId: options.progressionOverrideId,
        voicingFamilyOverride: options.voicingFamilyOverride,
      });

      resetPracticeSurface(nextPhrase);
    } catch (error) {
      console.error('Unable to generate selected phrase.', error);
      resetPracticeSurface(null);
    }
  }, [regenerateScalePrompt, resetPracticeSurface]);

  const localActionPending = useRef(false);
  const applyProgress = useCallback((next: ProgressState) => {
    // Only the immediate apply belongs to the local action. A subsequent apply
    // can include changes from a different tab, even in the same save call.
    const localAction = localActionPending.current;
    localActionPending.current = false;
    const previous = progressRef.current;
    progressRef.current = next;
    setProgress(next);

    // Local actions choose their own prompt, including manual jumps and quick reviews.
    // A sync or import has no such action, so replace any incompatible live prompt here.
    if (!localAction && exerciseSignature(previous) !== exerciseSignature(next)) {
      previewRequestIdRef.current++;
      previewRef.current.stop();
      captureRef.current.clear();
      micCaptureRef.current.clear();
      scaleCaptureRef.current.clear();
      unlockSelectionLocks();
      setPreferredBlock(undefined);
      setStreak(0);
      if (previous.settings.staffClef !== next.settings.staffClef) {
        qwertyOctaveShiftRef.current = defaultQwertyOctaveShiftForClef(next.settings.staffClef);
        setQwertyOctaveShift(qwertyOctaveShiftRef.current);
      }
      if (next.exerciseConfig.mode !== 'scale' && !playableProgressionIds(next.exerciseConfig, next).length) {
        setKeyboardTargetOverrideNotes(null);
        resetPracticeSurface(null);
      } else {
        generateSelectedPhrase(next.exerciseConfig);
      }
    } else if (previous.settings.tempo !== next.settings.tempo) {
      const { tempo } = next.settings;
      if (phraseRef.current) {
        phraseRef.current = { ...phraseRef.current, tempo };
        setPhrase(phraseRef.current);
      }
      if (isRunningRef.current && next.settings.metronomeEnabled) metronomeRef.current.setTempo(tempo);
    }
  }, [generateSelectedPhrase, resetPracticeSurface, unlockSelectionLocks]);
  const { commitProgress: persistProgress, ...save } = usePracticeSave(client, user?.id, currentProgress, applyProgress);
  const commitProgress = useCallback((next: ProgressState) => {
    localActionPending.current = true;
    void persistProgress(next);
  }, [persistProgress]);

  const currentExercise = scalePrompt?.scaleId ?? phrase?.progressionId;
  const currentTonic = scalePrompt?.tonic ?? phrase?.tonic;
  const exerciseList = progress.exerciseConfig.mode === 'scale' ? 'scales' : 'progressions';
  const selectedExercises = useMemo(() => practiceExercises(progress.exerciseConfig, progress), [progress]);
  const skipped = skippedToday(progress.exerciseConfig);
  useEffect(() => {
    if (!progress.exerciseConfig.skipped?.exercises.length) return;
    const clearExpired = () => {
      const state = progressRef.current;
      if (!skippedToday(state.exerciseConfig).length) {
        commitProgress({ ...state, exerciseConfig: { ...state.exerciseConfig, skipped: undefined } });
      }
    };
    const tomorrow = new Date();
    tomorrow.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(clearExpired, tomorrow.getTime() - Date.now() + 100);
    document.addEventListener('visibilitychange', clearExpired);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', clearExpired);
    };
  }, [progress.exerciseConfig.skipped, commitProgress]);
  const blocks = practiceBlocks(progress.exerciseConfig, selectedExercises);
  const activeBlock = currentBlock(blocks, currentExercise, preferredBlock);
  const allowedRoots = practiceRoots(progress.exerciseConfig, phrase?.lane, scalePrompt?.scaleId);

  const navigatePractice = useCallback((list: PracticeList, jumpTo?: string, edit?: PracticeSetEdit) => {
    const state = progressRef.current;
    const previous = state.exerciseConfig;
    let config = edit ? { ...editPracticeSet(previous, list, edit), ...edit.options } : previous;
    if (jumpTo && skippedToday(config).includes(jumpTo)) config = skipExercise(config, jumpTo, false);
    const modeChanged = config.mode !== previous.mode;
    if (modeChanged || config.enabledScaleFamilyIds !== previous.enabledScaleFamilyIds) {
      config = normalizeVoicingSelection(config, config.mode === 'chord_flashcards'
        || config.enabledScaleFamilyIds !== previous.enabledScaleFamilyIds);
    }
    if (modeChanged) {
      const improv = config.mode === 'improvisation';
      const next: ProgressState = {
        ...state,
        exerciseConfig: config,
        settings: {
          ...state.settings,
          practiceTrackingMode: improv ? 'play' : 'test',
          scaleGuideLabelMode: improv ? 'degrees' : state.settings.scaleGuideLabelMode,
          showKeyboardPanel: state.settings.inputMode === 'touch' || state.settings.showKeyboardPanel,
        },
      };
      unlockSelectionLocks();
      commitProgress(next);
      setStreak(0);
      if (!jumpTo) {
        generateNextPhrase(next);
        return;
      }
    } else if (config !== previous) {
      commitProgress({ ...state, exerciseConfig: config });
    }

    const exercises = practiceExercises(config, state);
    const roots = practiceRoots(config, phraseRef.current?.lane, scalePrompt?.scaleId);
    const block = list === 'blocks' && jumpTo
      ? practiceBlocks(config, exercises).find(item => item.id === jumpTo)
      : undefined;
    if (list === 'blocks') setPreferredBlock(block?.id);
    const requestedExercise = list === 'scales' || list === 'progressions' ? jumpTo : block?.exercises[0];
    const exercise = requestedExercise ?? (currentExercise && exercises.includes(currentExercise) ? currentExercise : exercises[0]);
    const tonic = list === 'keys' && jumpTo ? jumpTo
      : currentTonic && roots.some(root => root === currentTonic) ? currentTonic : roots[0];

    if (!exercise || !tonic) {
      resetPracticeSurface(null);
      return;
    }
    if (!modeChanged && exercise === currentExercise && tonic === currentTonic) {
      if (scalePrompt && edit) setScalePromptOverrides({ scaleId: scalePrompt.scaleId, tonic });
      return;
    }
    const current = phraseRef.current;
    const firstToken = current?.events[0] ? current.tokensById[current.events[0].chordTokenId] : null;
    generateSelectedPhrase(config, {
      tonicOverride: tonic,
      progressionOverrideId: exercise,
      voicingFamilyOverride: firstToken?.voicingFamily,
    });
  }, [commitProgress, currentExercise, currentTonic, generateNextPhrase, generateSelectedPhrase, resetPracticeSurface, scalePrompt, unlockSelectionLocks]);

  const stepPractice = useCallback((list: PracticeList, direction: 'forward' | 'backward') => {
    const options = list === 'keys' ? allowedRoots : list === 'blocks' ? blocks.map(block => block.id) : selectedExercises;
    const current = list === 'keys' ? currentTonic : list === 'blocks' ? activeBlock?.id : currentExercise;
    const next = stepInSet(options, current, direction);
    if (next && next !== current) navigatePractice(list, next);
  }, [activeBlock, allowedRoots, blocks, currentExercise, currentTonic, navigatePractice, selectedExercises]);

  useEffect(() => {
    if (progress.exerciseConfig.mode === 'scale') {
      if (!scalePrompt && playableScaleTargetCount > 0) {
        generateNextPhrase(progressRef.current);
      }
      return;
    }

    if (!phrase && potentialProgressionCount > 0) {
      generateNextPhrase(progressRef.current);
    }
  }, [phrase, scalePrompt, generateNextPhrase, playableScaleTargetCount, potentialProgressionCount, progress.exerciseConfig.mode]);

  const finishPhrase = useCallback((workingProgress: ProgressState, targetPhrase: Phrase) => {
    const resume = (state: ProgressState) => {
      if (targetPhrase.selection === 'progress' && state.exerciseConfig.mode !== modeBeforeReview.current) {
        state = { ...state, exerciseConfig: { ...state.exerciseConfig, mode: modeBeforeReview.current } };
        commitProgress(state);
      }
      metronomeRef.current.stop();
      setIsRunning(false);
      isRunningRef.current = false;
      pendingAdvanceRef.current = null;
      generateNextPhrase(state);
    };
    const attempts = phraseAttemptHistoryRef.current;
    const successes = attempts.filter((attempt) => attempt.success).length;
    const accuracy = attempts.length > 0 ? successes / attempts.length : 0;
    const medianTransitionLatencyMs = median(attempts.map((attempt) => attempt.latencyMs));

    if (progressRef.current.settings.practiceTrackingMode !== 'test') {
      resume(workingProgress);
      return;
    }

    let next = pushSession(workingProgress, {
      id: makeSessionId(),
      mode: workingProgress.exerciseConfig.mode,
      curriculumPresetId: workingProgress.exerciseConfig.curriculumPresetId,
      lane: targetPhrase.lane,
      startedAt: phraseStartedAtIsoRef.current ?? nowIso(),
      endedAt: nowIso(),
      phraseIds: [targetPhrase.id],
      accuracy,
      medianTransitionLatencyMs,
    });

    const unlockResult = applyUnlockDecision(next, targetPhrase.lane);
    next = unlockResult.progress;

    commitProgress(next);
    resume(next);
  }, [commitProgress, generateNextPhrase]);

  const commitPendingAdvanceIfReady = useCallback((nowMs: number, triggerMessage?: ParsedMidiMessage): boolean => {
    const pending = pendingAdvanceRef.current;
    if (!pending) {
      return false;
    }

    if (pending.requiresSustainRelease) {
      const startedNewAttack = triggerMessage?.type === 'note_on'
        && !pending.acceptedNotes.includes(triggerMessage.noteNumber);
      const timeoutElapsed = (nowMs - pending.submittedAtMs) >= FOOTPEDAL_RELEASE_WINDOW_MS;
      const isSustainRelease = triggerMessage?.type === 'sustain' && !triggerMessage.isDown;

      if (startedNewAttack || timeoutElapsed) {
        pendingAdvanceRef.current = null;
        return false;
      }

      if (!isSustainRelease) {
        return false;
      }

      const heldNotes = Array.from(captureRef.current.heldNoteNumbers);
      pendingAdvanceRef.current = null;
      previousEventEndNotesRef.current = carryoverNotesAfterAdvance(heldNotes, pending.acceptedNotes);

      let nextProgress = progressRef.current;
      if (pending.pendingResult) {
        setLatestEvaluation(pending.pendingResult);
        if (pending.pendingResult.success) {
          setStreak((value) => value + 1);
        } else {
          setStreak(0);
        }
      }
      if (pending.eventId) {
        const eventId = pending.eventId;
        setCompletedEventIds((previous) => {
          const next = new Set(previous);
          next.add(eventId);
          return next;
        });
      }
      if (pending.tokenId) {
        previousTokenIdRef.current = pending.tokenId;
      }
      if (pending.pendingAttemptRecord) {
        phraseAttemptHistoryRef.current = [...phraseAttemptHistoryRef.current, pending.pendingAttemptRecord];
      }
      if (
        progressRef.current.settings.practiceTrackingMode === 'test'
        && pending.tokenId
        && pending.pendingResult
        && pending.pendingAttemptRecord
      ) {
        nextProgress = applyMasteryUpdate(
          progressRef.current,
          pending.tokenId,
          pending.pendingResult,
          pending.pendingAttemptRecord.at,
          pending.transitionFromTokenId ?? null,
        );
        nextProgress = pushAttempt(nextProgress, pending.pendingAttemptRecord);
        commitProgress(nextProgress);
      }

      if (pending.completedPhrase) {
        finishPhrase(nextProgress, pending.completedPhrase);
        return true;
      }
      if (pending.nextIndex !== null) {
        updateCurrentEventIndex(pending.nextIndex);
      }
      return true;
    }

    const heldNotes = Array.from(captureRef.current.heldNoteNumbers);
    if (hasAcceptedNotesStillHeld(heldNotes, pending.acceptedNotes)) {
      return false;
    }

    pendingAdvanceRef.current = null;
    previousEventEndNotesRef.current = carryoverNotesAfterAdvance(heldNotes, pending.acceptedNotes);

    let nextProgress = progressRef.current;
    if (pending.pendingResult) {
      setLatestEvaluation(pending.pendingResult);
      if (pending.pendingResult.success) {
        setStreak((value) => value + 1);
      } else {
        setStreak(0);
      }
    }
    if (pending.eventId) {
      const eventId = pending.eventId;
      setCompletedEventIds((previous) => {
        const next = new Set(previous);
        next.add(eventId);
        return next;
      });
    }
    if (pending.tokenId) {
      previousTokenIdRef.current = pending.tokenId;
    }
    if (pending.pendingAttemptRecord) {
      phraseAttemptHistoryRef.current = [...phraseAttemptHistoryRef.current, pending.pendingAttemptRecord];
    }
    if (
      progressRef.current.settings.practiceTrackingMode === 'test'
      && pending.tokenId
      && pending.pendingResult
      && pending.pendingAttemptRecord
    ) {
      nextProgress = applyMasteryUpdate(
        progressRef.current,
        pending.tokenId,
        pending.pendingResult,
        pending.pendingAttemptRecord.at,
        pending.transitionFromTokenId ?? null,
      );
      nextProgress = pushAttempt(nextProgress, pending.pendingAttemptRecord);
      commitProgress(nextProgress);
    }

    if (pending.completedPhrase) {
      finishPhrase(nextProgress, pending.completedPhrase);
      return true;
    }
    if (pending.nextIndex !== null) {
      updateCurrentEventIndex(pending.nextIndex);
    }
    return true;
  }, [commitProgress, finishPhrase, updateCurrentEventIndex]);

  const submitAttempt = useCallback((
    playedNotes: number[],
    submittedAtMs: number,
    submissionReason: 'required_detected' | 'burst_closed',
    options: AttemptSubmissionOptions = {},
  ) => {
    const workingPhrase = phraseRef.current;
    if (!workingPhrase) {
      return;
    }

    const eventIndex = currentEventIndexRef.current;
    const event = workingPhrase.events[eventIndex];
    if (!event) {
      return;
    }

    const token = workingPhrase.tokensById[event.chordTokenId];
    if (!token) {
      return;
    }

    const isImprovisationMode = progressRef.current.exerciseConfig.mode === 'improvisation';
    const isFlashcardMode = progressRef.current.exerciseConfig.mode === 'chord_flashcards';
    const inputSource = options.inputSource ?? inputMode;
    const isMicInput = inputSource === 'mic';
    const rawDetectedPitchClasses = options.detectedPitchClasses
      ?? unique(playedNotes.map((note) => midiToPitchClass(note)));
    if (isImprovisationMode && submissionReason !== 'required_detected') {
      return;
    }

    const msPerBeat = 60000 / workingPhrase.tempo;
    const eventBeatOffset = beatOffsetForEvent(event);
    if (!isRunningRef.current) {
      phraseStartAtMsRef.current = submittedAtMs - (eventBeatOffset * msPerBeat);
      phraseStartedAtIsoRef.current = nowIso();
      setIsRunning(true);
      isRunningRef.current = true;
      if (!isFlashcardMode && progressRef.current.settings.metronomeEnabled) {
        void metronomeRef.current.start(workingPhrase.tempo, { beatOffsetBeats: eventBeatOffset });
      }
    }

    const expectedTimeMs = isFlashcardMode
      ? submittedAtMs
      : phraseStartAtMsRef.current + (eventBeatOffset * msPerBeat);

    const acceptableFlashcardTokens = isFlashcardMode
      ? acceptedFlashcardTokensForEvent(
        workingPhrase,
        eventIndex,
        progressRef.current.exerciseConfig,
        progressRef.current.settings,
      )
      : [];
    const allowedMicPitchClasses = isImprovisationMode
      ? improvisationOverlayForEvent(workingPhrase, eventIndex).allowedPitchClasses
      : isFlashcardMode
        ? unique(acceptableFlashcardTokens.flatMap((candidate) => [
          ...candidate.requiredPitchClasses,
          ...candidate.optionalPitchClasses,
        ]))
        : unique([
          ...token.requiredPitchClasses,
          ...token.optionalPitchClasses,
        ]);
    const preserveAllowedMicOverlap = isImprovisationMode || previousTokenIdRef.current === token.id;
    const detectedPitchClasses = isMicInput
      ? filterMicOverlapPitchClasses(
        rawDetectedPitchClasses,
        allowedMicPitchClasses,
        activeMicOverlapPitchClasses(micOverlapRef.current, submittedAtMs),
        { preserveAllowedOverlap: preserveAllowedMicOverlap },
      )
      : rawDetectedPitchClasses;

    if (isMicInput && detectedPitchClasses.length === 0) {
      return;
    }

    const result = isImprovisationMode
      ? (isMicInput
        ? evaluateMicImprovisationAttempt({
          targetToken: token,
          detectedPitchClasses,
          allowedPitchClasses: allowedMicPitchClasses,
          expectedTimeMs,
          submittedAtMs,
        })
        : evaluateImprovisationAttempt({
          targetToken: token,
          playedNotes,
          allowedPitchClasses: improvisationOverlayForEvent(workingPhrase, eventIndex).allowedPitchClasses,
          expectedTimeMs,
          submittedAtMs,
          scoringMode: progressRef.current.settings.scoringMode,
        }))
      : isFlashcardMode
        ? (isMicInput
          ? evaluateMicFlashcardAttempt({
            acceptableTokens: acceptableFlashcardTokens,
            detectedPitchClasses,
            expectedTimeMs,
            submittedAtMs,
          })
          : evaluateFlashcardAttempt({
            acceptableTokens: acceptableFlashcardTokens,
            playedNotes,
            expectedTimeMs,
            submittedAtMs,
            scoringMode: progressRef.current.settings.scoringMode,
            previousEventEndNotes: previousEventEndNotesRef.current,
          }))
      : (isMicInput
        ? evaluateMicAttempt({
          targetToken: token,
          detectedPitchClasses,
          expectedTimeMs,
          submittedAtMs,
        })
        : evaluateAttempt({
          targetToken: token,
          playedNotes,
          expectedTimeMs,
          submittedAtMs,
          scoringMode: progressRef.current.settings.scoringMode,
          previousEventEndNotes: previousEventEndNotesRef.current,
        }));

    const deferFlashcardMiss = isFlashcardMode
      && !isMicInput
      && submissionReason === 'burst_closed'
      && !result.success
      && flashcardAttemptStillPossible(playedNotes, acceptableFlashcardTokens);

    if (deferFlashcardMiss) {
      pendingAdvanceRef.current = null;
      return;
    }

    setLatestEvaluation(result);
    if (!result.success && isFlashcardMode) {
      setFlashcardScaffoldingVisible(true);
    }

    let nextProgress = progressRef.current;

    const attemptRecord: AttemptRecord = {
      id: makeAttemptId(),
      at: nowIso(),
      lane: workingPhrase.lane,
      tokenId: token.id,
      transitionFromTokenId: previousTokenIdRef.current,
      success: result.success,
      accuracy: result.accuracy,
      latencyMs: result.latencyMs,
      focusType: workingPhrase.focusType,
    };

    if (!isImprovisationMode && practiceCountsTowardProgress) {
      nextProgress = applyMasteryUpdate(
        progressRef.current,
        token.id,
        result,
        nowIso(),
        previousTokenIdRef.current,
      );
      nextProgress = pushAttempt(nextProgress, attemptRecord);
      commitProgress(nextProgress);
    }

    if (!isImprovisationMode) {
      phraseAttemptHistoryRef.current = [...phraseAttemptHistoryRef.current, attemptRecord];
    }

    const hasBlockingPitchError = isFlashcardMode
      ? !result.success
      : result.errors.some((error) =>
        ['missing_required_tone', 'outside_allowed_scale', 'wrong_target_notes'].includes(error.code),
      );

    if (hasBlockingPitchError) {
      setStreak(0);
      pendingAdvanceRef.current = null;
      return;
    }

    if (isImprovisationMode) {
      const isLastEvent = eventIndex >= workingPhrase.events.length - 1;
      if (
        progressRef.current.exerciseConfig.improvisationAdvanceMode === 'footpedal_release'
        && inputMode === 'midi'
      ) {
        pendingAdvanceRef.current = {
          nextIndex: isLastEvent ? null : eventIndex + 1,
          acceptedNotes: [...playedNotes],
          submittedAtMs,
          requiresSustainRelease: true,
          eventId: event.id,
          tokenId: token.id,
          transitionFromTokenId: previousTokenIdRef.current,
          pendingResult: result,
          pendingAttemptRecord: attemptRecord,
          completedPhrase: isLastEvent ? workingPhrase : undefined,
        };
        captureRef.current.clearRecent();
        return;
      }

      if (practiceCountsTowardProgress) {
        nextProgress = applyMasteryUpdate(
          progressRef.current,
          token.id,
          result,
          attemptRecord.at,
          previousTokenIdRef.current,
        );
        nextProgress = pushAttempt(nextProgress, attemptRecord);
        commitProgress(nextProgress);
      }

      phraseAttemptHistoryRef.current = [...phraseAttemptHistoryRef.current, attemptRecord];
      setCompletedEventIds((previous) => {
        const next = new Set(previous);
        next.add(event.id);
        return next;
      });
      previousTokenIdRef.current = token.id;
      if (result.success) {
        setStreak((value) => value + 1);
      } else {
        setStreak(0);
      }

      if (isMicInput) {
        micOverlapRef.current = nextMicOverlapState(detectedPitchClasses, submittedAtMs);
        micCaptureRef.current.clearRecent();
        if (isLastEvent) {
          finishPhrase(nextProgress, workingPhrase);
          return;
        }

        updateCurrentEventIndex(eventIndex + 1);
        return;
      }

      if (isLastEvent) {
        pendingAdvanceRef.current = {
          nextIndex: null,
          acceptedNotes: [...playedNotes],
          submittedAtMs,
          completedPhrase: workingPhrase,
        };
        return;
      }

      pendingAdvanceRef.current = {
        nextIndex: eventIndex + 1,
        acceptedNotes: [...playedNotes],
        submittedAtMs,
      };
      return;
    }

    if (result.success) {
      setStreak((value) => value + 1);
    } else {
      setStreak(0);
    }
    setCompletedEventIds((previous) => {
      const next = new Set(previous);
      next.add(event.id);
      return next;
    });

    previousTokenIdRef.current = token.id;
    previousEventEndNotesRef.current = isMicInput ? [] : playedNotes;

    const isLastEvent = eventIndex >= workingPhrase.events.length - 1;
    if (isMicInput) {
      micOverlapRef.current = nextMicOverlapState(detectedPitchClasses, submittedAtMs);
      micCaptureRef.current.clearRecent();
      if (isLastEvent) {
        finishPhrase(nextProgress, workingPhrase);
        return;
      }

      updateCurrentEventIndex(eventIndex + 1);
      return;
    }

    if (isLastEvent) {
      pendingAdvanceRef.current = {
        nextIndex: null,
        acceptedNotes: [...playedNotes],
        submittedAtMs,
        completedPhrase: workingPhrase,
      };
      return;
    }

    pendingAdvanceRef.current = {
      nextIndex: eventIndex + 1,
      acceptedNotes: [...playedNotes],
      submittedAtMs,
    };
  }, [beatOffsetForEvent, commitProgress, finishPhrase, inputMode, practiceCountsTowardProgress, updateCurrentEventIndex]);

  const handleNoteMessage = useCallback((message: ParsedMidiMessage, touch = false) => {
    if (message.type==='note_on'||message.type==='note_off') {
      const id = message.channel*128+message.noteNumber;
      if(message.type==='note_on') heldSince.current.set(id,performance.now());
      else heldSince.current.delete(id);
      if(screen!=='progress')creditPlay();
    }
    const settings = progressRef.current.settings;
    if (settings.inputMode === 'midi' && !touch ? midiPlaybackRef.current : settings.playInputNotes) {
      if (message.type === 'note_on') {
        ensureInstrumentPlayer();
        previewRef.current.playInputNote(message.noteNumber);
      } else if (message.type === 'note_off') {
        previewRef.current.releaseInputNote(message.noteNumber);
      } else if (message.type === 'sustain') {
        ensureInstrumentPlayer();
        previewRef.current.setSustain(message.isDown);
      }
    }

    if(screen!=='practice'){
      livePort.current?.receive(message);
      return;
    }
    const isScaleMode = progressRef.current.exerciseConfig.mode === 'scale';
    if (isScaleMode) {
      scaleCaptureRef.current.ingest(message);
    }
    const submission = isScaleMode
      ? null
      : captureRef.current.ingest(
        message,
        pendingAdvanceRef.current ? [] : currentRequiredPitchClasses(),
      );
    if (!isScaleMode) {
      reconcileCarryoverDisplay();
    }
    syncVisibleMidiNotes();

    if (isScaleMode) {
      if (!scalePrompt || message.type !== 'note_on') {
        return;
      }

      const expectedIndex = currentScaleNoteIndexRef.current;
      const expectedNote = scalePrompt.noteSequence[expectedIndex];
      if (!expectedNote) {
        return;
      }

      if (message.pitchClass !== midiToPitchClass(expectedNote.midi)) {
        setStreak(0);
        return;
      }

      const nextIndex = expectedIndex + 1;
      currentScaleNoteIndexRef.current = nextIndex;
      setCompletedScaleNoteIndices((current) => {
        const next = new Set(current);
        next.add(expectedIndex);
        return next;
      });
      setCurrentScaleNoteIndex(nextIndex);
      setStreak((value) => value + 1);

      if (nextIndex >= scalePrompt.noteSequence.length) {
        if (scaleAdvanceTimerRef.current !== null) {
          window.clearTimeout(scaleAdvanceTimerRef.current);
        }
        scaleAdvanceTimerRef.current = window.setTimeout(() => {
          generateNextPhrase(progressRef.current);
        }, 260);
      }
      return;
    }

    if (suppressCarryoverDisplayRef.current) {
      return;
    }

    const nowMs = performance.now();
    const didAdvance = commitPendingAdvanceIfReady(nowMs, message);
    if (pendingAdvanceRef.current) {
      return;
    }

    const readySubmission = didAdvance
      ? captureRef.current.flush(nowMs, currentRequiredPitchClasses())
      : submission;

    if (readySubmission) {
      submitAttempt(readySubmission.notes, readySubmission.timestamp, readySubmission.reason);
    }
  }, [
    ensureInstrumentPlayer,
    generateNextPhrase,
    screen,
    creditPlay,
    commitPendingAdvanceIfReady,
    currentRequiredPitchClasses,
    reconcileCarryoverDisplay,
    scalePrompt,
    submitAttempt,
    syncVisibleMidiNotes,
  ]);

  const noteMessageRef = useRef(handleNoteMessage);
  useEffect(() => {
    noteMessageRef.current = handleNoteMessage;
  }, [handleNoteMessage]);

  const handleMicObservation = useCallback((observation: PitchObservation) => {
    if (inputMode !== 'mic' || screen!=='practice') {
      return;
    }

    const isScaleMode = progressRef.current.exerciseConfig.mode === 'scale';
    const { stableEvent, activeChanged, submission } = isScaleMode
      ? micCaptureRef.current.ingestScale(observation)
      : micCaptureRef.current.ingestChord(
        observation,
        pendingAdvanceRef.current ? [] : currentRequiredPitchClasses(),
      );
    if (activeChanged) {
      syncVisibleMidiNotes();
    }

    if (stableEvent) {
      creditPlay();
      syncVisibleMidiNotes();
    }

    if (isScaleMode) {
      if (!stableEvent) {
        return;
      }

      if (!scalePrompt) {
        return;
      }

      const expectedIndex = currentScaleNoteIndexRef.current;
      const expectedNote = scalePrompt.noteSequence[expectedIndex];
      if (!expectedNote) {
        return;
      }

      if (stableEvent.pitchClass !== midiToPitchClass(expectedNote.midi)) {
        return;
      }

      const nextIndex = expectedIndex + 1;
      currentScaleNoteIndexRef.current = nextIndex;
      setCompletedScaleNoteIndices((current) => {
        const next = new Set(current);
        next.add(expectedIndex);
        return next;
      });
      setCurrentScaleNoteIndex(nextIndex);
      setStreak((value) => value + 1);

      if (nextIndex >= scalePrompt.noteSequence.length) {
        if (scaleAdvanceTimerRef.current !== null) {
          window.clearTimeout(scaleAdvanceTimerRef.current);
        }
        scaleAdvanceTimerRef.current = window.setTimeout(() => {
          generateNextPhrase(progressRef.current);
        }, 260);
      }
      return;
    }

    if (submission) {
      if (micDebugTraceEnabled) {
        const workingPhrase = phraseRef.current;
        const eventIndex = currentEventIndexRef.current;
        const event = workingPhrase?.events[eventIndex] ?? null;
        const token = event ? workingPhrase?.tokensById[event.chordTokenId] ?? null : null;
        console.debug('[mic-chord-debug] app_submission', {
          t: Math.round(submission.timestamp),
          eventIndex,
          tokenId: token?.id ?? null,
          requiredPitchClasses: token?.requiredPitchClasses ?? [],
          optionalPitchClasses: token?.optionalPitchClasses ?? [],
          detectedPitchClasses: submission.pitchClasses,
          reason: submission.reason,
          pendingAdvanceBlocked: Boolean(pendingAdvanceRef.current),
        });
      }
      submitAttempt(submission.notes, submission.timestamp, submission.reason, {
        inputSource: 'mic',
        detectedPitchClasses: submission.pitchClasses,
      });
    }
  }, [creditPlay, screen, currentRequiredPitchClasses, generateNextPhrase, inputMode, micDebugTraceEnabled, scalePrompt, submitAttempt, syncVisibleMidiNotes]);

  const micObservationRef = useRef(handleMicObservation);
  useEffect(() => {
    micObservationRef.current = handleMicObservation;
  }, [handleMicObservation]);

  const releaseAllQwertyNotes = useCallback(() => {
    if (qwertyPressedNotesRef.current.size === 0) {
      return;
    }

    const now = performance.now();
    const activeNotes = [...qwertyPressedNotesRef.current.values()];
    qwertyPressedNotesRef.current.clear();
    activeNotes.forEach((noteNumber) => {
      noteMessageRef.current(createSyntheticNoteMessage('note_off', noteNumber, now));
    });
  }, []);

  const listenForMidi = !!window.mmmMidi || inputMode === 'midi';
  const connectedKeyboard = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!listenForMidi) {
      midiControllerRef.current?.disconnect();
      midiControllerRef.current = null;
      return;
    }

    const midiController = new MidiAccessController({
      onPanic: () => {
        if (progressRef.current.settings.inputMode !== 'midi') return;
        heldSince.current.clear()
        livePort.current?.panic()
        pendingAdvanceRef.current = null;
        captureRef.current.clear();
        scaleCaptureRef.current.clear();
        previewRef.current.stopInputNotes();
        previewRef.current.setSustain(false);
        reconcileCarryoverDisplay();
        setMidiNotes(new Set());
      },
      onMessage: (message) => {
        if (progressRef.current.settings.inputMode === 'midi') {
          noteMessageRef.current(message);
        }
      },
      onStateChange: state => {
        setMidiState(state);
        const previous = connectedKeyboard.current;
        connectedKeyboard.current = state.activeInputId;
        if (previous !== state.activeInputId) setPlayMidiNotes(false);
        if (!window.mmmMidi) return;
        const keyboard = state.inputs.find(item => item.id === state.activeInputId && item.transport === 'local');
        const current = progressRef.current;
        const mode = current.settings.inputMode;
        // Only change modes on an attachment edge, so manual Touch stays selected.
        if ((mode === 'touch' || mode === 'midi') && keyboard && previous !== keyboard.id) {
          previewRequestIdRef.current++;
          if (instrumentPreviewTimeoutRef.current !== null) {
            window.clearTimeout(instrumentPreviewTimeoutRef.current);
            instrumentPreviewTimeoutRef.current = null;
          }
          previewRef.current.stopInputNotes();
          previewRef.current.setSustain(false);
          previewRef.current.stop();
          metronomeRef.current.stop();
          commitProgress({ ...current, settings: { ...current.settings, inputMode: 'midi', metronomeEnabled: false } });
        } else if (mode === 'midi' && previous !== null && !state.ready) {
          commitProgress({ ...current, settings: { ...current.settings, inputMode: 'touch', showKeyboardPanel: true } });
        }
      },
    });
    midiControllerRef.current = midiController;
    void midiController.initialize(midiInputId);

    return () => {
      midiController.disconnect();
      midiControllerRef.current = null;
    };
  }, [listenForMidi, midiInputId, reconcileCarryoverDisplay, commitProgress, setPlayMidiNotes]);

  useEffect(() => {
    if (inputMode !== 'mic' || screen!=='practice') {
      micControllerRef.current?.stop();
      micControllerRef.current = null;
      return;
    }

    const micController = new MicAccessController({
      onObservation: (observation) => micObservationRef.current(observation),
      onStateChange: setMicState,
    });
    micControllerRef.current = micController;

    void (async () => {
      const granted = micEnabledRef.current || await microphonePermissionGranted();
      if (granted && micControllerRef.current === micController) {
        void micController.start();
      }
    })();

    return () => {
      micController.stop();
      micControllerRef.current = null;
    };
  }, [inputMode, screen]);

  useEffect(() => {
    if (inputMode === 'mic') {
      return;
    }

    micCaptureRef.current.clear();
    micOverlapRef.current = { pitchClasses: [], expiresAt: 0 };
    syncVisibleMidiNotes();
  }, [inputMode, syncVisibleMidiNotes]);

  useEffect(() => {
    if (inputMode !== 'qwerty') {
      releaseAllQwertyNotes();
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTextInputTarget(event.target) || document.querySelector('[aria-modal="true"],dialog[open]')) {
        return;
      }

      unlockAudio();

      const controlAction = qwertyControlActionForKey(event.key);
      if (controlAction) {
        event.preventDefault();
        if (qwertyPressedNotesRef.current.size === 0) {
          setQwertyOctaveShift((current) => octaveShiftForAction(current, controlAction));
        }
        return;
      }

      const binding = qwertyBindingForKey(event.key);
      if (!binding) {
        return;
      }

      event.preventDefault();
      if (event.repeat || qwertyPressedNotesRef.current.has(binding.key)) {
        return;
      }

      const noteNumber = noteNumberForBinding(binding, qwertyOctaveShiftRef.current);
      qwertyPressedNotesRef.current.set(binding.key, noteNumber);
      noteMessageRef.current(createSyntheticNoteMessage('note_on', noteNumber, performance.now()));
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const binding = qwertyBindingForKey(event.key);
      if (!binding) {
        return;
      }

      const noteNumber = qwertyPressedNotesRef.current.get(binding.key);
      if (typeof noteNumber !== 'number') {
        return;
      }

      event.preventDefault();
      qwertyPressedNotesRef.current.delete(binding.key);
      noteMessageRef.current(createSyntheticNoteMessage('note_off', noteNumber, performance.now()));
    };

    const handleBlur = () => {
      releaseAllQwertyNotes();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        releaseAllQwertyNotes();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseAllQwertyNotes();
    };
  }, [inputMode, releaseAllQwertyNotes]);

  const handleTouchNoteOn = useCallback((midi: number, velocity: number) => {
    noteMessageRef.current(createSyntheticNoteMessage('note_on', midi, performance.now(), velocity), true);
  }, []);

  const handleTouchNoteOff = useCallback((midi: number) => {
    noteMessageRef.current(createSyntheticNoteMessage('note_off', midi, performance.now()), true);
  }, []);

  useEffect(() => {
    if (screen !== 'practice' || !phrase) {
      return;
    }

    const timer = window.setInterval(() => {
      const nowMs = performance.now();
      const submission = pendingAdvanceRef.current
        ? null
        : captureRef.current.flush(nowMs, currentRequiredPitchClasses());
      reconcileCarryoverDisplay();
      syncVisibleMidiNotes();

      if (suppressCarryoverDisplayRef.current) {
        return;
      }

      const didAdvance = commitPendingAdvanceIfReady(nowMs);
      if (pendingAdvanceRef.current) {
        return;
      }

      const readySubmission = didAdvance
        ? captureRef.current.flush(nowMs, currentRequiredPitchClasses())
        : submission;

      if (readySubmission) {
        submitAttempt(readySubmission.notes, readySubmission.timestamp, readySubmission.reason);
      }
    }, 40);

    return () => {
      window.clearInterval(timer);
    };
  }, [phrase, screen, commitPendingAdvanceIfReady, currentRequiredPitchClasses, reconcileCarryoverDisplay, submitAttempt, syncVisibleMidiNotes]);

  useEffect(() => {
    if (!playInputNotes) {
      previewRef.current.stopInputNotes();
      previewRef.current.setSustain(false);
    }
  }, [playInputNotes]);

  // Begin decoding before a gesture. The audio unlock still runs inside the gesture.
  useEffect(() => {
    const current = instrumentPlayerRef.current;
    if (!current) {
      ensureInstrumentPlayer();
      return;
    }
    if (current.id === progress.settings.instrument) return;

    previewRef.current.stop();
    previewRef.current.stopInputNotes();
    const settings = progressRef.current.settings;
    const next = createInstrument(settings.instrument, { baseUrl: import.meta.env.BASE_URL });
    next.setVolume(volumeToDb(settings.volume));
    instrumentPlayerRef.current = next;
    previewRef.current.setInstrumentPlayer(next);
    current.dispose();
  }, [ensureInstrumentPlayer, progress.settings.instrument]);

  useEffect(() => {
    instrumentPlayerRef.current?.setVolume(volumeToDb(progress.settings.volume));
  }, [progress.settings.volume]);

  useEffect(() => {
    const db = volumeToDb(progress.settings.metronomeVolume);
    metronomeRef.current.setVolume(db);
    previewRef.current.setClickVolume(db);
  }, [progress.settings.metronomeVolume]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenEnabled) {
        return;
      }

      if (!document.fullscreenElement && progressRef.current.settings.immersiveMode) {
        const next: ProgressState = {
          ...progressRef.current,
          settings: {
            ...progressRef.current.settings,
            immersiveMode: false,
          },
        };
        commitProgress(next);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [commitProgress]);

  const playReference = useCallback(async () => {
    if (!phrase && !scalePrompt) {
      return;
    }

    unlockAudio();

    const requestId = ++previewRequestIdRef.current;
    const shouldResumeMetronome = isRunningRef.current && progressRef.current.settings.metronomeEnabled;
    metronomeRef.current.stop();
    ensureInstrumentPlayer();
    if (scalePrompt) {
      await previewRef.current.playScalePrompt(scalePrompt, {
        tempo: progressRef.current.settings.tempo,
      });
    } else if (phrase) {
      await previewRef.current.playPhrase(phrase, { withMetronome: progressRef.current.settings.metronomeEnabled });
    }

    if (previewRequestIdRef.current !== requestId) {
      return;
    }

    if (shouldResumeMetronome && isRunningRef.current && progressRef.current.settings.metronomeEnabled) {
      await metronomeRef.current.start(progressRef.current.settings.tempo, {
        beatOffsetBeats: currentMetronomeBeatOffset(),
      });
    }
  }, [currentMetronomeBeatOffset, ensureInstrumentPlayer, phrase, scalePrompt]);

  const toggleMetronome = useCallback(() => {
    unlockAudio();

    const enabled = !progressRef.current.settings.metronomeEnabled;

    const next = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        metronomeEnabled: enabled,
      },
    };

    commitProgress(next);

    if (!enabled) {
      previewRef.current.stop();
      metronomeRef.current.stop();
      return;
    }

    if (isRunningRef.current) {
      void metronomeRef.current.start(next.settings.tempo, {
        beatOffsetBeats: currentMetronomeBeatOffset(),
      });
    }
  }, [commitProgress, currentMetronomeBeatOffset]);

  const toggleKeyboardVisible = useCallback(() => {
    const next = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        showKeyboardPanel: !progressRef.current.settings.showKeyboardPanel,
      },
    };
    commitProgress(next);
  }, [commitProgress]);

  const togglePracticeTrackingMode = useCallback(() => {
    const nextPracticeTrackingMode = progressRef.current.settings.practiceTrackingMode === 'test' ? 'play' : 'test';
    const next: ProgressState = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        practiceTrackingMode: nextPracticeTrackingMode,
      },
    };

    commitProgress(next);
  }, [commitProgress]);

  const togglePlayInputNotes = useCallback((touchOnly = false) => {
    if (!touchOnly && progressRef.current.settings.inputMode === 'midi') {
      setPlayMidiNotes(!midiPlaybackRef.current);
      return;
    }
    const next = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        playInputNotes: !progressRef.current.settings.playInputNotes,
      },
    };

    commitProgress(next);

    if (!next.settings.playInputNotes) {
      previewRef.current.stopInputNotes();
    }
  }, [commitProgress, setPlayMidiNotes]);

  const selectInstrument = useCallback((instrument: InstrumentId) => {
    commitProgress({
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        instrument,
      },
    });
  }, [commitProgress]);

  const previewInstrument = useCallback(() => {
    unlockAudio();

    const player = ensureInstrumentPlayer();
    if (instrumentPreviewTimeoutRef.current !== null) {
      window.clearTimeout(instrumentPreviewTimeoutRef.current);
    }
    player.releaseAll();
    // Cmaj7 voicing: C4 E4 G4 B4.
    for (const midi of [60, 64, 67, 71]) {
      player.noteOn(midi, 0.6);
    }
    instrumentPreviewTimeoutRef.current = window.setTimeout(() => {
      instrumentPreviewTimeoutRef.current = null;
      player.releaseAll();
    }, 1500);
  }, [ensureInstrumentPlayer]);

  const hearInterval = (root: string) => {
    unlockAudio();
    const player = ensureInstrumentPlayer();
    const tonic = pitchClassToSemitone(currentTonic ?? 'C');
    const from = (tonic > 6 ? 48 : 60) + tonic;
    const to = from + (pitchClassToSemitone(root) - tonic + 12) % 12;
    if (instrumentPreviewTimeoutRef.current !== null) window.clearTimeout(instrumentPreviewTimeoutRef.current);
    player.releaseAll();
    player.noteOn(from, 0.34);
    instrumentPreviewTimeoutRef.current = window.setTimeout(() => {
      player.noteOff(from);
      player.noteOn(to, 0.34);
      instrumentPreviewTimeoutRef.current = window.setTimeout(() => {
        player.noteOff(to);
        instrumentPreviewTimeoutRef.current = null;
      }, 680);
    }, 330);
  };

  const changeVolume = useCallback((volume: number) => {
    commitProgress({
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        volume,
      },
    });
  }, [commitProgress]);

  const changeMetronomeVolume = useCallback((metronomeVolume: number) => {
    commitProgress({
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        metronomeVolume,
      },
    });
  }, [commitProgress]);

  const selectInputMode = useCallback((mode: InputMode) => {
    if (progressRef.current.settings.inputMode === mode) {
      return;
    }

    heldSince.current.clear();
    livePort.current?.panic();
    setPlayMidiNotes(false);
    previewRef.current.stopInputNotes();
    previewRef.current.setSustain(false);
    commitProgress({
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        inputMode: mode,
        showKeyboardPanel: mode === 'touch' || progressRef.current.settings.showKeyboardPanel,
      },
    });
  }, [commitProgress, setPlayMidiNotes]);

  const enableMicrophone = useCallback(() => {
    micEnabledRef.current = true;
    // Every tap retries, including after a denial or a change in iOS Settings.
    void micControllerRef.current?.start();
  }, []);

  const selectMidiInput = useCallback((inputId: string | null) => {
    commitProgress({
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        midiInputId: inputId,
      },
    });
  }, [commitProgress]);

  const toggleScaleGuideLabelMode = useCallback(() => {
    const nextScaleGuideLabelMode = progressRef.current.settings.scaleGuideLabelMode === 'degrees'
      ? 'note_names'
      : (progressRef.current.settings.scaleGuideLabelMode === 'note_names' ? 'hidden' : 'degrees');
    const next: ProgressState = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        scaleGuideLabelMode: nextScaleGuideLabelMode,
      },
    };

    commitProgress(next);
  }, [commitProgress]);

  const toggleCircleVisualizationMode = useCallback(() => {
    const nextCircleVisualizationMode = progressRef.current.settings.circleVisualizationMode === 'intervals'
      ? 'chord_arrows'
      : (progressRef.current.settings.circleVisualizationMode === 'chord_arrows' ? 'hidden' : 'intervals');
    const next: ProgressState = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        circleVisualizationMode: nextCircleVisualizationMode,
      },
    };

    commitProgress(next);
  }, [commitProgress]);

  const toggleImmersiveMode = useCallback(async () => {
    const nextImmersiveMode = !progressRef.current.settings.immersiveMode;
    const next: ProgressState = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        immersiveMode: nextImmersiveMode,
      },
    };

    commitProgress(next);

    if (nextImmersiveMode) {
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        try {
          await document.documentElement.requestFullscreen();
        } catch {
          // Keep immersive layout active even if fullscreen is unavailable or blocked.
        }
      }
      return;
    }

    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Layout mode is already turned off above.
      }
    }
  }, [commitProgress]);

  const setTempo = useCallback((inputTempo: number) => {
    const tempo = normalizeTempo(inputTempo);

    const next = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        tempo,
      },
    };

    commitProgress(next);
  }, [commitProgress]);

  const commitExerciseConfig = useCallback((
    exerciseConfig: ProgressState['exerciseConfig'],
    options?: { resetVoicingSelection?: boolean; resetLocks?: boolean },
  ) => {
    const next = {
      ...progressRef.current,
      exerciseConfig: normalizeVoicingSelection(
        exerciseConfig,
        options?.resetVoicingSelection ?? false,
      ),
    };

    if (options?.resetLocks) {
      unlockSelectionLocks();
    }

    commitProgress(next);
    setStreak(0);
    generateNextPhrase(next);
  }, [commitProgress, generateNextPhrase, unlockSelectionLocks]);

  const toggleClef = useCallback(() => {
    const nextClef: 'treble' | 'bass' = progressRef.current.settings.staffClef === 'bass' ? 'treble' : 'bass';
    const register = registerForClef(nextClef);
    const nextQwertyOctaveShift = defaultQwertyOctaveShiftForClef(nextClef);

    const next = {
      ...progressRef.current,
      settings: {
        ...progressRef.current.settings,
        staffClef: nextClef,
        registerMin: register.min,
        registerMax: register.max,
      },
    };

    if (progressRef.current.settings.inputMode === 'qwerty') {
      qwertyOctaveShiftRef.current = nextQwertyOctaveShift;
      setQwertyOctaveShift(nextQwertyOctaveShift);
    }

    commitProgress(next);
    metronomeRef.current.stop();
    setIsRunning(false);
    isRunningRef.current = false;
    setStreak(0);
    generateNextPhrase(next);
  }, [commitProgress, generateNextPhrase]);

  const stepExerciseMode = useCallback((direction: 'forward' | 'backward') => {
    const modes: ProgressState['exerciseConfig']['mode'][] = ['guided', 'improvisation', 'chord_flashcards', 'scale'];
    const currentIndex = modes.indexOf(progressRef.current.exerciseConfig.mode);
    const nextMode = modes[cycleIndex(modes.length, currentIndex, direction)];
    if (!nextMode) {
      return;
    }

    const config = progressRef.current.exerciseConfig;
    navigatePractice('blocks', undefined, {
      order: config.enabledContentBlockIds,
      reordered: false,
      selected: config.enabledContentBlockIds,
      options: { mode: nextMode },
    });
  }, [navigatePractice]);

  useEffect(() => {
    const handleNavigationKeyStep = (event: KeyboardEvent) => {
      if (screen !== 'practice' || event.metaKey || event.ctrlKey || event.altKey || isTextInputTarget(event.target)
        || document.querySelector('[aria-modal="true"],dialog[open]')) {
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (!event.repeat) {
          stepPractice('keys', 'backward');
        }
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (!event.repeat) {
          stepPractice('keys', 'forward');
        }
        return;
      }

      if (event.key === ',') {
        event.preventDefault();
        if (!event.repeat) {
          stepPractice(exerciseList, 'backward');
        }
        return;
      }

      if (event.key === '.') {
        event.preventDefault();
        if (!event.repeat) {
          stepPractice(exerciseList, 'forward');
        }
        return;
      }

      if (event.key === '_') {
        event.preventDefault();
        if (!event.repeat) {
          stepPractice('blocks', 'backward');
        }
        return;
      }

      if (event.key === '+') {
        event.preventDefault();
        if (!event.repeat) {
          stepPractice('blocks', 'forward');
        }
        return;
      }

      if (event.key === '-') {
        event.preventDefault();
        if (!event.repeat) {
          stepExerciseMode('backward');
        }
        return;
      }

      if (event.key === '=') {
        event.preventDefault();
        if (!event.repeat) {
          stepExerciseMode('forward');
        }
      }
    };

    window.addEventListener('keydown', handleNavigationKeyStep);
    return () => {
      window.removeEventListener('keydown', handleNavigationKeyStep);
    };
  }, [screen, stepPractice, exerciseList, stepExerciseMode]);

  const selectRhythm = useCallback((rhythm: 'all' | typeof SPECIFIC_RHYTHM_IDS[number]) => {
    const nextRhythm = toggleRhythmSelection(progressRef.current.exerciseConfig.rhythm, rhythm);
    commitExerciseConfig({
      ...progressRef.current.exerciseConfig,
      rhythm: nextRhythm,
    }, { resetLocks: true });
  }, [commitExerciseConfig]);

  const selectImprovisationAdvanceMode = useCallback((
    improvisationAdvanceMode: ProgressState['exerciseConfig']['improvisationAdvanceMode'],
  ) => {
    commitExerciseConfig({
      ...progressRef.current.exerciseConfig,
      improvisationAdvanceMode,
    });
  }, [commitExerciseConfig]);

  const toggleSelectedVoicing = useCallback((voicingFamily: VoicingFamily) => {
    const currentSelected = activeVoicingFamiliesForPractice(progressRef.current);
    const isSelected = currentSelected.includes(voicingFamily);
    const nextSelected = isSelected
      ? currentSelected.filter((voicing) => voicing !== voicingFamily)
      : orderedVoicingFamilies([...currentSelected, voicingFamily]);

    if (nextSelected.length === 0) {
      return;
    }

    commitExerciseConfig({
      ...progressRef.current.exerciseConfig,
      selectedVoicings: nextSelected,
    }, { resetLocks: true });
  }, [commitExerciseConfig]);

  const toggleScaleFamily = useCallback((scaleFamilyId: ProgressState['exerciseConfig']['enabledScaleFamilyIds'][number]) => {
    const current = progressRef.current.exerciseConfig.enabledScaleFamilyIds;
    const nextIds = current.includes(scaleFamilyId)
      ? current.filter((id) => id !== scaleFamilyId)
      : [...current, scaleFamilyId];

    commitExerciseConfig({
      ...progressRef.current.exerciseConfig,
      enabledScaleFamilyIds: nextIds,
    }, { resetVoicingSelection: true, resetLocks: true });
  }, [commitExerciseConfig]);

  const toggleProgressionFamily = useCallback((progressionFamilyTag: ProgressState['exerciseConfig']['enabledProgressionFamilyTags'][number]) => {
    const current = progressRef.current.exerciseConfig.enabledProgressionFamilyTags;
    const nextIds = current.includes(progressionFamilyTag)
      ? current.filter((id) => id !== progressionFamilyTag)
      : [...current, progressionFamilyTag];

    commitExerciseConfig({
      ...progressRef.current.exerciseConfig,
      enabledProgressionFamilyTags: nextIds,
    }, { resetVoicingSelection: true, resetLocks: true });
  }, [commitExerciseConfig]);

  const keyboardTargetNotes = useMemo(() => {
    if (progress.exerciseConfig.mode !== 'improvisation' && keyboardTargetOverrideNotes) {
      return keyboardTargetOverrideNotes;
    }
    const event = phrase?.events[currentEventIndex];
    if (!phrase || !event) {
      return [];
    }
    const targetNotes = phrase.tokensById[event.chordTokenId]?.midiVoicing ?? [];
    if (progress.exerciseConfig.mode !== 'improvisation') {
      return targetNotes;
    }

    return targetNotes;
  }, [
    keyboardTargetOverrideNotes,
    phrase,
    currentEventIndex,
    progress.exerciseConfig.mode,
  ]);

  const improvisationOverlay = useMemo(
    () => improvisationOverlayForEvent(phrase, currentEventIndex),
    [phrase, currentEventIndex],
  );
  const flashcardAcceptedPitchClasses = useMemo(() => {
    if (progress.exerciseConfig.mode !== 'chord_flashcards') {
      return [];
    }

    return unique(acceptedFlashcardTokensForEvent(
      phrase,
      currentEventIndex,
      progress.exerciseConfig,
      progress.settings,
    ).flatMap((token) => [...token.requiredPitchClasses, ...token.optionalPitchClasses]));
  }, [currentEventIndex, phrase, progress.exerciseConfig, progress.settings]);
  const isFlashcardMode = progress.exerciseConfig.mode === 'chord_flashcards';
  const showFlashcardScaffolding = !isFlashcardMode || flashcardScaffoldingVisible;
  const notationVisible = showFlashcardScaffolding || !phrase;
  const effectiveKeyboardVisible = isFlashcardMode
    ? inputMode === 'touch' || showFlashcardScaffolding
    : progress.settings.showKeyboardPanel;

  const keyboardRange = useMemo(() => {
    return {
      min: 21,
      max: 108,
    };
  }, []);

  const scaleExercisePickerItems = useMemo<ExercisePickerItem[]>(() => {
    const familyLabels = new Map(SCALE_FAMILY_OPTIONS.map(option => [option.id, option.label]));
    const targets = listPlayableScaleTargets({ ...progress.exerciseConfig, excludedScaleIds: [], skipped: undefined });
    return [...new Set(targets.map(target => target.scaleId))].map(scaleId => {
      const option = getScaleOption(scaleId);
      return {
        id: scaleId,
        label: option.label,
        subtitle: familyLabels.get(option.familyId) ?? option.familyId,
        masteryLabel: progress.settings.staffClef === 'bass' ? 'LH' : 'RH',
        detailLabel: `${progress.exerciseConfig.scaleOctaveSpan} oct`,
        mastered: false,
      };
    });
  }, [progress.exerciseConfig, progress.settings.staffClef]);
  const availableProgressionIds = useMemo(
    () => playableProgressionIds({ ...progress.exerciseConfig, excludedProgressionIds: [], skipped: undefined }, progress),
    [progress],
  );
  const hasCompatiblePracticeMaterial = progress.exerciseConfig.mode === 'scale'
    ? playableScaleTargetCount > 0
    : potentialProgressionCount > 0;
  const progressionExercisePickerItems = useMemo<ExercisePickerItem[]>(() => {
    const masteryById = new Map(
      buildProgressionMasterySummaries(progress).map((summary) => [summary.progression.id, summary]),
    );

    return availableProgressionIds.reduce<ExercisePickerItem[]>((items, progressionId) => {
      const summary = masteryById.get(progressionId);
      if (!summary) {
        return items;
      }

      items.push({
        id: summary.progression.id,
        label: summary.progression.steps.map((step) => step.roman).join('-'),
        subtitle: progressionSubtitle(summary.progression.id),
        masteryLabel: summary.attempts === 0 ? 'New' : pct(summary.recentAccuracy),
        detailLabel: summary.attempts === 0
          ? 'No reps yet'
          : `${summary.attempts} rep${summary.attempts === 1 ? '' : 's'} · ${Math.min(summary.attempts, MASTERY_MIN_ATTEMPTS)} recent`,
        mastered: summary.mastered,
      });

      return items;
    }, []);
  }, [availableProgressionIds, progress]);
  const exercisePickerItems = progress.exerciseConfig.mode === 'scale'
    ? scaleExercisePickerItems
    : progressionExercisePickerItems;

  function changeRoom(next:Room,selected?:Guide[]){
    if(next===screen)return
    // On initial load the lesson effect may have generated a phrase before the next render.
    const currentPhrase = phraseRef.current
    if(next==='improv')setImprovLine(selected??exerciseLine(currentPhrase,scalePrompt))
    releaseAllQwertyNotes()
    heldSince.current.clear()
    previewRequestIdRef.current++
    previewRef.current.stopInputNotes()
    previewRef.current.setSustain(false)
    previewRef.current.stop()
    captureRef.current.clear()
    micCaptureRef.current.clear()
    scaleCaptureRef.current.clear()
    if(screen==='practice')resetPracticeSurface(currentPhrase)
    setScreen(next)
    document.scrollingElement?.scrollTo?.(0, 0)
  }

  const openLinkedRoom = useEffectEvent(() => {
    if (window.location.hash === '#improv') changeRoom('improv');
  });
  useEffect(() => {
    const route = () => openLinkedRoom();
    route();
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);

  if (screen === 'progress') {
    return (
      <ProgressScreen
        progress={progress}
        theme={resolvedTheme}
        onPractice={target => {
          const state = progressRef.current;
          const review = progressReview(state, target);
          if (phraseRef.current?.selection !== 'progress') modeBeforeReview.current = state.exerciseConfig.mode;
          unlockSelectionLocks();
          setPreferredBlock(undefined);
          setKeyboardTargetOverrideNotes(null);
          setScreen('practice');
          setStreak(0);
          commitProgress({ ...state, exerciseConfig: { ...state.exerciseConfig, mode: 'guided' } });
          resetPracticeSurface(review);
        }}
        onBack={() => {
          setScreen('practice');
          setStreak(0);
          generateNextPhrase(progressRef.current);
        }}
        onToggleTheme={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      />
    );
  }

  function openInput(){
    setSettingsSection('input')
    setSettingsOpen(true)
  }
  return (
    <div className="pg-app" style={appearance.palette} data-keys={appearance.keys} data-room={screen}>
      <PianogamiBar
        modal={collection}
        room={screen}
        skins={skins}
        go={changeRoom}
        openInput={openInput}
        openDisplay={() => { setSettingsSection('display'); setSettingsOpen(true); }}
        openSound={() => { setSettingsSection(null); setSettingsOpen(true); }}
        input={inputMode === 'midi' ? (midiState.ready ? 'MIDI' : 'MIDI ?')
          : inputMode === 'touch' ? 'Touch' : inputMode === 'qwerty' ? 'Keys' : 'Mic'}
      />
      {save.showRecovery && screen === 'practice' && (
        <div className="recovery-hint">
          <p role="status">Older practice is saved on this device.</p>
          <button type="button" onClick={() => { setSettingsSection('account'); setSettingsOpen(true); }}>
            Review
          </button>
          <button type="button" onClick={save.dismissRecovery}>Dismiss</button>
        </div>
      )}
      {screen === 'explore' ? (
        <Studio draft={draft} onDraft={setDraft} skin={skins.bird} practice={creditPlay} port={livePort}
          onNoteOn={handleTouchNoteOn} onNoteOff={handleTouchNoteOff}
          showBirds={() => collection.current?.showModal()} improv={line => changeRoom('improv', line)} />
      ) : screen === 'improv' ? (
        <Improv key={user?.id ?? 'guest'} port={livePort} line={improvLine} tempo={progress.settings.tempo}
          input={inputMode} account={user?.id} onInput={openInput}
          onNoteOn={handleTouchNoteOn} onNoteOff={handleTouchNoteOff} />
      ) : <PracticeLayout
        exerciseMode={progress.exerciseConfig.mode}
        curriculumLabel={phrase?.selection === 'progress' ? 'Quick review'
          : activeBlock ? getContentBlock(activeBlock.id)?.label ?? 'Curriculum' : 'Curriculum'}
        phrase={phrase}
        scalePrompt={scalePrompt}
        hasCompatiblePhrases={hasCompatiblePracticeMaterial}
        clef={progress.settings.staffClef}
        currentEventIndex={currentEventIndex}
        completedEventIds={completedEventIds}
        completedScaleNoteIndices={completedScaleNoteIndices}
        currentScaleNoteIndex={currentScaleNoteIndex}
        theme={resolvedTheme}
        activeNotes={keyboardActiveNotes}
        minMidi={keyboardRange.min}
        maxMidi={keyboardRange.max}
        streak={streak}
        deckMasteryPct={deckMasteryPct}
        latestEvaluation={latestEvaluation}
        midiState={midiState}
        micState={micState}
        inputMode={inputMode}
        playInputNotes={playInputNotes}
        onTouchNoteOn={inputMode !== 'mic' ? handleTouchNoteOn : undefined}
        onTouchNoteOff={inputMode !== 'mic' ? handleTouchNoteOff : undefined}
        qwertyOctaveShift={qwertyOctaveShift}
        tempo={progress.settings.tempo}
        keyboardTargetNotes={showFlashcardScaffolding ? keyboardTargetNotes : []}
        flashcardAcceptedPitchClasses={flashcardAcceptedPitchClasses}
        chordTonePitchClasses={improvisationOverlay.chordTonePitchClasses}
        currentScalePitchClasses={improvisationOverlay.currentScalePitchClasses}
        currentScaleGuideLabels={progress.settings.scaleGuideLabelMode === 'degrees'
          ? improvisationOverlay.currentScaleDegreeLabels
          : (progress.settings.scaleGuideLabelMode === 'note_names'
            ? improvisationOverlay.currentScaleNoteLabels
            : {})}
        nextScalePitchClasses={improvisationOverlay.nextScalePitchClasses}
        nextScaleGuideLabels={progress.settings.scaleGuideLabelMode === 'degrees'
          ? improvisationOverlay.nextScaleDegreeLabels
          : (progress.settings.scaleGuideLabelMode === 'note_names'
            ? improvisationOverlay.nextScaleNoteLabels
            : {})}
        scaleGuideLabelMode={progress.settings.scaleGuideLabelMode}
        circleVisualizationMode={progress.settings.circleVisualizationMode}
        notationVisible={notationVisible}
        showFlashcardScaffolding={showFlashcardScaffolding}
        keyboardVisible={effectiveKeyboardVisible}
        metronomeEnabled={progress.settings.metronomeEnabled}
        onHearInterval={hearInterval}
        onToggleScaleGuideLabelMode={toggleScaleGuideLabelMode}
        onToggleCircleVisualizationMode={toggleCircleVisualizationMode}
        exercisePickerItems={exercisePickerItems.map(item => ({ ...item, skipped: skipped.includes(item.id) }))}
        onSkipToday={() => {
          if (!currentExercise || selectedExercises.length < 2) return;
          const state = progressRef.current;
          const next = { ...state, exerciseConfig: skipExercise(state.exerciseConfig, currentExercise, true) };
          unlockSelectionLocks();
          commitProgress(next);
          generateNextPhrase(next);
        }}
        selectedExercises={selectedExercises}
        availableKeyRoots={allowedRoots}
        config={progress.exerciseConfig}
        activeBlockId={activeBlock?.id}
        onEditSet={(list, edit) => navigatePractice(list, edit.jumpTo, edit)}
        onStepExerciseBackward={() => stepPractice(exerciseList, 'backward')}
        onStepExerciseForward={() => stepPractice(exerciseList, 'forward')}
        onToggleMetronome={toggleMetronome}
        onPlayReference={playReference}
        onOpenSettings={() => {
          setSettingsSection(null);
          setSettingsOpen(true);
        }}
        onOpenInputSettings={() => {
          setSettingsSection('input');
          setSettingsOpen(true);
        }}
        walkthroughStep={walkthroughStep}
        onAdvanceWalkthrough={advanceWalkthrough}
        onDismissWalkthrough={dismissWalkthrough}
      />}

      {settingsOpen ? (
        <PracticeSettingsDrawer
          progress={progress}
          playMidiNotes={playMidiNotes}
          onTempoChange={setTempo}
          onToggleMetronome={toggleMetronome}
          inputMode={inputMode}
          midiState={midiState}
          micState={micState}
          potentialProgressionCount={potentialProgressionCount}
          potentialPhraseVariants={potentialPhraseVariants}
          account={client || save.hasLegacy ? { client, email: user?.email, ...save } : null}
          theme={theme}
          appearance={appearance}
          onSetTheme={setTheme}
          immersiveMode={progress.settings.immersiveMode}
          onToggleImmersiveMode={toggleImmersiveMode}
          keyboardVisible={progress.settings.showKeyboardPanel}
          onToggleKeyboardVisible={toggleKeyboardVisible}
          clef={progress.settings.staffClef}
          onToggleClef={toggleClef}
          practiceTrackingMode={progress.settings.practiceTrackingMode}
          onTogglePracticeTrackingMode={togglePracticeTrackingMode}
          exerciseLocked={selectionLocks.exercise}
          onToggleExerciseLock={() => toggleSelectionLock('exercise')}
          keyLocked={selectionLocks.key}
          onToggleKeyLock={() => toggleSelectionLock('key')}
          initialSection={settingsSection}
          onClose={() => setSettingsOpen(false)}
          onOpenProgress={() => {
            previewRequestIdRef.current++;
            metronomeRef.current.stop();
            previewRef.current.stop();
            setSettingsOpen(false);
            setScreen('progress');
          }}
          onSelectRhythm={selectRhythm}
          onSelectImprovisationAdvanceMode={selectImprovisationAdvanceMode}
          onToggleSelectedVoicing={toggleSelectedVoicing}
          onToggleScaleFamily={toggleScaleFamily}
          onToggleProgressionFamily={toggleProgressionFamily}
          onSelectInputMode={selectInputMode}
          onSelectMidiInput={selectMidiInput}
          onEnableMicrophone={enableMicrophone}
          onTogglePlayInputNotes={() => togglePlayInputNotes()}
          onToggleTouchPlayback={() => togglePlayInputNotes(true)}
          onSelectInstrument={selectInstrument}
          onPreviewInstrument={previewInstrument}
          onChangeVolume={changeVolume}
          onChangeMetronomeVolume={changeMetronomeVolume}
        />
      ) : null}
    </div>
  );
}
