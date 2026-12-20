import { getContentBlock } from '../../content/curriculum';
import { CIRCLE_OF_FIFTHS_CLOCKWISE, resolveIncludedKeyRootsForLane, resolveIncludedKeyRootsForScale } from '../../content/keys';
import type { ContentBlockId, ModeLane, ScaleId } from '../../types/music';
import type { ExerciseConfig, ProgressState } from '../../types/progress';
import { inPracticeOrder } from '../practiceSets';
import { playableProgressionIds } from './phraseGenerator';
import { listPlayableScaleTargets } from './scalePromptGenerator';

export function practiceExercises(config: ExerciseConfig, progress: ProgressState): string[] {
  return config.mode === 'scale'
    ? [...new Set(listPlayableScaleTargets(config).map(target => target.scaleId))]
    : playableProgressionIds(config, progress);
}

export function practiceRoots(config: ExerciseConfig, lane?: ModeLane, scaleId?: ScaleId) {
  const roots = config.mode === 'scale' && scaleId
    ? resolveIncludedKeyRootsForScale(config.keySet, config.includedKeyRoots, scaleId)
    : resolveIncludedKeyRootsForLane(config.keySet, config.includedKeyRoots, lane ?? config.lane);
  const order = inPracticeOrder(CIRCLE_OF_FIFTHS_CLOCKWISE, config.practiceOrder?.keys);
  return order.filter(root => roots.includes(root));
}

export function practiceBlocks(config: ExerciseConfig, exercises: string[]) {
  return config.enabledContentBlockIds.flatMap(id => {
    const block = getContentBlock(id);
    if (!block) return [];
    const members: string[] = config.mode === 'scale' ? block.scaleModeScaleIds : block.progressionIds;
    const playable = exercises.filter(exercise => members.includes(exercise));
    return playable.length ? [{ id, exercises: playable }] : [];
  });
}

export function currentBlock(
  blocks: ReturnType<typeof practiceBlocks>,
  exercise?: string,
  preferred?: ContentBlockId,
) {
  const matches = blocks.filter(block => exercise && block.exercises.includes(exercise));
  return matches.find(block => block.id === preferred) ?? matches[0];
}
