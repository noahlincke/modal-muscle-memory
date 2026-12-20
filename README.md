# Modal Muscle Memory Trainer (MVP)

Local-first React + TypeScript web app for adaptive, phrase-based keyboard practice.

## MVP Features

- Web MIDI input (note on/off + sustain parsing)
- Phrase generation for three lanes:
  - `ionian`
  - `aeolian`
  - `ionian_aeolian_mixture`
- Voicing families:
  - `shell_137`
  - `closed_7th`
  - `inversion_1`
- Rhythmic cells:
  - `block_whole`
  - `quarters`
  - `charleston`
- Synchronized practice views:
  - notation strip (VexFlow)
  - keyboard visualization
  - interactive circle of fifths with chord tones and intervals
- Zero-keyboard practice flow:
  - phrase timing starts on first played chord
  - phrases auto-advance continuously after completion
  - no start/submit transport buttons during practice
- Chord-event evaluator (lenient + standard behavior)
- Node mastery + transition-edge mastery tracking
- Adaptive focus sampling (`weak_transition`, `weak_node`, `due_review`, `new_item`)
- Unlock logic based on last-20-attempt fluency thresholds
- Local persistence for settings, unlocks, mastery, attempts, and session history

## Practice sets

Tap the exercise, key, or curriculum name in the top bar to edit that list. Check items to include them, then drag the grips to set the order. With a keyboard, focus a grip, press Space, move with the arrow keys, and press Space again. **Done** saves the set; **Cancel** discards edits. **Deselect all** makes it easy to start over without saving an empty set. Tap a name to add it and play it immediately.

The exercise arrows (comma and period), key arrows (left and right), and block controls (underscore and plus) wrap through checked, playable items. Automatic practice chooses within the checked set rather than following the manual order. Progression and scale exclusions are remembered separately, even while a block is hidden. A key preset follows the current mode's key signature; checking individual keys makes a fixed custom set.

## Practice tools

- Open **Why this?** (the question mark on phones) to see why the exercise appeared, try a musical suggestion and tap a note on the wheel to hear the interval from the tonic.
- **Skip for today** pauses a progression or scale until the next local day. Tap the skipped exercise in the picker to bring it back sooner.
- **Settings → View progress** lets you start a Guided review of a progression, chord or transition. Finishing the review returns you to your previous mode and checked set.
- **Settings → Sound** controls the instrument, volume, tempo and optional metronome. MIDI note playback starts off with each keyboard connection. The [iPhone and iPad build](ipad/README.md) also detects local MIDI keyboards while in Touch mode.

## Stack

- React + TypeScript + Vite
- `tonal` for theory primitives
- native Web MIDI API
- Tone.js for metronome/count-in/reference playback
- VexFlow for notation
- Vitest for automated tests

## Run

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Test + Build

```bash
npm run test:run
npm run lint
npm run build
```

## Supabase Cloud Save

Set these env vars to enable passwordless email auth and remote progress sync:

```bash
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=...
```

`VITE_SUPABASE_ANON_KEY` is still accepted as a fallback, but the app now prefers the publishable key name to match the current Supabase dashboard.

Apply [supabase/schema.sql](supabase/schema.sql) in the Supabase SQL editor.

Without those variables, the app continues using browser storage only. See [native setup](ipad/README.md#optional-account-sync) for the offline build, the opt-in account build and the required Supabase email template.

**Save behavior.** Guests and each account have separate saves. Use **Settings → Account → Recover older practice…** if you practiced with a version that used one shared save. The app keeps that original intact. Confirm recovery to guest practice (visible to other guests on this device), or sign in and confirm the specific email address that should receive the practice. Dismissing the hint leaves recovery available. Use **Import guest practice…** separately to merge your own guest work with your account. Sign Out ends this device’s session and restores the guest view. It leaves a local account cache for the next sign-in. Clearing site or app storage removes local copies, including unsynced changes. It does not delete cloud records.

Sign-in requests go to Supabase. Signed-in clients sync exercise settings, practice sets, unlocks, mastery, up to 300 recent attempts and 120 sessions, including timestamps, scores and timing. Input mode, MIDI endpoint IDs, local note playback, battery state, raw MIDI messages and microphone audio are excluded from save data. The service can see normal connection metadata. Account data is protected by the database row policies, without end-to-end encryption.

Edits save locally first. Web Locks coordinate local updates across tabs when available. Browsers without Web Locks use a best-effort merge. Sync reads the latest account snapshot, merges and writes only against the version it read. A conflict triggers a fresh read. Reconnecting, returning to the app or pressing **Sync Now** retries. Same-field edits favor this device since its last sync. Older overlapping history outside the retained windows can only be approximated. Use matching builds on all devices. Older clients can still overwrite a row with an unconditional save.

### Email sign-in

Set the **Confirm signup** and **Magic Link** email bodies in Supabase Auth to [confirmation.html](supabase/templates/confirmation.html) and [magic_link.html](supabase/templates/magic_link.html). Allow the exact redirect `https://noah.lincke.org/mmm/`. Each email includes a single-use code for the app and a browser link. Use one of the two. For delivery beyond authorized team addresses, [configure custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) with a verified sender and test both flows. The free project can pause during inactivity. Check its status before diagnosing sign-in errors.

## Deployment

- `npm run build:mmm` builds the app for hosting at subpath `/mmm/`.
- `npm run build:deploy:mmm` runs the `/mmm/` build and writes SPA rewrite rules to `dist/.htaccess`.
- `scripts/deploy-mmm.sh` builds for `/mmm/` and rsyncs `dist/` to noah.lincke.org (`--no-build` to skip the build). Deployment requires a sync-enabled bundle, backs up the current release in `~/mmm-backups` on the host, retains old asset hashes for open tabs and publishes the HTML last.
- `npm run start:passenger` starts the included `app.cjs` server for Passenger-based Node hosting.

## Module Layout

```text
src/
  components/
    HomeScreen.tsx
    PracticeLayout.tsx
    NotationStrip.tsx
    PianoView.tsx
    CircleOfFifths.tsx
    FeedbackPanel.tsx
    ProgressScreen.tsx
  content/
    rhythmCells.ts
    packs/
      ionianStarter.ts
      aeolianStarter.ts
      mixedStarter.ts
      index.ts
  lib/
    midi/
      midiAccess.ts
      midiParser.ts
      chordCapture.ts
    theory/
      chordToken.ts
      progressionTemplates.ts
      voiceLeading.ts
      rhythmCells.ts
      roman.ts
      noteUtils.ts
    engine/
      phraseGenerator.ts
      evaluator.ts
      mastery.ts
      unlocks.ts
      scheduler.ts
    audio/
      metronome.ts
      previewPlayback.ts
    storage/
      progressStore.ts
  types/
    music.ts
    progress.ts
```

## Content Pack Extensibility + Data Safety

Content is isolated in `src/content/packs/*` and user state keys are token-id based (`lane:tonic:roman:voicing:inversion:v1`).

To add a new pack without disturbing user data:

1. Add a new pack module under `src/content/packs/`.
2. Register it in `src/content/packs/index.ts`.
3. Keep token-id stability for existing content.
4. If you need a new token identity rule, append a new version suffix in IDs rather than mutating existing IDs.

`progressStore.ts` merges persisted data with defaults and retains existing mastery maps/session history during schema-compatible updates.
