import {
  applyCurriculumPreset,
  curriculumPresetIdForLane,
  normalizeContentBlockIds,
  normalizeCurriculumPresetId,
  normalizeKeySetId,
  normalizeProgressionFamilyTags,
  normalizeScaleFamilyIds,
  resolveLaneFromCurriculumPresetId,
} from '../../content/curriculum';
import { normalizeIncludedKeyRoots, rootsForKeySet } from '../../content/keys';
import { getPackForLane } from '../../content/packs';
import { DEFAULT_INSTRUMENT, type InstrumentId } from '../audio/instruments';
import type { ExerciseMode, ModeLane, RhythmCellId, RhythmSelection, VoicingFamily } from '../../types/music';
import type {
  AttemptRecord,
  ExerciseConfig,
  InputMode,
  ProgressState,
  SessionRecord,
  UnlockState,
  UserSettings,
} from '../../types/progress';
import { registerForClef, type StaffClef } from '../theory/voicingPlacement';
import { orderedVoicingFamilies, VOICING_FAMILIES_IN_ORDER } from '../voicingFamilies';
import { normalizePracticeSets } from '../practiceSets';

const STORAGE_KEY = 'modal-muscle-memory-progress';
const SCHEMA_VERSION = 10;
const SESSION_MERGE_GAP_MS = 1000 * 60 * 12;
const RHYTHM_FILTER_IDS: Array<RhythmCellId | 'all'> = [
  'all',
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
];
const SPECIFIC_RHYTHM_IDS: RhythmCellId[] = RHYTHM_FILTER_IDS.filter((id): id is RhythmCellId => id !== 'all');
const VALID_VOICINGS = new Set<VoicingFamily>(VOICING_FAMILIES_IN_ORDER);

const ALL_LANES: ModeLane[] = [
  'ionian',
  'aeolian',
  'ionian_aeolian_mixture',
  'dorian',
  'mixolydian',
  'lydian',
  'phrygian',
];

function defaultExerciseConfig(): ExerciseConfig {
  return applyCurriculumPreset({
    mode: 'guided',
    curriculumPresetId: 'major_foundations',
    lane: 'ionian',
    enabledContentBlockIds: [],
    enabledScaleFamilyIds: [],
    enabledProgressionFamilyTags: [],
    keySet: 'max_2_accidentals',
    includedKeyRoots: rootsForKeySet('max_2_accidentals'),
    rhythm: ['block_whole', 'halves'],
    voicingPracticeMode: 'auto',
    selectedVoicings: [],
    guidedFlowMode: 'targeting_improvement',
    improvisationProgressionMode: 'chained',
    flashcardFlowMode: 'mixed_recall',
    scaleFlowMode: 'mixed_recall',
    scalePracticeDirection: 'up_down',
    scaleOctaveSpan: 1,
    improvisationAdvanceMode: 'immediate',
    chainMovement: 35,
  }, 'major_foundations');
}

function normalizeExerciseMode(value: unknown): ExerciseMode {
  if (value === 'improvisation' || value === 'chord_flashcards' || value === 'scale') {
    return value;
  }

  return 'guided';
}

function normalizeFlashcardFlowMode(value: unknown): ExerciseConfig['flashcardFlowMode'] {
  if (value === 'random' || value === 'targeting_improvement') {
    return value;
  }

  return 'mixed_recall';
}

function normalizeScaleFlowMode(value: unknown): ExerciseConfig['scaleFlowMode'] {
  if (value === 'random' || value === 'targeting_improvement') {
    return value;
  }

  return 'mixed_recall';
}

function normalizeScalePracticeDirection(value: unknown): ExerciseConfig['scalePracticeDirection'] {
  if (value === 'ascending' || value === 'descending') {
    return value;
  }

  return 'up_down';
}

function normalizeScaleOctaveSpan(value: unknown): ExerciseConfig['scaleOctaveSpan'] {
  if (value === 2) {
    return 2;
  }

  return 1;
}

function normalizeImprovisationAdvanceMode(value: unknown): ExerciseConfig['improvisationAdvanceMode'] {
  return value === 'footpedal_release' ? 'footpedal_release' : 'immediate';
}

