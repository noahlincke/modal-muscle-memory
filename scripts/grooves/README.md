# Rebuilding the practice band

The three 44.1 kHz stereo PCM WAVs, mono percussion stems and matching type 1 MIDI files live in [public/grooves](../../public/grooves/). Playback is offline. Each piece is eight bars of 4/4 with one chord per bar.

| File stem | Piece | Key | BPM | Arrangement |
| --- | --- | --- | ---: | --- |
| soul | Velvet Soul | C major | 84 | Tine electric piano, finger bass, laid-back kit and nylon guitar replies |
| bossa | Sunroom Bossa | F major | 112 | Fingerpicked nylon chords, alternating bass, cross-stick, shaker and congas |
| lofi | Midnight Lo-Fi | A minor | 72 | Filtered upright with tape drift, soft tine replies, swung drums and handclaps |

In Practice, turn off the metronome and use **Drums** above the piano. Each percussion stem follows the exercise tempo by varying playback speed. In Improv, pick a full mix from **Solo**. Full mixes keep their original tempo and key. **Export MIDI** saves only your own playing.

## Edit and render

Edit the chart, voicings and performance in [score.py](score.py). From the repository root, run `uv run scripts/grooves/render.py`. This uses Python 3.12 with the dependencies pinned in [render.py](render.py) and requires curl. The first render downloads CC0 samples into the ignored local cache. [samples.py](samples.py) pins the VCSL revision and checks the FreePats archive hashes. The electric and upright piano notes already ship in the repository. See [credits and licensing](../../public/grooves/CREDITS.md).

The render writes both formats and refreshes [the app catalog](../../src/lib/grooves.ts). Note tails and the room response wrap into the next pass. The renderer checks WAV frame counts, start and join levels, loudness, peak headroom, MIDI track lengths and chord markers.

## Audition the performance with a SoundFont

Use the original MIDI for alternate mixes. Assign the named parts to patches in a licensed SF2 bank. Keep percussion on channel 10. The default project renderer above uses the pinned samples directly.

- [FluidSynth](https://www.fluidsynth.org/) runs offline from the command line. For example, run `fluidsynth -ni -F audition.wav -T wav -r 44100 my-bank.sf2 public/grooves/bossa.mid` with a build that supports WAV output.
- [SpessaSynth Core](https://github.com/spessasus/spessasynth_core) can render the same bank and MIDI in Node and supports browser integration. Measure live latency on the target device before choosing an interactive instrument.

An offline audition includes the release tail. To turn it into an eight-bar loop, fold the tail over the start at the exact frame boundary and check the join and headroom again. The engine license and sample rights are separate.
