import { describe, expect, it } from 'vitest';
import {
  createDefaultProgressState,
  dismissLegacyRecovery,
  legacyProgress,
  legacyRecoveryState,
  loadProgressState,
  pushSession,
  saveProgressState,
  storedProgress,
} from './progressStore';

const LEGACY_KEY = 'modal-muscle-memory-progress';
const GUEST_KEY = LEGACY_KEY + ':guest';

describe('progressStore', () => {
  it('isolates earlier shared saves from guest and account storage without modifying the original', () => {
    const raw = JSON.stringify({ schemaVersion: 9, settings: { tempo: 119, volume: 0.8 } });
    localStorage.setItem(LEGACY_KEY, raw);
    expect(legacyRecoveryState()).toEqual({ hasLegacy: true, showRecovery: true });
    expect(storedProgress()).toBeNull();
    expect(storedProgress('one')).toBeNull();
    expect(loadProgressState().settings.tempo).toBe(78);
    expect(loadProgressState('one').settings.tempo).toBe(78);
    const fresh = createDefaultProgressState();
    fresh.settings.tempo = 126;
    saveProgressState(fresh);
    saveProgressState(fresh, 'one');
    expect(JSON.parse(localStorage.getItem(GUEST_KEY)!).settings.tempo).toBe(126);
    dismissLegacyRecovery();
    expect(legacyRecoveryState()).toEqual({ hasLegacy: true, showRecovery: false });
    expect(legacyProgress()?.settings).toMatchObject({ tempo: 119, volume: 0.4 });
    expect(localStorage.getItem(LEGACY_KEY)).toBe(raw);
  });

  it('uses whole and half notes as the default rhythm filter', () => {
    const progress = createDefaultProgressState();

    expect(progress.exerciseConfig.rhythm).toEqual(['block_whole', 'halves']);
    expect(progress.exerciseConfig.flashcardFlowMode).toBe('mixed_recall');
    expect(progress.exerciseConfig.scaleFlowMode).toBe('mixed_recall');
    expect(progress.exerciseConfig.scalePracticeDirection).toBe('up_down');
    expect(progress.exerciseConfig.scaleOctaveSpan).toBe(1);
    expect(progress.settings.inputMode).toBe('touch');
    expect(progress.settings.playInputNotes).toBe(true);
    expect(progress.settings.instrument).toBe('upright');
    expect(progress.settings.volume).toBe(0.4);
    expect(progress.settings.metronomeVolume).toBe(0.15);
    expect(progress.settings.metronomeEnabled).toBe(false);
  });

  it('normalizes and clamps the sound settings', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        settings: {
          instrument: 'epiano',
          volume: 1.7,
          metronomeVolume: -3,
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.settings.instrument).toBe('epiano');
    expect(loaded.settings.volume).toBe(1);
    expect(loaded.settings.metronomeVolume).toBe(0);

    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        settings: {
          instrument: 'harpsichord',
          volume: 'loud',
        },
      }),
    );

    const fallback = loadProgressState();

    expect(fallback.settings.instrument).toBe('upright');
    expect(fallback.settings.volume).toBe(0.4);
  });

  it('migrates a saved qwerty preference to the explicit qwerty input mode', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        settings: {
          inputModePreference: 'qwerty',
          enableComputerKeyboardAudio: false,
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.settings.inputMode).toBe('qwerty');
    expect(loaded.settings.playInputNotes).toBe(false);
    const storedSettings = loaded.settings as unknown as Record<string, unknown>;
    expect(storedSettings.enableComputerKeyboardAudio).toBeUndefined();
    expect(storedSettings.enableReferencePlayback).toBeUndefined();
    expect(storedSettings.inputModePreference).toBeUndefined();
  });

  it('migrates the auto preference to touch input mode', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        settings: {
          inputModePreference: 'auto',
          enableComputerKeyboardAudio: true,
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.settings.inputMode).toBe('touch');
    expect(loaded.settings.playInputNotes).toBe(true);
  });

  it('defaults treble register settings to the higher right-hand range', () => {
    const progress = createDefaultProgressState();

    expect(progress.settings.staffClef).toBe('treble');
    expect(progress.settings.registerMin).toBe(60);
    expect(progress.settings.registerMax).toBe(84);
    expect(progress.settings.inputMode).toBe('touch');
  });

  it('defaults missing saved rhythm settings to whole and half notes', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.rhythm).toEqual(['block_whole', 'halves']);
  });

  it('re-aligns saved register settings to the active clef defaults on load', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        settings: {
          staffClef: 'treble',
          registerMin: 48,
          registerMax: 72,
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.settings.staffClef).toBe('treble');
    expect(loaded.settings.registerMin).toBe(60);
    expect(loaded.settings.registerMax).toBe(84);
  });

  it('persists and reloads progress', () => {
    const progress = createDefaultProgressState();
    progress.exerciseConfig.lane = 'aeolian';
    progress.exerciseConfig.curriculumPresetId = 'minor_foundations';
    progress.exerciseConfig.mode = 'improvisation';
    progress.exerciseConfig.guidedFlowMode = 'musical_chaining';
    progress.exerciseConfig.improvisationProgressionMode = 'chained';
    progress.exerciseConfig.scaleFlowMode = 'targeting_improvement';
    progress.exerciseConfig.scalePracticeDirection = 'descending';
    progress.exerciseConfig.scaleOctaveSpan = 2;
    progress.exerciseConfig.improvisationAdvanceMode = 'footpedal_release';
    progress.exerciseConfig.chainMovement = 72;
    progress.settings.playInputNotes = false;
    progress.settings.inputMode = 'qwerty';
    progress.settings.practiceTrackingMode = 'play';
    progress.nodeMastery['ionian:C:Imaj7:shell_137:0:v1'] = {
      attempts: 4,
      successes: 3,
      accuracyEwma: 0.81,
      latencyEwmaMs: 720,
      lastSeenAt: new Date().toISOString(),
      intervalBucket: 2,
    };

    saveProgressState(progress);
    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.lane).toBe('aeolian');
    expect(loaded.exerciseConfig.curriculumPresetId).toBe('minor_foundations');
    expect(loaded.exerciseConfig.guidedFlowMode).toBe('musical_chaining');
    expect(loaded.exerciseConfig.improvisationProgressionMode).toBe('chained');
    expect(loaded.exerciseConfig.scaleFlowMode).toBe('targeting_improvement');
    expect(loaded.exerciseConfig.scalePracticeDirection).toBe('descending');
    expect(loaded.exerciseConfig.scaleOctaveSpan).toBe(2);
    expect(loaded.exerciseConfig.improvisationAdvanceMode).toBe('footpedal_release');
    expect(loaded.exerciseConfig.chainMovement).toBe(72);
    expect(loaded.exerciseConfig.voicingPracticeMode).toBe('auto');
    expect(loaded.exerciseConfig.selectedVoicings).toEqual([]);
    expect(loaded.settings.scaleGuideLabelMode).toBe('degrees');
    expect(loaded.settings.playInputNotes).toBe(false);
    expect(loaded.settings.inputMode).toBe('qwerty');
    expect(loaded.settings.practiceTrackingMode).toBe('play');
    expect(loaded.nodeMastery['ionian:C:Imaj7:shell_137:0:v1']).toBeDefined();
  });

  it('merges unlock defaults and keeps existing mastery data', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          rhythm: ['all'],
          guidedFlowMode: 'musical_chaining',
          improvisationProgressionMode: 'chained',
          scaleFlowMode: 'random',
          scalePracticeDirection: 'ascending',
          scaleOctaveSpan: 2,
          improvisationAdvanceMode: 'footpedal_release',
          chainMovement: 180,
        },
        unlocksByLane: {
          ionian: {
            roots: ['C'],
            modes: ['ionian'],
            voicings: ['shell_137'],
            rhythms: ['block_whole'],
            borrowedDepth: 0,
            unlockedPackIds: [],
          },
        },
        nodeMastery: {
          'ionian:C:Imaj7:shell_137:0:v1': {
            attempts: 8,
            successes: 7,
            accuracyEwma: 0.88,
            latencyEwmaMs: 640,
            lastSeenAt: new Date().toISOString(),
            intervalBucket: 3,
          },
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.unlocksByLane.ionian.unlockedPackIds.length).toBeGreaterThan(0);
    expect(loaded.unlocksByLane.ionian.voicings).toEqual(['guide_tone_37', 'guide_tone_73', 'shell_137', 'closed_7th']);
    expect(loaded.exerciseConfig.curriculumPresetId).toBe('major_foundations');
    expect(loaded.exerciseConfig.guidedFlowMode).toBe('musical_chaining');
    expect(loaded.exerciseConfig.improvisationProgressionMode).toBe('chained');
    expect(loaded.exerciseConfig.scaleFlowMode).toBe('random');
    expect(loaded.exerciseConfig.scalePracticeDirection).toBe('ascending');
    expect(loaded.exerciseConfig.scaleOctaveSpan).toBe(2);
    expect(loaded.exerciseConfig.improvisationAdvanceMode).toBe('footpedal_release');
    expect(loaded.exerciseConfig.chainMovement).toBe(100);
    expect(loaded.exerciseConfig.voicingPracticeMode).toBe('auto');
    expect(loaded.exerciseConfig.selectedVoicings).toEqual([]);
    expect(loaded.settings.scaleGuideLabelMode).toBe('degrees');
    expect(loaded.settings.playInputNotes).toBe(true);
    expect(loaded.settings.practiceTrackingMode).toBe('test');
    expect(loaded.nodeMastery['ionian:C:Imaj7:shell_137:0:v1'].attempts).toBe(8);
  });

  it('infers a curriculum preset from a saved legacy lane selection', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          lane: 'ionian_aeolian_mixture',
          rhythm: ['all'],
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.curriculumPresetId).toBe('mixture_foundations');
    expect(loaded.exerciseConfig.lane).toBe('ionian_aeolian_mixture');
  });

  it('normalizes invalid saved filter ids back to the preset defaults', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          enabledContentBlockIds: ['not_a_block'],
          enabledScaleFamilyIds: ['not_a_scale_family'],
          enabledProgressionFamilyTags: ['not_a_progression_family'],
          keySet: 'not_a_key_set',
          rhythm: ['all'],
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.enabledContentBlockIds).toEqual(['major_foundations']);
    expect(loaded.exerciseConfig.enabledScaleFamilyIds).toEqual(['diatonic_modes', 'pentatonic_blues']);
    expect(loaded.exerciseConfig.enabledProgressionFamilyTags).toEqual([
      'scalar',
      'cadence',
      'turnaround',
      'circle_motion',
      'predominant',
    ]);
    expect(loaded.exerciseConfig.keySet).toBe('max_2_accidentals');
    expect(loaded.exerciseConfig.includedKeyRoots).toEqual(['C', 'G', 'F', 'D', 'Bb']);
  });

  it('normalizes invalid saved scale practice settings back to scaffold defaults', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          scaleFlowMode: 'not_a_flow',
          scalePracticeDirection: 'sideways',
          scaleOctaveSpan: 9,
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.scaleFlowMode).toBe('mixed_recall');
    expect(loaded.exerciseConfig.scalePracticeDirection).toBe('up_down');
    expect(loaded.exerciseConfig.scaleOctaveSpan).toBe(1);
  });

  it('preserves intentionally empty filter groups on reload', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          enabledContentBlockIds: [],
          enabledScaleFamilyIds: [],
          enabledProgressionFamilyTags: [],
          keySet: 'max_2_accidentals',
          rhythm: ['all'],
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.enabledContentBlockIds).toEqual([]);
    expect(loaded.exerciseConfig.enabledScaleFamilyIds).toEqual([]);
    expect(loaded.exerciseConfig.enabledProgressionFamilyTags).toEqual([]);
  });

  it('preserves a custom included key set on reload', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          keySet: 'custom',
          includedKeyRoots: ['Bb', 'C', 'Bb', 'not_a_key'],
          rhythm: ['all'],
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.keySet).toBe('custom');
    expect(loaded.exerciseConfig.includedKeyRoots).toEqual(['C', 'Bb']);
  });

  it('normalizes fully selected rhythm specifics back to all', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          rhythm: [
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
          ],
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.rhythm).toEqual(['all']);
  });

  it('drops invalid saved voicing ids and custom selections', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'guided',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          rhythm: ['all'],
          voicingPracticeMode: 'custom',
          selectedVoicings: ['shell_137', 'not_a_voicing', 'guide_tone_37', 'rootless_379', 'six_nine'],
        },
        unlocksByLane: {
          ionian: {
            roots: ['C'],
            modes: ['ionian'],
            voicings: ['shell_137', 'not_a_voicing'],
            rhythms: ['block_whole'],
            borrowedDepth: 0,
            unlockedPackIds: [],
          },
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.unlocksByLane.ionian.voicings).toEqual(['guide_tone_37', 'guide_tone_73', 'shell_137', 'closed_7th']);
    expect(loaded.exerciseConfig.selectedVoicings).toEqual(['guide_tone_37', 'shell_137', 'rootless_379', 'six_nine']);
  });

  it('normalizes saved flashcard mode and flow values', () => {
    window.localStorage.setItem(
      GUEST_KEY,
      JSON.stringify({
        exerciseConfig: {
          mode: 'chord_flashcards',
          curriculumPresetId: 'major_foundations',
          lane: 'ionian',
          flashcardFlowMode: 'targeting_improvement',
          selectedVoicings: ['closed_7th', 'inversion_1', 'inversion_2'],
        },
      }),
    );

    const loaded = loadProgressState();

    expect(loaded.exerciseConfig.mode).toBe('chord_flashcards');
    expect(loaded.exerciseConfig.flashcardFlowMode).toBe('targeting_improvement');
    expect(loaded.exerciseConfig.selectedVoicings).toEqual(['closed_7th', 'inversion_1', 'inversion_2']);
  });

  it('merges adjacent phrase completions into a single practice block', () => {
    const progress = createDefaultProgressState();

    const afterFirst = pushSession(progress, {
      id: 'session-a',
      mode: 'guided',
      curriculumPresetId: 'major_foundations',
      lane: 'ionian',
      startedAt: new Date('2026-03-21T10:00:00.000Z').toISOString(),
      endedAt: new Date('2026-03-21T10:02:00.000Z').toISOString(),
      phraseIds: ['phrase:guided:ionian:targeting_improvement:ionian_scalar_up:C:shell_137:a'],
      accuracy: 0.84,
      medianTransitionLatencyMs: 520,
    });

    const afterSecond = pushSession(afterFirst, {
      id: 'session-b',
      mode: 'guided',
      curriculumPresetId: 'major_foundations',
      lane: 'ionian',
      startedAt: new Date('2026-03-21T10:05:00.000Z').toISOString(),
      endedAt: new Date('2026-03-21T10:08:00.000Z').toISOString(),
      phraseIds: ['phrase:guided:ionian:targeting_improvement:ionian_turnaround:C:shell_137:b'],
      accuracy: 0.94,
      medianTransitionLatencyMs: 430,
    });

    expect(afterSecond.sessionHistory).toHaveLength(1);
    expect(afterSecond.sessionHistory[0].phraseIds).toHaveLength(2);
    expect(afterSecond.sessionHistory[0].startedAt).toBe('2026-03-21T10:00:00.000Z');
    expect(afterSecond.sessionHistory[0].endedAt).toBe('2026-03-21T10:08:00.000Z');
    expect(afterSecond.sessionHistory[0].accuracy).toBeCloseTo(0.89, 5);
  });
});
