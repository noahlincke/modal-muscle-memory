import { getContentBlock } from '../../content/curriculum';
import { circleDistance, resolveIncludedKeyRootsForLane } from '../../content/keys';
import { PROGRESSION_LIBRARY } from '../../content/progressions';
import { RHYTHM_CELLS } from '../../content/rhythmCells';
import { scaleFamilyForScaleId } from '../../content/scales';
import type {
  Phrase,
  PhraseFocusType,
  ProgressionDefinition,
  ProgressionFamilyTag,
  RhythmCellId,
  ScaleFamilyId,
  VoicingFamily,
} from '../../types/music';
import type { ExerciseConfig, ProgressState } from '../../types/progress';
import { buildChordToken } from '../theory/chordToken';
import { preferredCenterForClef } from '../theory/voicingPlacement';
import { choosePhraseFocus } from './scheduler';
import { orderedVoicingFamilies } from '../voicingFamilies';
import { inPracticeOrder, skippedToday } from '../practiceSets';

interface GeneratePhraseInput {
  config: ExerciseConfig;
  progress: ProgressState;
  tempo: number;
  previousPhrase?: Phrase | null;
  random?: () => number;
  midiRange?: { min: number; max: number };
  focusOverride?: PhraseFocusType;
  tonicOverride?: string;
  progressionOverrideId?: string;
  voicingFamilyOverride?: VoicingFamily;
}

const FLASHCARD_DISPLAY_VOICING_PRIORITY: VoicingFamily[] = [
  'closed_7th',
  'inversion_1',
  'inversion_2',
  'shell_137',
  'shell_173',
  'triad_root',
  'guide_tone_37',
  'guide_tone_73',
  'rootless_379',
  'rootless_7313',
  'six_nine',
  'ninth',
  'slash',
  'rootless',
];

function choose<T>(items: T[], random: () => number): T {
  const index = Math.floor(random() * items.length);
  return items[Math.min(index, items.length - 1)];
}

