import { describe, expect, it } from 'vitest';
import { PROGRESSION_LIBRARY } from '../../content/progressions';
import { skippedToday, skipExercise } from '../practiceSets';
import { createDefaultProgressState, normalizeProgressState } from '../storage/progressStore';
import { practiceExercises } from './practiceNavigation';
import { progressReview, reviewableTokens } from './progressReview';
import { generatePhrase } from './phraseGenerator';
import { listPlayableScaleTargets } from './scalePromptGenerator';

describe('daily skips', () => {
  it('keeps a skip out of automatic and manual choices until the next local day', () => {
    const state = createDefaultProgressState();
    const [id] = practiceExercises(state.exerciseConfig, state);
    state.exerciseConfig = skipExercise(state.exerciseConfig, id, true);
    const config = normalizeProgressState(state).exerciseConfig;
    expect(practiceExercises(config, state)).not.toContain(id);
    expect(generatePhrase({ config, progress: state, tempo: 90, progressionOverrideId: id }).progressionId).not.toBe(id);
    const next = new Date();
    next.setDate(next.getDate() + 1);
    expect(skippedToday(config, next)).toEqual([]);
    expect(practiceExercises(skipExercise(config, id, false), state)).toContain(id);
    expect(config.excludedProgressionIds).toEqual([]);
  });

  it('pauses scales without changing which items are checked', () => {
    const state = createDefaultProgressState();
    const config = { ...state.exerciseConfig, mode: 'scale' as const };
    const first = listPlayableScaleTargets(config)[0];
    const paused = skipExercise(config, first.scaleId, true);
    expect(listPlayableScaleTargets(paused).some(item => item.scaleId === first.scaleId)).toBe(false);
    expect(skipExercise(paused, first.scaleId, false).excludedScaleIds).toEqual(config.excludedScaleIds);
  });
});

describe('Progress practice shortcuts', () => {
  it('reviews every progression without adding anything to the saved set', () => {
    const state = createDefaultProgressState();
    const before = JSON.stringify(state.exerciseConfig);
    for (const progression of PROGRESSION_LIBRARY) {
      const review = progressReview(state, { progression });
      expect(review.progressionId).toBe(progression.id);
      expect(review.selection).toBe('progress');
    }
    expect(JSON.stringify(state.exerciseConfig)).toBe(before);
  });

  it('recreates the recorded key, shape and transition in isolation', () => {
    const ids = ['ionian:F:ii7:shell_137:0:v1', 'ionian:F:V7:shell_137:0:v1'];
    expect(reviewableTokens(ids.join('->'))).toEqual(ids);
    expect(reviewableTokens('old->format')).toBeNull();
    for (const tokenIds of [ids, ids.slice(0, 1)]) {
      const review = progressReview(createDefaultProgressState(), { tokenIds });
      expect(review.events.map(event => event.chordTokenId)).toEqual(tokenIds);
      expect(review.tonic).toBe('F');
      expect(review.id.startsWith('review:')).toBe(true);
    }
  });
});
