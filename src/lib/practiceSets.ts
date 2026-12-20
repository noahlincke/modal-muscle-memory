import { CONTENT_BLOCKS, CURRICULUM_PRESETS, deriveFamiliesForContentBlocks } from '../content/curriculum';
import { CIRCLE_OF_FIFTHS_CLOCKWISE } from '../content/keys';
import { PROGRESSION_LIBRARY } from '../content/progressions';
import { SCALE_LIBRARY } from '../content/scales';
import type { KeySetId } from '../types/music';
import type { ExerciseConfig, PracticeList } from '../types/progress';

export type PracticeOptions = Pick<ExerciseConfig, 'mode' | 'guidedFlowMode' | 'improvisationProgressionMode'
  | 'flashcardFlowMode' | 'scaleFlowMode' | 'chainMovement'>;

export interface PracticeSetEdit {
  order: string[];
  reordered?: boolean;
  selected: string[];
  jumpTo?: string;
  keySet?: KeySetId;
  options?: Partial<PracticeOptions>;
}

const catalog = {
  blocks: CONTENT_BLOCKS.map(block => block.id),
  keys: CIRCLE_OF_FIFTHS_CLOCKWISE,
  progressions: PROGRESSION_LIBRARY.map(progression => progression.id),
  scales: Object.values(SCALE_LIBRARY).map(scale => scale.id),
};

function knownIds<Id extends string>(ids: string[] | undefined, available: readonly Id[]): Id[] {
  if (!Array.isArray(ids)) return [];
  const valid = new Set<string>(available);
  return [...new Set(ids)].filter((id): id is Id => valid.has(id));
}

export function normalizePracticeSets(config?: ExerciseConfig) {
  const order = config?.practiceOrder;
  return {
    skipped: config?.skipped?.day === new Date().toDateString()
      ? { day: config.skipped.day, exercises: knownIds(config.skipped.exercises, [...catalog.progressions, ...catalog.scales]) }
      : undefined,
    practiceOrder: {
      blocks: knownIds(order?.blocks, catalog.blocks),
      keys: knownIds(order?.keys, catalog.keys),
      progressions: knownIds(order?.progressions, catalog.progressions),
      scales: knownIds(order?.scales, catalog.scales),
    },
    excludedProgressionIds: knownIds(config?.excludedProgressionIds, catalog.progressions),
    excludedScaleIds: knownIds(config?.excludedScaleIds, catalog.scales),
  };
}

export function skippedToday(config: ExerciseConfig, now = new Date()): string[] {
  return config.skipped?.day === now.toDateString() ? config.skipped.exercises : [];
}

export function skipExercise(config: ExerciseConfig, id: string, skip: boolean): ExerciseConfig {
  const exercises = skippedToday(config).filter(item => item !== id);
  if (skip) exercises.push(id);
  return { ...config, skipped: { day: new Date().toDateString(), exercises } };
}

export function inPracticeOrder<Id extends string>(ids: readonly Id[], order?: readonly string[]): Id[] {
  const remaining = new Set(ids);
  const ordered = order?.filter((id): id is Id => remaining.delete(id as Id)) ?? [];
  return [...ordered, ...remaining];
}

export function stepInSet<Id extends string>(ids: Id[], current: string | undefined, direction: 'forward' | 'backward') {
  if (!ids.length) return undefined;
  const index = ids.findIndex(id => id === current);
  if (index < 0) return direction === 'forward' ? ids[0] : ids[ids.length - 1];
  return ids[(index + (direction === 'forward' ? 1 : -1) + ids.length) % ids.length];
}

export function editPracticeSet(config: ExerciseConfig, list: PracticeList, edit: PracticeSetEdit): ExerciseConfig {
  const order = knownIds(edit.order, catalog[list]);
  const selected = order.filter(id => edit.selected.includes(id));
  if (!selected.length) return config;

  const previous = config.practiceOrder?.[list] ?? [];
  const pending = [...order];
  const merged = previous.map(id => order.includes(id) ? pending.shift()! : id);
  const next = edit.reordered === false ? config : {
    ...config, practiceOrder: { ...config.practiceOrder, [list]: [...merged, ...pending] },
  };
  if (list === 'keys') {
    return { ...next, keySet: edit.keySet ?? 'custom', includedKeyRoots: selected };
  }
  if (list === 'blocks') {
    const blocks = knownIds(selected, catalog.blocks);
    if (blocks.length === config.enabledContentBlockIds.length
      && blocks.every(id => config.enabledContentBlockIds.includes(id))) {
      return { ...next, enabledContentBlockIds: blocks };
    }
    const preset = CURRICULUM_PRESETS.find(item => item.enabledContentBlockIds.length === blocks.length
      && item.enabledContentBlockIds.every(id => blocks.includes(id)));
    return {
      ...next,
      curriculumPresetId: preset?.id ?? config.curriculumPresetId,
      lane: preset?.fallbackLane ?? config.lane,
      enabledContentBlockIds: blocks,
      ...deriveFamiliesForContentBlocks(blocks),
    };
  }
  const excluded = list === 'scales' ? config.excludedScaleIds : config.excludedProgressionIds;
  const unchecked = [
    ...(excluded ?? []).filter(id => !order.includes(id)),
    ...order.filter(id => !selected.includes(id)),
  ];
  return list === 'scales'
    ? { ...next, excludedScaleIds: knownIds(unchecked, catalog.scales) }
    : { ...next, excludedProgressionIds: unchecked };
}