function defaultRhythmSelection(): RhythmSelection {
  return [...defaultExerciseConfig().rhythm];
}

function normalizeRhythmSelection(value: unknown): RhythmSelection {
  if (!Array.isArray(value)) {
    return defaultRhythmSelection();
  }

  const valid = [...new Set(value.filter((item): item is RhythmCellId | 'all' => RHYTHM_FILTER_IDS.includes(item as RhythmCellId | 'all')))];
  if (valid.includes('all')) {
    return ['all'];
  }

  const specifics = valid.filter((item): item is RhythmCellId => item !== 'all');
  if (specifics.length === 0) {
    return defaultRhythmSelection();
  }

  if (SPECIFIC_RHYTHM_IDS.every((id) => specifics.includes(id))) {
    return ['all'];
  }

  return specifics;
}

function normalizeChainMovement(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return defaultExerciseConfig().chainMovement;
  }

  return Math.min(100, Math.max(0, Math.round(value)));
}

function normalizeVoicingPracticeMode(value: unknown): ExerciseConfig['voicingPracticeMode'] {
  return value === 'custom' ? 'custom' : 'auto';
}

function normalizeSelectedVoicings(value: unknown): VoicingFamily[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return orderedVoicingFamilies(
    value.filter((item): item is VoicingFamily => VALID_VOICINGS.has(item as VoicingFamily)),
  );
}

function normalizeScaleGuideLabelMode(value: unknown): UserSettings['scaleGuideLabelMode'] {
  if (value === 'note_names' || value === 'hidden') {
    return value;
  }

  return 'degrees';
}

function normalizeCircleVisualizationMode(value: unknown): UserSettings['circleVisualizationMode'] {
  if (value === 'chord_arrows' || value === 'hidden') {
    return value;
  }

  return 'intervals';
}

function normalizeInputMode(value: unknown): InputMode {
  return value === 'midi' || value === 'qwerty' || value === 'mic' ? value : 'touch';
}

const INSTRUMENT_IDS: ReadonlyArray<InstrumentId> = ['upright', 'grand', 'epiano', 'synth'];

function normalizeInstrument(value: unknown): InstrumentId {
  return INSTRUMENT_IDS.includes(value as InstrumentId) ? (value as InstrumentId) : DEFAULT_INSTRUMENT;
}