function chooseWeighted<T>(
  items: Array<{ value: T; weight: number }>,
  random: () => number,
): T {
  const eligible = items.filter((item) => item.weight > 0);
  if (eligible.length === 0) {
    return items[0].value;
  }

  const totalWeight = eligible.reduce((sum, item) => sum + item.weight, 0);
  let cursor = random() * totalWeight;

  for (const item of eligible) {
    cursor -= item.weight;
    if (cursor <= 0) {
      return item.value;
    }
  }

  return eligible[eligible.length - 1].value;
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function parseRomanFromTokenId(tokenId: string): string | null {
  const parts = tokenId.split(':');
  return parts.length >= 3 ? parts[2] : null;
}

interface PhraseIdMetadata {
  progressionId: string;
  tonic: string;
  voicingFamily: VoicingFamily;
}

function parsePhraseIdMetadata(phraseId: string): PhraseIdMetadata | null {
  const parts = phraseId.split(':');
  if (parts.length < 7) {
    return null;
  }

  const progressionId = parts[4];
  const tonic = parts[5];
  const voicingFamily = parts[6] as VoicingFamily;

  if (!progressionId || !tonic || !voicingFamily) {
    return null;
  }

  return {
    progressionId,
    tonic,
    voicingFamily,
  };
}

function modeFlowId(config: ExerciseConfig): string {
  if (config.mode === 'guided') {
    return config.guidedFlowMode;
  }
  if (config.mode === 'improvisation') {
    return config.improvisationProgressionMode;
  }
  if (config.mode === 'scale') {
    return config.scaleFlowMode;
  }

  return config.flashcardFlowMode;
}

function pickProgressionForFocus(
  progressions: ProgressionDefinition[],
  focus: PhraseFocusType,
  progress: ProgressState,
  random: () => number,
): ProgressionDefinition {
  if (focus === 'weak_node') {
    const weakNode = Object.entries(progress.nodeMastery)
      .filter(([, stat]) => stat.attempts > 1)
      .sort((a, b) => a[1].accuracyEwma - b[1].accuracyEwma)[0];

    const weakRoman = weakNode ? parseRomanFromTokenId(weakNode[0]) : null;
    if (weakRoman) {
      const matching = progressions.filter((progression) => progression.steps.some((step) => step.roman === weakRoman));
      if (matching.length > 0) return choose(matching, random);
    }
  }

  if (focus === 'weak_transition') {
    const weakestEdge = Object.entries(progress.edgeMastery)
      .sort((a, b) => a[1].accuracyEwma - b[1].accuracyEwma)[0];

    if (weakestEdge) {
      const [fromTokenId, toTokenId] = weakestEdge[0].split('->');
      const fromRoman = parseRomanFromTokenId(fromTokenId);
      const toRoman = parseRomanFromTokenId(toTokenId);
      if (fromRoman && toRoman) {
        const matching = progressions.filter((progression) => {
          for (let i = 0; i < progression.steps.length - 1; i += 1) {
            if (progression.steps[i].roman === fromRoman && progression.steps[i + 1].roman === toRoman) {
              return true;
            }
          }
          return false;
        });
        if (matching.length > 0) return choose(matching, random);
      }
    }
  }

  if (focus === 'new_item') {
    const byDifficulty = [...progressions].sort((a, b) => b.difficulty - a.difficulty);
    return byDifficulty[0];
  }

  if (focus === 'due_review') {
    const lowDifficulty = [...progressions].sort((a, b) => a.difficulty - b.difficulty);
    return choose(lowDifficulty.slice(0, Math.max(1, Math.floor(lowDifficulty.length / 2))), random);
  }

  return choose(progressions, random);
}

function isChainedImprovisation(config: ExerciseConfig): boolean {
  return config.mode === 'improvisation' && config.improvisationProgressionMode === 'chained';
}

function isGuidedChaining(config: ExerciseConfig): boolean {
  return config.mode === 'guided' && config.guidedFlowMode === 'musical_chaining';
}

function isImprovementFlow(config: ExerciseConfig): boolean {
  return (config.mode === 'guided' && config.guidedFlowMode === 'targeting_improvement')
    || (config.mode === 'improvisation' && config.improvisationProgressionMode === 'targeting_improvement');
}

function isRandomFlow(config: ExerciseConfig): boolean {
  return (config.mode === 'guided' && config.guidedFlowMode === 'random')
    || (config.mode === 'improvisation' && config.improvisationProgressionMode === 'random');
}

function isFlashcardMode(config: ExerciseConfig): boolean {
  return config.mode === 'chord_flashcards';
}

function isFlashcardImprovementFlow(config: ExerciseConfig): boolean {
  return isFlashcardMode(config) && config.flashcardFlowMode === 'targeting_improvement';
}

function isFlashcardRandomFlow(config: ExerciseConfig): boolean {
  return isFlashcardMode(config) && config.flashcardFlowMode === 'random';
}

function isFlashcardMixedRecallFlow(config: ExerciseConfig): boolean {
  return isFlashcardMode(config) && config.flashcardFlowMode === 'mixed_recall';
}

interface ImprovementTarget {
  accuracy: number;
  progression: ProgressionDefinition;
  tonic: string;
  voicingFamily: VoicingFamily;
}

function selectionDetails(
  progression: ProgressionDefinition, preferred: ProgressionDefinition | null,
  override: string | undefined, randomFlow: boolean, chain: Phrase | null | undefined,
  target: ImprovementTarget | null,
): Pick<Phrase, 'selection' | 'reviewAccuracy'> {
  if (override === progression.id) return { selection: 'manual' };
  if (randomFlow) return { selection: 'shuffle' };
  if (preferred && preferred.id !== progression.id) return { selection: 'variety' };
  if (chain && (chain.progressionId === progression.id || chain.progression.chainTargets.includes(progression.id))) {
    return { selection: 'chained' };
  }
  if (target?.progression.id === progression.id) return { selection: 'review', reviewAccuracy: target.accuracy };
  return { selection: 'adaptive' };
}

const RECENT_PROGRESSION_WINDOW = 8;
const LOOP_ESCAPE_WINDOW = 6;
const LOOP_ESCAPE_UNIQUE_MAX = 3;

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function progressionLookup(progressions: ProgressionDefinition[]): Map<string, ProgressionDefinition> {
  return new Map(progressions.map((progression) => [progression.id, progression]));
}

function recentProgressionIds(
  progressions: ProgressionDefinition[],
  progress: ProgressState,
  previousPhrase: Phrase | null | undefined,
): string[] {
  const allowedIds = new Set(progressions.map((progression) => progression.id));
  const phraseIds = progress.sessionHistory
    .flatMap((session) => session.phraseIds)
    .slice(-(RECENT_PROGRESSION_WINDOW + LOOP_ESCAPE_WINDOW));
  const recentIds = phraseIds.reduce<string[]>((acc, phraseId) => {
    const progressionId = parsePhraseIdMetadata(phraseId)?.progressionId;
    if (progressionId && allowedIds.has(progressionId)) {
      acc.push(progressionId);
    }
    return acc;
  }, []);

  if (previousPhrase && allowedIds.has(previousPhrase.progressionId)) {
    recentIds.push(previousPhrase.progressionId);
  }

  return recentIds.slice(-(RECENT_PROGRESSION_WINDOW + LOOP_ESCAPE_WINDOW));
}

function trappedLoopSet(
  progressions: ProgressionDefinition[],
  recentIds: string[],
): Set<string> | null {
  const recentWindow = recentIds.slice(-LOOP_ESCAPE_WINDOW);
  if (recentWindow.length < LOOP_ESCAPE_WINDOW) {
    return null;
  }

  const uniqueRecent = unique(recentWindow);
  if (uniqueRecent.length > LOOP_ESCAPE_UNIQUE_MAX || uniqueRecent.length >= progressions.length) {
    return null;
  }

  const trapped = new Set(uniqueRecent);
  const hasEscapeOption = progressions.some((progression) => !trapped.has(progression.id));
  return hasEscapeOption ? trapped : null;
}

function chainedSelectionPool(
  progressions: ProgressionDefinition[],
  previousPhrase: Phrase | null | undefined,
): ProgressionDefinition[] {
  if (!previousPhrase) {
    return progressions;
  }

  const previousProgression = progressions.find((progression) => progression.id === previousPhrase.progressionId);
  if (!previousProgression) {
    return progressions;
  }

  const byId = progressionLookup(progressions);
  const directTargets = previousProgression.chainTargets
    .map((targetId) => byId.get(targetId))
    .filter((progression): progression is ProgressionDefinition => Boolean(progression));

  return unique([previousProgression, ...directTargets]);
}

function pickProgressionWithNovelty(
  selectionPool: ProgressionDefinition[],
  progressions: ProgressionDefinition[],
  preferredProgression: ProgressionDefinition,
  recentIds: string[],
  chainMovement: number,
  random: () => number,
): ProgressionDefinition {
  const movement = clampUnit(chainMovement / 100);
  const trapped = trappedLoopSet(progressions, recentIds);
  const recentWindow = recentIds.slice(-RECENT_PROGRESSION_WINDOW);
  const immediateLastId = recentIds[recentIds.length - 1] ?? null;

  if (trapped && movement >= 0.45) {
    const escapeOptions = progressions.filter((progression) => !trapped.has(progression.id));
    if (escapeOptions.length > 0) {
      return chooseWeighted(
        escapeOptions.map((progression) => ({
          value: progression,
          weight: progression.id === preferredProgression.id
            ? 2.8 + movement
            : 1 + (movement * 1.4),
        })),
        random,
      );
    }
  }

  return chooseWeighted(
    selectionPool.map((progression) => {
      let weight = progression.id === preferredProgression.id
        ? 4.2 - (movement * 2.1)
        : 0.9 + (movement * 0.45);

      const recencyScore = recentWindow
        .slice()
        .reverse()
        .reduce((score, recentId, index) => (
          recentId === progression.id
            ? score + (1 / (index + 1))
            : score
        ), 0);

      if (recencyScore > 0) {
        weight *= 1 - (movement * Math.min(0.8, recencyScore * 0.32));
      }

      if (movement >= 0.25 && immediateLastId === progression.id && progressions.length > 1) {
        weight *= 1 - (movement * 0.72);
      }

      if (trapped) {
        if (trapped.has(progression.id)) {
          weight *= 1 - (movement * 0.65);
        } else {
          weight *= 1 + (movement * 1.1);
        }
      }

      return {
        value: progression,
        weight,
      };
    }),
    random,
  );
}

function chooseChainedTonic(
  allowedRoots: string[],
  currentTonic: string,
  chainMovement: number,
  random: () => number,
): string {
  if (allowedRoots.length === 0) {
    return currentTonic;
  }

  if (!allowedRoots.includes(currentTonic)) {
    return choose(allowedRoots, random);
  }

  if (allowedRoots.length === 1) {
    return currentTonic;
  }

  const movement = clampUnit(chainMovement / 100);

  return chooseWeighted(
    allowedRoots.map((root) => {
      const distance = circleDistance(currentTonic, root);

      if (distance === 0) {
        let weight = 5 - (movement * 4.2);
        if (movement >= 0.8) {
          weight *= 0.42;
        }
        return { value: root, weight };
      }

      let weight = (0.18 + (movement * 2.6)) / distance;
      if (distance === 1) {
        weight += movement * 1.15;
      } else if (distance === 2) {
        weight += Math.max(0, movement - 0.35) * 0.95;
      } else if (movement < 0.7) {
        weight *= 0.18;
      }

      return { value: root, weight };
    }),
    random,
  );
}

function pickChainedProgression(
  progressions: ProgressionDefinition[],
  previousPhrase: Phrase | null | undefined,
  chainMovement: number,
  random: () => number,
): ProgressionDefinition | null {
  if (!previousPhrase) {
    return null;
  }

  const previousProgression = progressions.find((progression) => progression.id === previousPhrase.progressionId);
  if (!previousProgression) {
    return null;
  }

  const byId = progressionLookup(progressions);
  const directTargets = previousProgression.chainTargets
    .map((targetId) => byId.get(targetId))
    .filter((progression): progression is ProgressionDefinition => Boolean(progression));

  if (directTargets.length === 0) {
    return previousProgression;
  }

  const movement = clampUnit(chainMovement / 100);
  const primaryTargetId = previousProgression.chainTargets[0] ?? null;

  return chooseWeighted(
    [
      {
        value: previousProgression,
        weight: 3.8 - (3.4 * movement),
      },
      ...directTargets.map((progression) => ({
        value: progression,
        weight: progression.id === primaryTargetId
          ? 1.3 + ((1 - movement) * 0.9)
          : 0.65 + (movement * 1.8),
      })),
    ],
    random,
  );
}

function pickImprovementTarget(
  progressions: ProgressionDefinition[],
  progress: ProgressState,
  availableRoots: string[],
  activeVoicings: Set<VoicingFamily>,
  chainMovement: number,
  random: () => number,
): ImprovementTarget | null {
  const byId = progressionLookup(progressions);
  const allowedRoots = new Set(availableRoots);
  const rankedTargets = [...progress.sessionHistory]
    .slice(-24)
    .flatMap((session) => session.phraseIds.map((phraseId) => ({
      phraseId,
      accuracy: session.accuracy,
      endedAt: session.endedAt,
    })))
    .map((entry) => {
      const parsed = parsePhraseIdMetadata(entry.phraseId);
      if (!parsed) {
        return null;
      }

      const progression = byId.get(parsed.progressionId);
      if (!progression) {
        return null;
      }

      if (!allowedRoots.has(parsed.tonic)) {
        return null;
      }

      if (
        !activeVoicings.has(parsed.voicingFamily)
        || !progressionVoicingPool(progression, activeVoicings).includes(parsed.voicingFamily)
      ) {
        return null;
      }

      return {
        progression,
        tonic: parsed.tonic,
        voicingFamily: parsed.voicingFamily,
        accuracy: entry.accuracy,
        endedAt: entry.endedAt,
      };
    })
    .filter((target): target is ImprovementTarget & { accuracy: number; endedAt: string } => Boolean(target))
    .sort((a, b) => {
      if (a.accuracy !== b.accuracy) {
        return a.accuracy - b.accuracy;
      }

      return new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime();
    });

  if (rankedTargets.length === 0) {
    return null;
  }

  const movement = clampUnit(chainMovement / 100);
  const candidateCount = Math.max(
    1,
    Math.min(
      rankedTargets.length,
      1 + Math.round(movement * Math.min(4, rankedTargets.length - 1)),
    ),
  );
  const candidates = rankedTargets.slice(0, candidateCount);

  return chooseWeighted(
    candidates.map((candidate, index) => ({
      value: candidate,
      weight: (candidateCount - index) + ((1 - movement) * 2.5),
    })),
    random,
  );
}

function availableVoicingPool(progressions: ProgressionDefinition[]): VoicingFamily[] {
  return orderedVoicingFamilies(
    unique(progressions.flatMap((progression) => progression.allowedVoicings)),
  );
}

function progressionVoicingPool(
  progression: ProgressionDefinition,
  activeVoicings: Set<VoicingFamily>,
): VoicingFamily[] {
  const candidates = activeVoicings.size > 0
    ? orderedVoicingFamilies([...activeVoicings])
    : availableVoicingPool([progression]);

  return candidates.filter((voicing) => progression.allowedVoicings.includes(voicing));
}

function activeVoicingPool(
  config: ExerciseConfig,
  progressions: ProgressionDefinition[] = [],
): VoicingFamily[] {
  const available = availableVoicingPool(progressions);
  if (available.length === 0) {
    return [];
  }

  const selected = orderedVoicingFamilies(
    config.selectedVoicings.filter((voicing) => available.includes(voicing)),
  );

  return selected.length > 0 ? selected : available;
}

function progressionSupportsVoicingPool(
  progression: ProgressionDefinition,
  activeVoicings: Set<VoicingFamily>,
): boolean {
  return progressionVoicingPool(progression, activeVoicings).length > 0;
}

function selectVoicing(
  config: ExerciseConfig,
  progression: ProgressionDefinition,
  focus: PhraseFocusType,
  random: () => number,
): VoicingFamily {
  const activeVoicings = new Set(activeVoicingPool(config, [progression]));
  const available = progressionVoicingPool(progression, activeVoicings);
  if (available.length === 0) {
    return activeVoicings.values().next().value ?? progression.allowedVoicings[0];
  }

  if (focus === 'new_item' && available.includes('inversion_1')) {
    return 'inversion_1';
  }

  return choose(available, random);
}

function selectRhythm(
  selectedRhythm: ExerciseConfig['rhythm'],
  requested: RhythmCellId,
  minOffsetBeats: number,
  random: () => number,
): RhythmCellId {
  const allRhythms = Object.keys(RHYTHM_CELLS) as RhythmCellId[];
  const selectedPool = selectedRhythm.includes('all')
    ? allRhythms
    : selectedRhythm.filter((rhythm): rhythm is RhythmCellId => rhythm !== 'all' && allRhythms.includes(rhythm));

  const compatiblePool = selectedPool.filter((rhythmId) => {
    const rhythmCell = RHYTHM_CELLS[rhythmId];
    const firstOffset = Math.min(...rhythmCell.hits.map((hit) => hit.offsetBeats));
    return firstOffset >= minOffsetBeats;
  });

  if (compatiblePool.includes(requested)) {
    return requested;
  }

  if (compatiblePool.length > 0) {
    return choose(compatiblePool, random);
  }

  if (selectedPool.includes(requested)) {
    return requested;
  }

  if (selectedPool.length > 0) {
    return choose(selectedPool, random);
  }

  const fallback = allRhythms.filter((rhythm) =>
    ['block_whole', 'halves', 'quarters', 'charleston'].includes(rhythm),
  );

  return fallback.length > 0 ? choose(fallback, random) : 'block_whole';
}

function progressionScaleFamilyIds(progression: ProgressionDefinition): ScaleFamilyId[] {
  return unique(
    progression.steps.flatMap((step) => [
      ...step.recommendedScaleIds.map(scaleFamilyForScaleId),
      ...step.colorScaleIds.map(scaleFamilyForScaleId),
    ]),
  );
}

function progressionMatchesFamilies(
  progression: ProgressionDefinition,
  enabledScaleFamilyIds: ScaleFamilyId[],
  enabledProgressionFamilyTags: ProgressionFamilyTag[],
): boolean {
  const scaleFamilyMatch = enabledScaleFamilyIds.length > 0
    && progressionScaleFamilyIds(progression).some((familyId) => enabledScaleFamilyIds.includes(familyId));
  const progressionFamilyMatch = enabledProgressionFamilyTags.length > 0
    && progression.tags.families.some((family) => enabledProgressionFamilyTags.includes(family));

  return scaleFamilyMatch && progressionFamilyMatch;
}

function progressionsForContentBlocks(blockIds: ExerciseConfig['enabledContentBlockIds']): ProgressionDefinition[] {
  if (blockIds.length === 0) {
    return [];
  }

  const ids = unique(blockIds.flatMap((blockId) => getContentBlock(blockId)?.progressionIds ?? []));
  const library = progressionLookup(PROGRESSION_LIBRARY);
  return ids.flatMap(id => library.get(id) ?? []);
}

function queryProgressions(config: ExerciseConfig): ProgressionDefinition[] {
  return progressionsForContentBlocks(config.enabledContentBlockIds).filter((progression) => progressionMatchesFamilies(
    progression,
    config.enabledScaleFamilyIds,
    config.enabledProgressionFamilyTags,
  ));
}

function playableProgressions(config: ExerciseConfig): ProgressionDefinition[] {
  const baseProgressions = queryProgressions(config);
  const activeVoicings = new Set(activeVoicingPool(config, baseProgressions));

  const skipped = skippedToday(config);
  const playable = baseProgressions.filter(progression =>
    !config.excludedProgressionIds?.includes(progression.id)
    && !skipped.includes(progression.id)
    && progressionSupportsVoicingPool(progression, activeVoicings),
  );
  const byId = progressionLookup(playable);
  return inPracticeOrder([...byId.keys()], config.practiceOrder?.progressions).map(id => byId.get(id)!);
}

export function matchingProgressionIds(config: ExerciseConfig): string[] {
  return queryProgressions(config).map((progression) => progression.id);
}

export function playableProgressionIds(config: ExerciseConfig, progress: ProgressState): string[] {
  void progress;
  return playableProgressions(config).map((progression) => progression.id);
}

export function countMatchingProgressions(config: ExerciseConfig): number {
  return matchingProgressionIds(config).length;
}

export function availableVoicingFamiliesForConfig(config: ExerciseConfig): VoicingFamily[] {
  return availableVoicingPool(queryProgressions(config));
}

export function activeVoicingFamiliesForPractice(progress: ProgressState): VoicingFamily[] {
  return activeVoicingPool(
    progress.exerciseConfig,
    queryProgressions(progress.exerciseConfig),
  );
}

function weakestRomanForProgress(progress: ProgressState): string | null {
  const weakNode = Object.entries(progress.nodeMastery)
    .filter(([, stat]) => stat.attempts > 1)
    .sort((a, b) => a[1].accuracyEwma - b[1].accuracyEwma)[0];

  return weakNode ? parseRomanFromTokenId(weakNode[0]) : null;
}

function weakestTransitionRomans(progress: ProgressState): { fromRoman: string; toRoman: string } | null {
  const weakestEdge = Object.entries(progress.edgeMastery)
    .sort((a, b) => a[1].accuracyEwma - b[1].accuracyEwma)[0];

  if (!weakestEdge) {
    return null;
  }

  const [fromTokenId, toTokenId] = weakestEdge[0].split('->');
  const fromRoman = parseRomanFromTokenId(fromTokenId);
  const toRoman = parseRomanFromTokenId(toTokenId);

  return fromRoman && toRoman ? { fromRoman, toRoman } : null;
}

function chooseFlashcardTonic(
  roots: string[],
  previousPhrase: Phrase | null | undefined,
  tonicOverride: string | undefined,
  improvementTarget: ImprovementTarget | null,
  chainMovement: number,
  mixedRecall: boolean,
  random: () => number,
): string {
  if (tonicOverride) {
    return tonicOverride;
  }

  if (roots.length === 0) {
    return 'C';
  }

  if (previousPhrase && roots.length > 1) {
    const chainedTonic = chooseChainedTonic(roots, previousPhrase.tonic, chainMovement, random);

    if (mixedRecall) {
      if (!improvementTarget?.tonic || !roots.includes(improvementTarget.tonic)) {
        return chainedTonic;
      }

      const movement = clampUnit(chainMovement / 100);
      return chooseWeighted([
        {
          value: chainedTonic,
          weight: 1.6 + (movement * 2.8),
        },
        {
          value: improvementTarget.tonic,
          weight: 1.9 - (movement * 1.4),
        },
      ], random);
    }

    if (!improvementTarget?.tonic || !roots.includes(improvementTarget.tonic)) {
      return chainedTonic;
    }
  }

  if (improvementTarget?.tonic && roots.includes(improvementTarget.tonic)) {
    return improvementTarget.tonic;
  }

  return choose(roots, random);
}

function pickFlashcardStepIndex(
  progression: ProgressionDefinition,
  progress: ProgressState,
  flowMode: ExerciseConfig['flashcardFlowMode'],
  random: () => number,
): number {
  if (progression.steps.length <= 1) {
    return 0;
  }

  const weakRoman = weakestRomanForProgress(progress);
  if (weakRoman && flowMode !== 'random') {
    const weakIndices = progression.steps
      .map((step, index) => ({ roman: step.roman, index }))
      .filter((item) => item.roman === weakRoman)
      .map((item) => item.index);
    if (weakIndices.length > 0) {
      return choose(weakIndices, random);
    }
  }

  const weakTransition = weakestTransitionRomans(progress);
  if (weakTransition && flowMode !== 'random') {
    for (let index = 0; index < progression.steps.length - 1; index += 1) {
      const fromStep = progression.steps[index];
      const toStep = progression.steps[index + 1];
      if (fromStep.roman === weakTransition.fromRoman && toStep.roman === weakTransition.toRoman) {
        return random() < 0.5 ? index : index + 1;
      }
    }
  }

  return Math.floor(random() * progression.steps.length);
}

function selectFlashcardDisplayVoicing(
  progression: ProgressionDefinition,
  activeVoicings: Set<VoicingFamily>,
  voicingFamilyOverride: VoicingFamily | undefined,
): VoicingFamily {
  const available = progressionVoicingPool(progression, activeVoicings);
  if (available.length === 0) {
    return progression.allowedVoicings[0];
  }

  if (available.includes('closed_7th')) {
    return 'closed_7th';
  }

  if (voicingFamilyOverride && available.includes(voicingFamilyOverride)) {
    return voicingFamilyOverride;
  }

  return FLASHCARD_DISPLAY_VOICING_PRIORITY.find((voicing) => available.includes(voicing)) ?? available[0];
}

export function generatePhrase({
  config,
  progress,
  tempo,
  previousPhrase,
  random = Math.random,
  midiRange,
  focusOverride,
  tonicOverride,
  progressionOverrideId,
  voicingFamilyOverride,
}: GeneratePhraseInput): Phrase {
  if (isFlashcardMode(config)) {
    return generateFlashcardPhrase({
      config,
      progress,
      tempo,
      previousPhrase,
      random,
      midiRange,
      focusOverride,
      tonicOverride,
      progressionOverrideId,
      voicingFamilyOverride,
    });
  }

  const baseProgressions = playableProgressions(config);
  const activeVoicings = new Set(activeVoicingPool(config, baseProgressions));
  const progressions = baseProgressions.filter((progression) =>
    progressionSupportsVoicingPool(progression, activeVoicings),
  );
  if (progressions.length === 0) {
    throw new Error('No progressions match the current practice filter.');
  }

  const configuredLaneRoots = resolveIncludedKeyRootsForLane(config.keySet, config.includedKeyRoots, config.lane);
  if (configuredLaneRoots.length === 0 && !tonicOverride) {
    throw new Error('No keys are included in the current key set.');
  }

  const focus = focusOverride ?? choosePhraseFocus({
    progress,
    difficulty: 1,
    random,
  });

  const chainSource = (isChainedImprovisation(config) || isGuidedChaining(config))
    ? previousPhrase
    : null;
  const improvementTarget = isImprovementFlow(config)
    ? pickImprovementTarget(
      progressions,
      progress,
      configuredLaneRoots,
      activeVoicings,
      config.chainMovement,
      random,
    )
    : null;
  const preferredProgression = (progressionOverrideId
    ? progressions.find((progression) => progression.id === progressionOverrideId) ?? null
    : null)
    ?? pickChainedProgression(progressions, chainSource, config.chainMovement, random)
    ?? improvementTarget?.progression
    ?? (isRandomFlow(config) ? choose(progressions, random) : pickProgressionForFocus(progressions, focus, progress, random));
  const selectionPool = chainSource ? chainedSelectionPool(progressions, chainSource) : progressions;
  const progression = progressionOverrideId
    ? (progressions.find((candidate) => candidate.id === progressionOverrideId)
      ?? preferredProgression)
    : pickProgressionWithNovelty(
      selectionPool,
      progressions,
      preferredProgression,
      recentProgressionIds(progressions, progress, previousPhrase),
      config.chainMovement,
      random,
    );

  if (!progression) {
    throw new Error('The requested progression is not available for the current practice filter.');
  }
  const lane = progression.lane;
  const roots = resolveIncludedKeyRootsForLane(config.keySet, config.includedKeyRoots, lane);
  if (roots.length === 0 && !tonicOverride) {
    throw new Error('No keys are included for the selected progression lane.');
  }
  const tonic = (tonicOverride && roots.includes(tonicOverride) ? tonicOverride : undefined)
    ?? (chainSource
      ? chooseChainedTonic(roots, chainSource.tonic, config.chainMovement, random)
      : null)
    ?? (improvementTarget && roots.includes(improvementTarget.tonic)
      ? improvementTarget.tonic
      : null)
    ?? (roots.length > 0 ? choose(roots, random) : 'C');
  const previousPhraseLastEvent = chainSource ? chainSource.events[chainSource.events.length - 1] : null;
  const previousPhraseLastToken = previousPhraseLastEvent
    ? chainSource?.tokensById[previousPhraseLastEvent.chordTokenId]
    : null;
  const progressionVoicings = progressionVoicingPool(progression, activeVoicings);
  const carryForwardVoicingFamily = previousPhraseLastToken
    && activeVoicings.has(previousPhraseLastToken.voicingFamily)
    && progressionVoicings.includes(previousPhraseLastToken.voicingFamily)
    ? previousPhraseLastToken.voicingFamily
    : null;
  const voicingFamily = carryForwardVoicingFamily
    ?? (voicingFamilyOverride
      && activeVoicings.has(voicingFamilyOverride)
      && progressionVoicings.includes(voicingFamilyOverride)
      ? voicingFamilyOverride
      : null)
    ?? (improvementTarget
      && progressionVoicings.includes(improvementTarget.voicingFamily)
      && activeVoicings.has(improvementTarget.voicingFamily)
      ? improvementTarget.voicingFamily
      : null)
    ?? selectVoicing(config, progression, focus, random);

  const tokensById: Phrase['tokensById'] = {};
  const events: Phrase['events'] = [];
  const effectiveMidiRange = midiRange ?? {
    min: progress.settings.registerMin,
    max: progress.settings.registerMax,
  };
  const preferredCenterMidi = preferredCenterForClef(
    progress.settings.staffClef,
    effectiveMidiRange,
  );

  let previousMidiVoicing: number[] | undefined = carryForwardVoicingFamily
    ? previousPhraseLastToken?.midiVoicing
    : undefined;
  let carryoverIntoNextBar = 0;

  progression.steps.forEach((step, index) => {
    const token = buildChordToken({
      tonic,
      lane,
      roman: step.roman,
      voicingFamily,
      midiRange: effectiveMidiRange,
      prevVoicing: previousMidiVoicing,
      maxVoiceMotionSemitones: progression.maxVoiceMotionSemitones,
      preferredCenterMidi,
    });

    tokensById[token.id] = token;
    previousMidiVoicing = token.midiVoicing;

    const rhythmCellId = selectRhythm(
      config.rhythm,
      progression.rhythmPlan[index % progression.rhythmPlan.length],
      carryoverIntoNextBar,
      random,
    );
    const bar = index + 1;

    const rhythmCell = RHYTHM_CELLS[rhythmCellId];
    const rhythmSpan = Math.max(...rhythmCell.hits.map((hit) => hit.offsetBeats + hit.durationBeats));
    carryoverIntoNextBar = Math.max(0, rhythmSpan - 4);

    rhythmCell.hits.forEach((hit, hitIndex) => {
      events.push({
        id: `${progression.id}:event:${index + 1}:${hitIndex + 1}`,
        chordTokenId: token.id,
        progressionStepIndex: index,
        bar,
        beat: hit.offsetBeats + 1,
        durationBeats: hit.durationBeats,
        rhythmCellId,
      });
    });
  });

  return {
    id: `phrase:${config.mode}:${lane}:${modeFlowId(config)}:${progression.id}:${tonic}:${voicingFamily}:${Date.now().toString(36)}`,
    lane,
    tonic,
    tempo,
    timeSignature: '4/4',
    events,
    tokensById,
    progressionId: progression.id,
    progression,
    ...selectionDetails(progression, preferredProgression, progressionOverrideId, isRandomFlow(config), chainSource, improvementTarget),
    focusType: focus,
  };
}

function generateFlashcardPhrase({
  config,
  progress,
  tempo,
  previousPhrase,
  random = Math.random,
  midiRange,
  focusOverride,
  tonicOverride,
  progressionOverrideId,
  voicingFamilyOverride,
}: GeneratePhraseInput): Phrase {
  const progressions = playableProgressions(config);
  const activeVoicings = new Set(activeVoicingPool(config, progressions));
  if (progressions.length === 0) {
    throw new Error('No progressions match the current practice filter.');
  }

  const configuredLaneRoots = resolveIncludedKeyRootsForLane(config.keySet, config.includedKeyRoots, config.lane);
  if (configuredLaneRoots.length === 0 && !tonicOverride) {
    throw new Error('No keys are included in the current key set.');
  }

  const focus = focusOverride ?? choosePhraseFocus({
    progress,
    difficulty: 1,
    random,
  });
  const chainSource = isFlashcardMixedRecallFlow(config) ? previousPhrase : null;
  const improvementTarget = (isFlashcardImprovementFlow(config) || isFlashcardMixedRecallFlow(config))
    ? pickImprovementTarget(
      progressions,
      progress,
      configuredLaneRoots,
      activeVoicings,
      config.chainMovement,
      random,
    )
    : null;

  const preferredProgression = progressionOverrideId
    ? progressions.find((progression) => progression.id === progressionOverrideId) ?? null
    : (isFlashcardRandomFlow(config)
      ? null
      : pickChainedProgression(progressions, chainSource, config.chainMovement, random)
        ?? improvementTarget?.progression
        ?? pickProgressionForFocus(progressions, focus, progress, random));
  const selectionPool = chainSource ? chainedSelectionPool(progressions, chainSource) : progressions;

  const progression = progressionOverrideId
    ? (progressions.find((candidate) => candidate.id === progressionOverrideId) ?? preferredProgression)
    : pickProgressionWithNovelty(
      selectionPool,
      progressions,
      preferredProgression ?? choose(progressions, random),
      recentProgressionIds(progressions, progress, previousPhrase),
      config.chainMovement,
      random,
    );

  if (!progression) {
    throw new Error('The requested progression is not available for the current practice filter.');
  }

  const roots = resolveIncludedKeyRootsForLane(config.keySet, config.includedKeyRoots, progression.lane);
  if (roots.length === 0 && !tonicOverride) {
    throw new Error('No keys are included for the selected flashcard lane.');
  }
  const tonic = chooseFlashcardTonic(
    roots,
    previousPhrase,
    tonicOverride && roots.includes(tonicOverride) ? tonicOverride : undefined,
    improvementTarget,
    config.chainMovement,
    isFlashcardMixedRecallFlow(config),
    random,
  );
  const stepIndex = pickFlashcardStepIndex(
    progression,
    progress,
    config.flashcardFlowMode,
    random,
  );
  const step = progression.steps[stepIndex];
  const voicingFamily = selectFlashcardDisplayVoicing(
    progression,
    activeVoicings,
    voicingFamilyOverride,
  );
  const effectiveMidiRange = midiRange ?? {
    min: progress.settings.registerMin,
    max: progress.settings.registerMax,
  };
  const preferredCenterMidi = preferredCenterForClef(
    progress.settings.staffClef,
    effectiveMidiRange,
  );
  const token = buildChordToken({
    tonic,
    lane: progression.lane,
    roman: step.roman,
    voicingFamily,
    midiRange: effectiveMidiRange,
    maxVoiceMotionSemitones: progression.maxVoiceMotionSemitones,
    preferredCenterMidi,
  });

  return {
    id: `phrase:${config.mode}:${progression.lane}:${modeFlowId(config)}:${progression.id}:${tonic}:${voicingFamily}:${Date.now().toString(36)}`,
    lane: progression.lane,
    tonic,
    tempo,
    timeSignature: '4/4',
    events: [{
      id: `${progression.id}:flashcard:${stepIndex + 1}`,
      chordTokenId: token.id,
      progressionStepIndex: stepIndex,
      bar: 1,
      beat: 1,
      durationBeats: 4,
      rhythmCellId: 'block_whole',
    }],
    tokensById: {
      [token.id]: token,
    },
    progressionId: progression.id,
    progression,
    ...selectionDetails(progression, preferredProgression, progressionOverrideId, isFlashcardRandomFlow(config), chainSource, improvementTarget),
    focusType: focus,
  };
}

export interface PotentialPhraseVariant {
  progression: ProgressionDefinition;
  tonic: string;
  voicingFamily: VoicingFamily;
}

export function listPotentialPhraseVariants(progress: ProgressState): PotentialPhraseVariant[] {
  const progressions = playableProgressions(progress.exerciseConfig);
  const activeVoicings = new Set(activeVoicingPool(progress.exerciseConfig, progressions));
  if (progressions.length === 0) {
    return [];
  }

  const variants: PotentialPhraseVariant[] = [];

  progressions.forEach((progression) => {
    const voicings = progressionVoicingPool(progression, activeVoicings);
    const roots = resolveIncludedKeyRootsForLane(
      progress.exerciseConfig.keySet,
      progress.exerciseConfig.includedKeyRoots,
      progression.lane,
    );

    roots.forEach((tonic) => {
      voicings.forEach((voicingFamily) => {
        variants.push({
          progression,
          tonic,
          voicingFamily,
        });
      });
    });
  });

  return variants;
}

export function countPotentialProgressions(progress: ProgressState): number {
  return unique(listPotentialPhraseVariants(progress).map((variant) => variant.progression.id)).length;
}
