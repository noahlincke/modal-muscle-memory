import { describe, expect, it } from 'vitest';
import { editPracticeSet, stepInSet } from '../practiceSets';
import { createDefaultProgressState, normalizeProgressState } from '../storage/progressStore';
import { generatePhrase, listPotentialPhraseVariants } from './phraseGenerator';
import { currentBlock, practiceBlocks, practiceExercises, practiceRoots } from './practiceNavigation';
import { generateScalePrompt, listPlayableScaleTargets } from './scalePromptGenerator';

describe('practice sets', () => {
  it('cycles through checked blocks and keys in saved order without resetting the other filters', () => {
    const progress = createDefaultProgressState();
    const keys = editPracticeSet(progress.exerciseConfig, 'keys', {
      order: ['D', 'C', 'G', 'Bb'], selected: ['G', 'D', 'Bb'],
    });
    progress.exerciseConfig = editPracticeSet(keys, 'blocks', {
      order: ['minor_foundations', 'guide_tone_foundations', 'major_foundations'],
      selected: ['major_foundations', 'minor_foundations'],
    });
    const saved = normalizeProgressState(progress);
    const config = saved.exerciseConfig;
    const roots = practiceRoots(config);
    expect(roots).toEqual(['D', 'G', 'Bb']);
    expect(stepInSet(roots, 'D', 'backward')).toBe('Bb');
    expect(stepInSet(roots, 'Bb', 'forward')).toBe('D');
    const blocks = practiceBlocks(config, practiceExercises(config, saved));
    expect(blocks.map(block => block.id)).toEqual(['minor_foundations', 'major_foundations']);
    expect(currentBlock(blocks, 'ionian_turnaround')?.id).toBe('major_foundations');
    expect(stepInSet(blocks.map(block => block.id), 'major_foundations', 'forward')).toBe('minor_foundations');
  });

  it.each(['guided', 'improvisation', 'chord_flashcards'] as const)('keeps %s generation inside the checked pool', mode => {
    const progress = createDefaultProgressState();
    const order = practiceExercises(progress.exerciseConfig, progress).reverse();
    const selected = [order[0], order[3]];
    const config = editPracticeSet({ ...progress.exerciseConfig, mode }, 'progressions', { order, selected });
    config.keySet = 'custom';
    config.includedKeyRoots = ['F'];
    progress.exerciseConfig = config;
    expect(practiceExercises(config, progress)).toEqual(selected);
    expect(stepInSet(selected, selected[0], 'forward')).toBe(selected[1]);
    expect(new Set(listPotentialPhraseVariants(progress).map(variant => variant.progression.id))).toEqual(new Set(selected));
    for (const random of [0, 0.5, 0.99]) {
      const phrase = generatePhrase({ config, progress, tempo: 80, tonicOverride: 'C', random: () => random });
      expect(selected).toContain(phrase.progressionId);
      expect(phrase.tonic).toBe('F');
    }
    expect(editPracticeSet(config, 'progressions', { order, selected: [] })).toBe(config);
    expect(practiceExercises(editPracticeSet(config, 'progressions', { order, selected: order }), progress)).toEqual(order);
  });

  it('does not restore a removed scale or key through a stale lock', () => {
    const progress = createDefaultProgressState();
    const config = editPracticeSet({ ...progress.exerciseConfig, mode: 'scale' }, 'blocks', {
      order: ['minor_foundations'], selected: ['minor_foundations'],
    });
    const scales = editPracticeSet(config, 'scales', {
      order: ['melodic_minor', 'aeolian', 'harmonic_minor'], selected: ['aeolian', 'melodic_minor'],
    });
    expect(practiceExercises(scales, progress)).toEqual(['melodic_minor', 'aeolian']);
    const prompt = generateScalePrompt({ config: scales, progress, scaleIdOverride: 'harmonic_minor', tonicOverride: 'C' });
    expect(listPlayableScaleTargets(scales)).toContainEqual({ scaleId: prompt.scaleId, tonic: prompt.tonic });
    expect(prompt.scaleId).not.toBe('harmonic_minor');
  });
});