function normalizeVolume(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

function normalizeStaffClef(value: unknown): StaffClef {
  return value === 'bass' ? 'bass' : 'treble';
}

function defaultSettings(): UserSettings {
  const trebleRegister = registerForClef('treble');
  return {
    tempo: 78,
    metronomeEnabled: false,
    instrument: DEFAULT_INSTRUMENT,
    volume: 0.4,
    metronomeVolume: 0.15,
    showKeyboardPanel: true,
    practiceTrackingMode: 'test',
    scaleGuideLabelMode: 'degrees',
    staffClef: 'treble',
    registerMin: trebleRegister.min,
    registerMax: trebleRegister.max,
    scoringMode: 'lenient',
    midiInputId: null,
    inputMode: 'touch',
    playInputNotes: true,
    circleVisualizationMode: 'intervals',
    immersiveMode: false,
  };
}

function createUnlockState(
  lane: ModeLane,
  roots: string[],
  voicings: UnlockState['voicings'],
): UnlockState {
  const pack = getPackForLane(lane);
  return {
    roots,
    modes: [lane],
    voicings,
    rhythms: [...SPECIFIC_RHYTHM_IDS],
    borrowedDepth: lane === 'ionian_aeolian_mixture' ? 1 : 0,
    unlockedPackIds: pack ? [pack.id] : [],
  };
}

function defaultUnlocks(): Record<ModeLane, UnlockState> {
  return {
    ionian: createUnlockState('ionian', ['C'], ['guide_tone_37', 'guide_tone_73', 'shell_137', 'closed_7th']),
    aeolian: createUnlockState('aeolian', ['A'], ['shell_137', 'closed_7th']),
    ionian_aeolian_mixture: createUnlockState('ionian_aeolian_mixture', ['C'], ['shell_137']),
    dorian: createUnlockState('dorian', [], []),
    mixolydian: createUnlockState('mixolydian', [], []),
    lydian: createUnlockState('lydian', [], []),
    phrygian: createUnlockState('phrygian', [], []),
  };
}

export function createDefaultProgressState(): ProgressState {
  return {
    schemaVersion: SCHEMA_VERSION,
    exerciseConfig: defaultExerciseConfig(),
    settings: defaultSettings(),
    unlocksByLane: defaultUnlocks(),
    nodeMastery: {},
    edgeMastery: {},
    recentAttempts: [],
    sessionHistory: [],
    lastSessionAt: null,
  };
}

function mergeUnlockState(
  lane: ModeLane,
  incoming: Partial<UnlockState> | undefined,
): UnlockState {
  const fallback = defaultUnlocks()[lane];
  const pack = getPackForLane(lane);
  const packIds = new Set([...(incoming?.unlockedPackIds ?? []), ...(fallback.unlockedPackIds ?? [])]);
  const normalizedModes = [...new Set(
    [...fallback.modes, ...(incoming?.modes ?? [])].filter((mode): mode is ModeLane => ALL_LANES.includes(mode as ModeLane)),
  )];
  const normalizedVoicings = orderedVoicingFamilies(
    [...fallback.voicings, ...(incoming?.voicings ?? [])].filter((voicing): voicing is VoicingFamily => VALID_VOICINGS.has(voicing as VoicingFamily)),
  );
  const normalizedRhythms = [...new Set(
    [...fallback.rhythms, ...(incoming?.rhythms ?? [])].filter((rhythm): rhythm is RhythmCellId => SPECIFIC_RHYTHM_IDS.includes(rhythm as RhythmCellId)),
  )];
  if (pack) {
    packIds.add(pack.id);
  }

  return {
    roots: [...new Set([...fallback.roots, ...(incoming?.roots ?? [])].filter((root): root is string => typeof root === 'string' && root.length > 0))],
    modes: normalizedModes.length > 0 ? normalizedModes : fallback.modes,
    voicings: normalizedVoicings.length > 0 ? normalizedVoicings : fallback.voicings,
    rhythms: normalizedRhythms.length > 0 ? normalizedRhythms : fallback.rhythms,
    borrowedDepth: incoming?.borrowedDepth ?? fallback.borrowedDepth,
    unlockedPackIds: [...packIds],
  };
}

export function normalizeProgressState(raw: Partial<ProgressState>): ProgressState {
  const defaults = createDefaultProgressState();
  const inferredPresetId = raw.exerciseConfig?.curriculumPresetId
    ?? curriculumPresetIdForLane(raw.exerciseConfig?.lane ?? defaults.exerciseConfig.lane);
  const curriculumPresetId = normalizeCurriculumPresetId(inferredPresetId);
  const presetDefaults = applyCurriculumPreset(defaults.exerciseConfig, curriculumPresetId);
  const resolvedLane = resolveLaneFromCurriculumPresetId(curriculumPresetId);
  const keySet = normalizeKeySetId(raw.exerciseConfig?.keySet, presetDefaults.keySet);

  const unlocks = ALL_LANES.reduce<Record<ModeLane, UnlockState>>((acc, lane) => {
    acc[lane] = mergeUnlockState(lane, raw.unlocksByLane?.[lane]);
    return acc;
  }, {} as Record<ModeLane, UnlockState>);
  const rawSettingsSource = (raw.settings ?? {}) as Record<string, unknown>;
  const rawSettings = { ...rawSettingsSource };
  // Previous versions enabled the click automatically when entering Guided.
  // Reset that default once, preserving individually adjusted levels.
  if ((raw.schemaVersion ?? 0) < 10) {
    if (rawSettings.volume === 0.8) delete rawSettings.volume;
    if (rawSettings.metronomeVolume === 0.6 || rawSettings.metronomeVolume === undefined) {
      delete rawSettings.metronomeVolume;
      delete rawSettings.metronomeEnabled;
    }
  }
  delete rawSettings.keyboardFriendlyVoicings;
  delete rawSettings.enableReferencePlayback;
  delete rawSettings.inputModePreference;
  rawSettings.inputMode = rawSettings.inputMode
    ?? (rawSettingsSource.inputModePreference === 'qwerty' ? 'qwerty' : 'touch');
  if (rawSettings.playInputNotes === undefined && rawSettingsSource.enableComputerKeyboardAudio !== undefined) {
    rawSettings.playInputNotes = rawSettingsSource.enableComputerKeyboardAudio;
  }
  delete rawSettings.enableComputerKeyboardAudio;
  const staffClef = normalizeStaffClef(rawSettings.staffClef);
  const register = registerForClef(staffClef);

  return {
    schemaVersion: SCHEMA_VERSION,
    exerciseConfig: {
      ...presetDefaults,
      ...raw.exerciseConfig,
      ...normalizePracticeSets(raw.exerciseConfig),
      mode: normalizeExerciseMode(raw.exerciseConfig?.mode),
      curriculumPresetId,
      lane: resolvedLane,
      enabledContentBlockIds: normalizeContentBlockIds(
        raw.exerciseConfig?.enabledContentBlockIds,
        presetDefaults.enabledContentBlockIds,
      ),
      enabledScaleFamilyIds: normalizeScaleFamilyIds(
        raw.exerciseConfig?.enabledScaleFamilyIds,
        presetDefaults.enabledScaleFamilyIds,
      ),
      enabledProgressionFamilyTags: normalizeProgressionFamilyTags(
        raw.exerciseConfig?.enabledProgressionFamilyTags,
        presetDefaults.enabledProgressionFamilyTags,
      ),
      keySet,
      includedKeyRoots: normalizeIncludedKeyRoots(
        raw.exerciseConfig?.includedKeyRoots,
        keySet === 'custom' ? [] : rootsForKeySet(keySet),
      ),
      rhythm: normalizeRhythmSelection(raw.exerciseConfig?.rhythm),
      voicingPracticeMode: normalizeVoicingPracticeMode(raw.exerciseConfig?.voicingPracticeMode),
      selectedVoicings: normalizeSelectedVoicings(raw.exerciseConfig?.selectedVoicings),
      guidedFlowMode: raw.exerciseConfig?.guidedFlowMode ?? presetDefaults.guidedFlowMode,
      improvisationProgressionMode:
        raw.exerciseConfig?.improvisationProgressionMode ?? presetDefaults.improvisationProgressionMode,
      flashcardFlowMode: normalizeFlashcardFlowMode(raw.exerciseConfig?.flashcardFlowMode),
      scaleFlowMode: normalizeScaleFlowMode(raw.exerciseConfig?.scaleFlowMode),
      scalePracticeDirection: normalizeScalePracticeDirection(raw.exerciseConfig?.scalePracticeDirection),
      scaleOctaveSpan: normalizeScaleOctaveSpan(raw.exerciseConfig?.scaleOctaveSpan),
      improvisationAdvanceMode: normalizeImprovisationAdvanceMode(raw.exerciseConfig?.improvisationAdvanceMode),
      chainMovement: normalizeChainMovement(raw.exerciseConfig?.chainMovement),
    },
    settings: {
      ...defaults.settings,
      ...rawSettings,
      staffClef,
      registerMin: register.min,
      registerMax: register.max,
      scaleGuideLabelMode: normalizeScaleGuideLabelMode(rawSettings.scaleGuideLabelMode),
      circleVisualizationMode: normalizeCircleVisualizationMode(rawSettings.circleVisualizationMode),
      inputMode: normalizeInputMode(rawSettings.inputMode),
      instrument: normalizeInstrument(rawSettings.instrument),
      volume: normalizeVolume(rawSettings.volume, defaults.settings.volume),
      metronomeVolume: normalizeVolume(rawSettings.metronomeVolume, defaults.settings.metronomeVolume),
      playInputNotes: rawSettings.playInputNotes !== false,
    },
    unlocksByLane: unlocks,
    nodeMastery: raw.nodeMastery ?? {},
    edgeMastery: raw.edgeMastery ?? {},
    recentAttempts: raw.recentAttempts?.slice(-300) ?? [],
    sessionHistory: raw.sessionHistory?.slice(-120) ?? [],
    lastSessionAt: raw.lastSessionAt ?? null,
  };
}

// Released builds used the bare key for BOTH guest and signed-in practice.
// Never use it as a fallback or overwrite it during migration.
function keyFor(userId?: string) {
  return userId ? `${STORAGE_KEY}:account:${userId}` : `${STORAGE_KEY}:guest`;
}

export function legacyRecoveryState() {
  try {
    const hasLegacy = window.localStorage.getItem(STORAGE_KEY) !== null;
    return { hasLegacy, showRecovery: hasLegacy && !window.localStorage.getItem(`${STORAGE_KEY}:dismissed`) };
  } catch {
    return { hasLegacy: false, showRecovery: false };
  }
}

export function dismissLegacyRecovery() {
  try {
    window.localStorage.setItem(`${STORAGE_KEY}:dismissed`, '1');
  } catch {
    // The prompt can still be dismissed for this visit.
  }
}

function readProgress(key: string): ProgressState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.schemaVersion > SCHEMA_VERSION) {
      return null;
    }
    return normalizeProgressState(parsed);
  } catch {
    return null;
  }
}

