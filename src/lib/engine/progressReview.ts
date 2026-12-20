import { CONTENT_BLOCKS, SCALE_FAMILY_OPTIONS } from '../../content/curriculum';
import { PROGRESSION_LIBRARY } from '../../content/progressions';
import type { ChordToken, Phrase, ProgressionDefinition } from '../../types/music';
import type { ProgressState } from '../../types/progress';
import { buildChordToken } from '../theory/chordToken';
import { VOICING_FAMILIES_IN_ORDER } from '../voicingFamilies';
import { generatePhrase } from './phraseGenerator';

export type ReviewTarget = { progression: ProgressionDefinition } | { tokenIds: string[] };

function resolveToken(id: string) {
  const [lane, tonic, roman, family] = id.split(':');
  const progression = PROGRESSION_LIBRARY.find(item => item.lane === lane && item.steps.some(step => step.roman === roman));
  const step = progression?.steps.find(item => item.roman === roman);
  const voicingFamily = VOICING_FAMILIES_IN_ORDER.find(item => item === family);
  if (!progression || !step || !voicingFamily || !/^[A-G][b#]?$/.test(tonic)) return null;
  return { progression, step, tonic, voicingFamily };
}

export function reviewableTokens(key: string) {
  const ids = key.split(/-?>/);
  return ids.length <= 2 && ids.every(resolveToken) ? ids : null;
}

// A review uses the saved chord shapes, independent of today's filters. Its
// short id keeps isolated chords out of the full-progression mastery window.
export function progressReview(state: ProgressState, target: ReviewTarget): Phrase {
  const { registerMin: min, registerMax: max, tempo } = state.settings;
  if ('progression' in target) {
    const blocks = CONTENT_BLOCKS.filter(block => block.progressionIds.includes(target.progression.id)).map(b => b.id);
    const config = {
      ...state.exerciseConfig, mode: 'guided' as const, enabledContentBlockIds: blocks,
      enabledScaleFamilyIds: SCALE_FAMILY_OPTIONS.map(option => option.id),
      enabledProgressionFamilyTags: target.progression.tags.families,
      excludedProgressionIds: [], skipped: undefined, selectedVoicings: target.progression.allowedVoicings,
    };
    const phrase = generatePhrase({ config, progress: state, tempo, progressionOverrideId: target.progression.id });
    return { ...phrase, selection: 'progress' };
  }

  const parts = target.tokenIds.map(id => {
    const part = resolveToken(id);
    if (!part) throw new Error('Unknown practice chord');
    return part;
  });
  const { progression, tonic } = parts[0];
  const tokens: ChordToken[] = [];
  for (const part of parts) {
    tokens.push(buildChordToken({
      lane: part.progression.lane, tonic: part.tonic, roman: part.step.roman,
      voicingFamily: part.voicingFamily, midiRange: { min, max },
      prevVoicing: tokens.at(-1)?.midiVoicing, maxVoiceMotionSemitones: part.progression.maxVoiceMotionSemitones,
    }));
  }
  const id = tokens.length === 1 ? 'chord_review' : 'transition_review';
  return {
    id: 'review:' + Date.now().toString(36), lane: progression.lane, tonic, tempo,
    selection: 'progress', timeSignature: '4/4', focusType: tokens.length === 1 ? 'weak_node' : 'weak_transition',
    progressionId: id, progression: { ...progression, id, steps: parts.map(part => part.step) },
    events: tokens.map((token, i) => ({
      id: id + i, chordTokenId: token.id, progressionStepIndex: i, bar: i + 1,
      beat: 1, durationBeats: 4, rhythmCellId: 'block_whole',
    })),
    tokensById: Object.fromEntries(tokens.map(token => [token.id, token])),
  };
}
