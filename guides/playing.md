# Playing Pianogami

[Open Pianogami](https://pianogami.com/) · [Go straight to Improv](https://pianogami.com/#improv)

## Choose an input

In **Practice**, open **Settings → Input**. In **Explore** or **Improv**, tap the input name in the top bar.

| Input | How to play |
| --- | --- |
| Touch | Click the on-screen keys or play with your fingers. On a phone, turn sideways for more keys. |
| Keys | Use your computer keyboard. Press **A**, **D** and **G** together for a C major chord. |
| MIDI | Connect a keyboard and select its input. The browser must support Web MIDI. The Apple apps use CoreMIDI. |
| Mic | Allow microphone access, then sing or play into the microphone. The app analyzes pitch on your device. |

If a MIDI keyboard has its own speakers, you can listen to those while Pianogami follows along. To hear the app’s instrument, turn on **Play MIDI through the app**. This switch starts off with each connection. In **Settings → Sound**, choose an instrument, adjust volume and tempo or turn on the metronome.

## Put together a practice set

Tap the current exercise, key or curriculum name in the top bar. Check the items you want to include. Drag the grips to reorder them, or focus a grip, press **Space**, move it with the arrow keys and press **Space** again.

**Done** saves the set. **Cancel** discards edits. To start over, choose **Deselect all** and pick at least one item. Tap a name to add it and start playing immediately.

The arrows follow the order of playable items and wrap at the ends. Automatic practice chooses from the checked items in its own order. A key preset follows the current mode’s key signature. Checking individual keys fixes your selection. Pianogami remembers your exclusions separately for scales and progressions, even while a curriculum block is hidden.

### Work on a difficult change

1. In **Guided** practice, play the first chord to start the clock. Use the play button to hear a reference.
2. Open **Why this?** (the question mark on phones) to see why the exercise appeared. Tap a note on the circle to hear the interval from the tonic.
3. In **Settings → View progress**, select a progression, chord or transition for a focused review. Finishing the review returns you to your previous mode and set.

**Skip for today** sets a progression or scale aside until the next local day. Tap it in the picker to bring it back sooner.

## Keyboard shortcuts

| In Practice | Previous | Next |
| --- | --- | --- |
| Exercise | `,` | `.` |
| Key | ← | → |
| Curriculum block | `_` | `+` |
| Practice mode | `-` | `=` |

With **Keys** selected, the white keys from C to the next C are **A S D F G H J K**. The black keys in that octave are **W E T Y U**. Release all notes, then press **Z** to go down an octave or **X** to go up.

## Record and export a take

Open [Improv](https://pianogami.com/#improv). Leave **Solo** selected to play on your own, or choose a backing track. **Guided** shows chord tones, **Shapes** follows the notes you play on the circle, and **Blank** hides the circle.

Choose **Record**, play on the on-screen keys or a MIDI keyboard, then choose **Stop**. Switch between **Sheet** and **Piano roll** to read your take. Use **Replay** to listen back or **Export MIDI** to save a `.mid` file with your notes and timing. The backing track and microphone audio are excluded.

## Saves and sync

**Guest practice** belongs to the browser profile and site where you played. If you practiced on [noah.lincke.org](https://noah.lincke.org/pianogami/), open that address in the same browser to find your local progress. [pianogami.com](https://pianogami.com/) has separate browser storage.

**Account practice** is optional. In a sync-enabled build, open **Settings → Account** and request an email. Use either the one-time code in the app or the link in your browser. The link signs you in on the web. For an Apple build with sync enabled, enter the code inside the app.

- Guests and each account have separate saves. To add your guest progress to an account, sign in, choose **Import guest practice…** and confirm the email address. Your guest copy remains available.
- If you see **Recover older practice…**, a previous version used a shared save. Recover only your own progress. You can merge it into guest practice, which other guests on the device can see, or into a specific signed-in account. The original stays intact. You can dismiss the hint and return to it later.
- Edits save locally first. Reconnecting, returning to the app or choosing **Sync Now** retries a pending sync.
- **Sign Out** ends the session on this device and restores guest practice. A local account cache remains for the next sign-in.
- Takes stay with the guest or account that recorded them on this device. Export any important takes before clearing site or app storage. Clearing storage removes local copies, including unsynced work, and leaves cloud records in place.

### What syncs

Supabase handles email sign-in and stores exercise settings, practice sets, unlocks, mastery, up to 300 recent attempts and 120 sessions, including timestamps, scores and timing. The service can see normal connection metadata. Database row policies protect account records. Cloud saves do not use end-to-end encryption.

Input mode, MIDI device IDs, local note playback settings, battery state, raw MIDI messages, microphone audio and recorded takes stay out of cloud saves.
