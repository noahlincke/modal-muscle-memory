import type { ProgressionDefinition } from '../types/music';

export function humanizeSnakeCase(value: string): string {
  return value
    .split('_')
    .map((word) => {
      if (word === 'up' || word === 'down') {
        return `${word[0].toUpperCase()}${word.slice(1)}`;
      }

      return word.length <= 2 ? word.toUpperCase() : `${word[0].toUpperCase()}${word.slice(1)}`;
    })
    .join(' ');
}

const names: Record<string, string> = {
  guide_tone_ii_v_i: 'Guide tones through ii–V–I',
  guide_tone_turnaround_cycle: 'Guide-tone turnaround',
  guide_tone_circle_fragment: 'Guide tones around the fifths',
  guide_tone_rootless_resolution: 'Rootless resolution',
  guide_tone_rootless_circle: 'Rootless fifths',
  ionian_scalar_up: 'Climbing the major scale',
  ionian_scalar_down: 'Descending the major scale',
  ionian_turnaround: 'Major turnaround',
  ionian_predominant: 'Preparing the dominant',
  ionian_circle_motion: 'Major circle of fifths',
  ionian_cadence_return: 'Major cadence',
  aeolian_b67_loop: 'Minor loop through ♭VII and ♭VI',
  aeolian_iv_bVII: 'Minor iv to ♭VII',
  aeolian_bVI_bIII: 'Minor lift from ♭VI to ♭III',
  aeolian_scalar_lane: 'Natural minor scale in chords',
  aeolian_minor_turn: 'Minor turnaround',
  aeolian_return_home: 'Returning to minor',
  parallel_minor_iv: 'Borrowing the minor iv',
  backdoor_bVII: 'Backdoor cadence through ♭VII',
  borrowed_minor_chain: 'Borrowed minor chords',
  ionian_to_borrowed_return: 'From major to minor and back',
  double_borrowed_then_home: 'Two borrowed chords, then home',
  mixed_cadence_return: 'Mixed-mode cadence',
  dorian_modal_pivot: 'Dorian pivot',
  dorian_chain_release: 'Dorian turnaround',
  lydian_bright_lift: 'The Lydian lift',
  mixolydian_dominant_vamp: 'Mixolydian vamp',
  phrygian_pedal_turn: 'Phrygian ♭II over a pedal',
  harmonic_minor_cadence: 'Harmonic minor cadence',
  melodic_minor_float: 'Melodic minor colors',
  locrian_natural_two_gate: 'Locrian with a natural 2',
  secondary_dominant_chain: 'Secondary dominants',
  lydian_dominant_resolve: 'Lydian dominant resolution',
  altered_backcycle: 'Backcycling with altered dominants',
  tritone_sub_cadence: 'Tritone substitution',
  phrygian_dominant_minor_gate: 'Phrygian dominant into minor',
  whole_tone_drift: 'Whole-tone colors',
  half_whole_dominant_cycle: 'Half–whole diminished dominants',
  whole_half_release: 'Whole–half diminished resolution',
};

export function progressionSubtitle(progressionId: string): string {
  return names[progressionId] ?? humanizeSnakeCase(progressionId);
}

export function musicalRoman(roman: string): string {
  return roman.replace(/^b/, '♭').replace(/^#/, '♯').replace(/7/g, '⁷');
}

export function progressionRomanSummary(progression: ProgressionDefinition): string {
  return progression.steps.map((step) => musicalRoman(step.roman)).join(' – ');
}
