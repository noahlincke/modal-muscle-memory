# Building Pianogami

[Play on the web](https://pianogami.com/) · [Player’s guide](playing.md) · [Mac app](#mac-app) · [iPhone and iPad](../ipad/README.md)

## Run the web app

Use Node.js 22.13+ on the 22.x line or Node.js 24 LTS with npm. From a checkout of this repository, run these commands at the project root.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite, usually [localhost:5173](http://localhost:5173/). With no environment file, the app uses local storage and requires no backend. Microphone and Web MIDI access require a supported browser and a secure context such as localhost or HTTPS.

### Check a change

```sh
npm run test:run
npm run lint
npm run build
npm run preview
```

Vitest runs the test suite. The production build type-checks the app and writes the root site to `dist/`. Vite’s preview command serves that build locally. Run `npm run build:licenses` after changing bundled dependencies or fonts and review the generated [notices](../public/licenses.txt).

## Mac app

The Mac Catalyst build requires macOS, Xcode, XcodeGen, an Apple Development signing identity and the dependencies installed by `npm ci`. Set your Apple team ID and run the build from the repository root.

```sh
DEVELOPMENT_TEAM=YOUR_TEAM_ID scripts/build-mac.sh
open .artifacts/mac-build/Build/Products/Release-maccatalyst/Pianogami.app
```

The script generates the [Catalyst project](../ipad/mac.yml), builds the offline bundle and checks the signature, entitlements, icon and resources. Copy the signed app to `~/Applications` to keep it outside the build directory.

The Mac app shares its WKWebView and CoreMIDI host with [iPhone and iPad](../ipad/README.md). It uses the Crane icon and leaves battery reporting to macOS. Catalyst WebKit needs the outgoing network entitlement to start its network process even for bundled pages. The offline content policy restricts connections to local resources. Selecting **Mic** requests microphone access.

## Optional account sync

1. Create a Supabase project and apply [schema.sql](../supabase/schema.sql) in its SQL editor.
2. Copy [the environment example](../.env.example) to `.env.local`. Set `VITE_SUPABASE_URL` to the HTTPS project origin and `VITE_SUPABASE_PUBLISHABLE_KEY` to a publishable key. For a legacy anonymous key, remove the publishable key line and use `VITE_SUPABASE_ANON_KEY`. Vite bundles these values into client code. Never use a secret or service-role key.
3. In Supabase Auth, set **Confirm signup** and **Magic Link** to the [confirmation](../supabase/templates/confirmation.html) and [sign-in](../supabase/templates/magic_link.html) templates. Keep both `{{ .Token }}` and `{{ .ConfirmationURL }}`. A single-use code and a browser link offer two ways to complete the same sign-in.
4. Set **Site URL** to your app and allow the exact callback URL for each deployment you control, including the trailing slash. For local development this is usually `http://localhost:5173/`. The hosted Pianogami project uses `https://pianogami.com/` and `https://noah.lincke.org/pianogami/`.
5. Restart Vite or rebuild the site. Test signup and returning sign-in separately. For delivery beyond authorized team addresses, [configure custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) with a verified sender. Check the project status if a free project has been inactive.

The default Apple builds stay offline even with a configured web environment. See [optional account sync on iPhone and iPad](../ipad/README.md#optional-account-sync) for the opt-in build.

### How changes merge

See [saves and sync](playing.md#saves-and-sync) for data retention, recovery and account boundaries. [Account sync](../src/lib/auth/accountSync.ts) uses Web Locks where available to coordinate updates across tabs. Other browsers use a best-effort merge.

Sync reads the latest remote snapshot, merges changes and writes against the version it read. A conflict triggers another read. When both devices edit the same field, local changes since the last sync take priority. Overlapping history outside the retained window is approximate. Use matching builds across devices because older clients can overwrite a row without a version check.

## Where to work

| Area | Entry points |
| --- | --- |
| Practice | [React app](../src/App.tsx), [phrase generation](../src/lib/engine/phraseGenerator.ts), [evaluation](../src/lib/engine/evaluator.ts) and [scheduling](../src/lib/engine/scheduler.ts) |
| Music theory and notation | [Chord voicings](../src/lib/theory/chordToken.ts), [voice leading](../src/lib/theory/voiceLeading.ts) and [VexFlow notation](../src/components/NotationStrip.tsx) |
| Explore | [Studio](../src/dev/pianogami/Studio.tsx), [chord shapes and intervals](../src/dev/pianogami/music.ts) and [interactive circle](../src/dev/pianogami/Wheel.tsx) |
| Improv | [Recording and playback](../src/components/Improv.tsx), [MIDI export](../src/lib/takes/midiFile.ts) and [backing tracks](../scripts/grooves/README.md) |
| Instruments and input | [Sample playback](../src/lib/audio/instruments.ts), [MIDI](../src/lib/midi/), [keyboard controls](../src/lib/input/qwertyInput.ts) and [microphone](../src/lib/audio/micAccess.ts) |

### Add a practice pack

Create a module in [content packs](../src/content/packs/) and register it in the [pack index](../src/content/packs/index.ts). Existing chord IDs use `lane:tonic:roman:voicing:inversion:v1`. The [progress store](../src/lib/storage/progressStore.ts) uses these IDs to preserve mastery and session history across compatible changes. Keep existing IDs stable. If the identity rule changes, add a new version suffix and test recovery with a saved practice history.

## Web deployment

Build both public sites from the same commit and production environment. Each build replaces `dist/`, so publish or copy one output before building the other. Both deployment paths check for the expected asset paths and a matching public Supabase configuration.

| Destination | Build and publish |
| --- | --- |
| [pianogami.com](https://pianogami.com/) | Run `npm run build:cloudflare`. Upload the contents of `dist/`, including `_headers`, as static assets to the `pianogami` Worker in Cloudflare. The root domain is its production custom domain. |
| [noah.lincke.org/pianogami/](https://noah.lincke.org/pianogami/) | Run `npm run build:deploy:pianogami` for the subpath build with Apache rewrites in `dist/.htaccess`. The maintainer’s [deployment script](../scripts/deploy-pianogami.sh) builds and publishes over SSH. Pass `--no-build` to use the existing output. |

The SSH script backs up the current release in `~/pianogami-backups` on the host, retains old asset hashes for open tabs and publishes the HTML last. For other hosts, `npm run build:pianogami` produces a subpath build without Apache rules. `npm run build:deploy:root` includes Apache rules for a domain root. `npm run start:passenger` starts the [Passenger server](../app.cjs) for a root build.

Verify both HTTPS sites after publishing. Open all three modes, load a backing track and confirm that `#improv` opens Improv directly. Check that each sign-in request returns to the same site it started from.
