import type { InstrumentId } from '../lib/audio/instruments';
import type { CircleVisualizationMode, FlashcardFlowMode, ImprovisationAdvanceMode, ScaleFlowMode } from './music';
import type {
  ContentBlockId,
  CurriculumPresetId,
  ExerciseMode,
  GuidedFlowMode,
  ImprovisationProgressionMode,
  KeySetId,
  MasteryStat,
  ModeLane,
  PhraseFocusType,
  ProgressionFamilyTag,
  RhythmCellId,
  RhythmSelection,
  ScoringMode,
  ScaleFamilyId,
  ScaleId,
  ScalePracticeDirection,
  VoicingPracticeMode,
  VoicingFamily,
} from './music';

export type PracticeList = 'progressions' | 'scales' | 'blocks' | 'keys';

export interface ExerciseConfig {
  mode: ExerciseMode;
  curriculumPresetId: CurriculumPresetId;
  lane: ModeLane;
  enabledContentBlockIds: ContentBlockId[];
  practiceOrder?: Partial<Record<PracticeList, string[]>>;
  excludedProgressionIds?: string[];
  excludedScaleIds?: ScaleId[];
  skipped?: { day: string; exercises: string[] };
  enabledScaleFamilyIds: ScaleFamilyId[];
  enabledProgressionFamilyTags: ProgressionFamilyTag[];
  keySet: KeySetId;
  includedKeyRoots: string[];
  rhythm: RhythmSelection;
  voicingPracticeMode: VoicingPracticeMode;
  selectedVoicings: VoicingFamily[];
  guidedFlowMode: GuidedFlowMode;
  improvisationProgressionMode: ImprovisationProgressionMode;
  flashcardFlowMode: FlashcardFlowMode;
  scaleFlowMode: ScaleFlowMode;
  scalePracticeDirection: ScalePracticeDirection;
  scaleOctaveSpan: number;
  improvisationAdvanceMode: ImprovisationAdvanceMode;
  chainMovement: number;
}

export interface UnlockState {
  roots: string[];
  modes: ModeLane[];
  voicings: VoicingFamily[];
  rhythms: RhythmCellId[];
  borrowedDepth: number;
  unlockedPackIds: string[];
}

export interface AttemptRecord {
  id: string;
  at: string;
  lane: ModeLane;
  tokenId: string;
  transitionFromTokenId: string | null;
  success: boolean;
  accuracy: number;
  latencyMs: number;
  focusType: PhraseFocusType;
}

export interface SessionRecord {
  id: string;
  mode: ExerciseMode;
  curriculumPresetId: CurriculumPresetId;
  lane: ModeLane;
  startedAt: string;
  endedAt: string;
  phraseIds: string[];
  accuracy: number;
  medianTransitionLatencyMs: number;
}

export type InputMode = 'touch' | 'midi' | 'qwerty' | 'mic';

export interface UserSettings {
  tempo: number;
  metronomeEnabled: boolean;
  instrument: InstrumentId;
  volume: number;
  metronomeVolume: number;
  showKeyboardPanel: boolean;
  practiceTrackingMode: 'test' | 'play';
  scaleGuideLabelMode: 'degrees' | 'note_names' | 'hidden';
  staffClef: 'treble' | 'bass';
  registerMin: number;
  registerMax: number;
  scoringMode: ScoringMode;
  midiInputId: string | null;
  inputMode: InputMode;
  playInputNotes: boolean;
  circleVisualizationMode: CircleVisualizationMode;
  immersiveMode: boolean;
}

export interface ProgressState {
  schemaVersion: number;
  exerciseConfig: ExerciseConfig;
  settings: UserSettings;
  unlocksByLane: Record<ModeLane, UnlockState>;
  nodeMastery: Record<string, MasteryStat>;
  edgeMastery: Record<string, MasteryStat>;
  recentAttempts: AttemptRecord[];
  sessionHistory: SessionRecord[];
  lastSessionAt: string | null;
}

export interface UnlockDecision {
  unlocked: boolean;
  axis: 'root' | 'voicing' | 'borrowed' | null;
  value: string | null;
  reason: string;
}
