# iPhone and iPad practice

The iOS and iPadOS 16+ host serves the production practice bundle from `practice://app` in WKWebView. This host and the [Mac Catalyst app](../guides/development.md#mac-app) inject `window.mmmMidi`. CoreMIDI delivers MIDI 1.0 channel messages to the existing MIDI parser, chord/scale capture and preview. The normal browser build still uses Web MIDI. No web server, MIDI output, Bluetooth pairing UI or cloud login is required.

## Build and check without a device

From the repository root on macOS with Xcode, XcodeGen and Node installed:

```sh
npm ci
npm run build:ios
(cd ipad && xcodegen generate)
derived=$(mktemp -d)
xcodebuild -project ipad/Practice.xcodeproj -scheme Practice \
  -destination 'generic/platform=iOS' -derivedDataPath "$derived" -jobs 2 \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
swiftc -j 2 ipad/Sources/{Messages,PracticeAssets}.swift ipad/Tests/main.swift -o "$derived/check"
"$derived/check"
npm run test:run -- --maxWorkers=2
```

The generated project and `ipad/dist` are ignored. Rebuild the bundle after web edits and regenerate the project after adding Swift files. The Swift check covers iOS bundle path normalization, traversal rejection and two synthetic CoreMIDI packets without opening a MIDI port. Vitest injects the matching byte format into the native controller and checks capture state. To verify WKWebView startup on hardware, launch a Debug build with the Xcode argument `--check-render` and check the console for `Practice render` with a mounted root, buttons, styles and MIDI.

## Check piano audio after switching apps

After building the iOS bundle, use `xcrun simctl list devices available` to find an iPhone 17 simulator. Run `bash scripts/ios-audio/run.sh <simulator-udid>` from the repository root. The test uses a temporary Xcode project and separate simulator bundle identifier. It meters the signal before a muted output and leaves the distribution bundle and system volume alone.

The test holds a piano key in Practice and Blank Improv before and after returning from Home. It checks for real sample starts, audio output, unwanted oscillator starts and selection. It also dispatches five simultaneous DOM pointers and checks that all five notes release. On a phone and tablet, repeat the holds with real fingers and listen through the speaker and headphones. Test the first note after switching audio routes as well.

## Release checks and TestFlight builds

The `PracticeUITests` scheme covers settings, credits, rotation, the microphone switch, and MIDI input, export, relaunch and deletion. It installs a small `TestKeyboard` app that publishes a CoreMIDI source. The simulator supplies a mock microphone and never shows the iOS permission prompt, so check the prompt and a denial on a device.

## Optional account sync

`npm run build:ios` makes the offline bundle even when the web project has Supabase settings. For a sync-capable build, set the **same** HTTPS project URL and publishable key as the web app in the ignored `.env.local`, then run `npm run build:ios -- --sync` before building in Xcode. Never put a service-role key in a client build. The script limits web content connections to local resources and, only in that build, the configured Supabase origin. This is separate from the CoreMIDI input bridge. The bridge can receive an existing system network MIDI session with a connected peer. It sends no MIDI output.

In Supabase, the magic link and account confirmation email templates need `{{ .Token }}` for code entry. Keep `{{ .ConfirmationURL }}` for browser sign-in and allow `https://noah.lincke.org/pianogami/` and `https://pianogami.com/` as redirects. Native uses **Settings → Account → Email code** and **Sign in & sync**. Browser links cannot sign in the embedded view. The app does not read your mail. Rebuilding offline disables account networking and leaves local copies in place.

With a disposable test account, start a new exercise on the web, wait for Synced, sign in by code on the phone and check the practice set and history. Disconnect, practice on both devices, reconnect and verify that both attempts appear after Sync Now. Check that input mode stays local. Sign out to return to the guest save. Confirm that a second account starts independently. Test account linking and real mail delivery only in a configured environment.

## Try on an iPhone or iPad

The unsigned build cannot be installed directly. For a signed build, open the generated project in Xcode, select your development team and run Practice on a paired, unlocked device with Developer Mode enabled. Open Practice offline in Touch mode and connect a class-compliant USB MIDI keyboard. Practice automatically selects the keyboard. Tap its name to change the input or switch back to Touch.

**Play MIDI through the app** starts off on every connection. The app still shows and evaluates incoming notes and sustain. To use the app's instrument, turn the switch on in **Settings → Input** or **Settings → Sound**. Touch keeps its own **Play my notes** setting. Sound also controls volume, tempo and the optional metronome. Automatic keyboard selection stops the metronome.

iOS may send audio to the keyboard's USB speakers. Reference playback, instrument previews and intervals tapped on the wheel use that route. Practice has no MIDI output and cannot mute the keyboard's own instrument.

## Battery indicator

Practice shows the device battery percentage below 50% by default. Open **Settings → Display** to switch it off or change the threshold from 1% to 100%. The preference stays on this device. A green bolt indicates charging. An unplugged battery at 20% or lower appears in red. If iOS has no reading, the indicator stays hidden. Practice listens for battery changes only while active.

## Check MIDI input

1. Play and release a chord. Check key highlights and practice recognition, then try a scale.
2. Hold the pedal, release the keys, then lift the pedal. Highlights should release with the pedal. If app playback is enabled, listen for the release too.
3. Unplug while holding a note and the pedal. Check that notes clear without scoring a pedal release. Reconnect and play again. Repeat after backgrounding and reopening Practice.
4. Check audio unlock, latency, offline reload and input selection on the actual iPad. Source IDs are session endpoint handles, so reselect after reconnecting if needed. Timing uses web delivery time, not hardware timestamps.

## Check the landscape piano

Use Touch input and rotate both ways. The keys should reach both sides and the bottom, with the score and controls clear of the camera cutout. When launching in landscape with `--check-render`, compare `viewport` (width, height) with `piano` (left, right, bottom). Expect zero, viewport width and viewport height respectively.

Tap keys near the bottom and swipe up from the bottom edge. The host defers the system gesture so the first swipe can reveal the home indicator over the keys. A second swipe may be needed to leave Practice. iOS controls the indicator's visibility, including any faint hint near the edge.