export function legacyProgress(): ProgressState | null {
  return readProgress(STORAGE_KEY);
}

export function storedProgress(userId?: string, baseline = false): ProgressState | null {
  return readProgress(keyFor(userId) + (baseline ? ':synced' : ''));
}

// Serialize only synchronous local read/merge/write sections across tabs. Old
// webviews without Web Locks still reread storage immediately before writing.
export async function withProgressLock<T>(userId: string | undefined, operation: () => T): Promise<T> {
  if (!navigator.locks) return operation();
  return navigator.locks.request(keyFor(userId), operation);
}

export function loadProgressState(userId?: string): ProgressState {
  return storedProgress(userId) ?? createDefaultProgressState();
}

export function saveProgressState(progress: ProgressState, userId?: string, baseline = false): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const key = keyFor(userId) + (baseline ? ':synced' : '');
    window.localStorage.setItem(key, JSON.stringify(normalizeProgressState(progress)));
    return true;
  } catch {
    return false;
  }
}

export function resetProgressState(): ProgressState {
  const next = createDefaultProgressState();
  saveProgressState(next);
  return next;
}

export function pushAttempt(
  progress: ProgressState,
  attempt: AttemptRecord,
): ProgressState {
  return {
    ...progress,
    recentAttempts: [...progress.recentAttempts, attempt].slice(-300),
    lastSessionAt: attempt.at,
  };
}

export function pushSession(
  progress: ProgressState,
  session: SessionRecord,
): ProgressState {
  const previousSession = progress.sessionHistory[progress.sessionHistory.length - 1];
  const canMerge = previousSession
    && previousSession.mode === session.mode
    && previousSession.curriculumPresetId === session.curriculumPresetId
    && (new Date(session.startedAt).getTime() - new Date(previousSession.endedAt).getTime()) <= SESSION_MERGE_GAP_MS;

  if (canMerge) {
    const previousPhraseCount = Math.max(1, previousSession.phraseIds.length);
    const nextPhraseCount = Math.max(1, session.phraseIds.length);
    const combinedPhraseCount = previousPhraseCount + nextPhraseCount;
    const combinedSession: SessionRecord = {
      ...previousSession,
      lane: session.lane,
      endedAt: session.endedAt,
      phraseIds: [...previousSession.phraseIds, ...session.phraseIds],
      accuracy: ((previousSession.accuracy * previousPhraseCount) + (session.accuracy * nextPhraseCount)) / combinedPhraseCount,
      medianTransitionLatencyMs:
        ((previousSession.medianTransitionLatencyMs * previousPhraseCount) + (session.medianTransitionLatencyMs * nextPhraseCount))
        / combinedPhraseCount,
    };

    return {
      ...progress,
      sessionHistory: [...progress.sessionHistory.slice(0, -1), combinedSession].slice(-120),
      lastSessionAt: combinedSession.endedAt,
    };
  }

  return {
    ...progress,
    sessionHistory: [...progress.sessionHistory, session].slice(-120),
    lastSessionAt: session.endedAt,
  };
}
