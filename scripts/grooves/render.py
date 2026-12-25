# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = [
#   "numpy==2.2.6", "scipy==1.15.3", "mido==1.3.3", "pyloudnorm==0.1.1",
#   "soundfile==0.13.1", "py7zr==1.0.0",
# ]
# ///
"""uv run scripts/grooves/render.py"""
from functools import cache
from pathlib import Path
from math import pi

import mido
import numpy as np
import pyloudnorm as loudness
import soundfile as sf
from scipy import signal

from samples import CACHE, prepare
from score import CHARTS, PPQ, arrange, midi

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/grooves'
SR = 44100
METER = loudness.Meter(SR)
NOTES = 'C C# D D# E F F# G G# A A# B'.split()
PERCUSSION = {39: 'HandClap', 54: 'Tambourine', 63: 'Conga', 70: 'EggShaker'}
# Target RMS over the first 150 ms of a hit at velocity 100, and pan.
LEVEL = {
    'Bass': (.104, 0), 'Tines': (.064, -.08), 'Felt piano': (.067, .11), 'Nylon': (.063, -.12),
    36: (.131, 0), 37: (.041, -.16), 38: (.061, -.07), 39: (.041, .13),
    42: (.028, .31), 46: (.024, .29), 54: (.023, -.41), 63: (.052, .3), 70: (.026, .32),
}


def tone(x, lo, hi):
    return signal.sosfilt(signal.butter(2, [lo, hi], btype='bandpass', fs=SR, output='sos'), x, axis=0)


@cache
def sample(path, speed=1.0):
    audio, rate = sf.read(path, always_2d=True)
    x = audio.mean(axis=1)
    # Remove variable pre-roll before humanizing, preserve the pick/stick transient.
    onset = np.argmax(abs(x) > abs(x).max() * .035)
    x = x[max(0, onset - int(rate * .002)):]
    return np.interp(np.arange(0, len(x), rate / SR * speed), np.arange(len(x)), x)


@cache
def pitched(part, note):
    if part == 'Bass':
        root = min(note, 39)
        path = next((CACHE / 'bass').glob(f'*/samples/finger/{NOTES[root % 12]}.flac'))
    elif part == 'Nylon':
        root = note
        path = next((CACHE / 'guitar').glob(f'*/samples/{NOTES[root % 12]}{root // 12 - 1}.flac'))
    else:
        root = 3 * round(note / 3)
        bank = 'epiano' if part == 'Tines' else 'upright'
        path = ROOT / f'public/sounds/{bank}/{root}.mp3'
    return sample(path, 2 ** ((note - root) / 12))


def instrument(part, note, length, style):
    attack, tail, low, high = {
        'Nylon': (.003, .066, 113, 5300),
        'Tines': (.006, .126, 120, 2350),
        'Felt piano': (.011, .129, 126, 1960),
        'Bass': (.004, .035, 32, 780 if style == 'bossa' else 1350),
    }[part]
    x = pitched(part, note)[:round((length + tail * 6) * SR)]
    t = np.arange(len(x)) / SR
    x = tone(x, low, high)
    phase = 2 * pi * 440 * 2 ** ((note - 69) / 12) * t
    if part == 'Tines':
        # A round fundamental beneath the bell-like sampled FM attack.
        x += .17 * np.sin(phase + .32 * np.exp(-4*t) * np.sin(2*phase)) * np.exp(-.83*t)
    if part == 'Bass':
        x = np.tanh(1.3 * x) * np.exp(-t * (.94 if style == 'bossa' else .36))
    x *= (1 - np.exp(-t / attack)) * np.exp(-np.maximum(t - length, 0) / tail)
    return x


def drum(note, velocity, take, style):
    if note == 36:
        # Pitch drop, a felt beater, and a short shell resonance.
        t = np.arange(SR // 2) / SR
        freq = {'bossa': 66, 'soul': 54, 'lofi': 49}[style]
        phase = 2 * pi * (freq * t + 2.15 * (1 - np.exp(-t * 57)) + .31 * (1 - np.exp(-t * 350)))
        body = np.sin(phase) * np.exp(-t * (17 if style == 'bossa' else 12))
        return np.tanh(1.4 * body + .29 * np.sin(phase * 2.08) * np.exp(-t * 45))
    if note in PERCUSSION:
        files = sorted((CACHE / 'percussion').glob('*/samples/' + PERCUSSION[note] + '/*.flac'))
        return tone(sample(files[take % len(files)]), 95 if note == 63 else 700, 14000)
    hit = {
        37: 'Snare4_Xstick_v2', 38: 'Snare4_HitSN_v4' if velocity > 64 else 'Snare4_HitSN_v2',
        42: 'HiHat_HitC_v2' if velocity > 54 else 'HiHat_HitC_v1', 46: 'HiHat_HitLoose',
    }[note]
    speed = .88 if style == 'lofi' else .95 if note == 38 else 1
    x = sample(CACHE / f'{hit}_rr{1 + take % 2}_Mid.wav', speed)[:SR // 2]
    t = np.arange(len(x)) / SR
    x = tone(x, 1700 if note >= 42 else 105, 9500 if style == 'lofi' else 14500)
    x *= np.exp(-t * {37: 9, 38: 10, 42: 21, 46: 8}[note])
    if note == 38:
        x += .49 * abs(x).max() * np.sin(2*pi*(170*t + .65*(1-np.exp(-t*59)))) * np.exp(-22*t)
    return x


def room(dry, rng):
    # Circular convolution puts the end of the reverb under the next downbeat.
    t = np.arange(SR) / SR
    ir = tone(rng.normal(size=(len(t), 2)), 240, 5800)
    ir *= ((t > .021) * np.exp(-7.5*t))[:, None]
    ir /= np.linalg.norm(ir, axis=0)
    spectrum = np.fft.rfft(dry, axis=0)
    return np.fft.irfft(spectrum * np.fft.rfft(ir, n=len(dry), axis=0), n=len(dry), axis=0)


def mix(style, parts):
    _, bpm, _, chart = CHARTS[style]
    rng = np.random.default_rng(23)
    frames = round(SR * 240 * len(chart.split()) / bpm)
    music = np.zeros((frames, 2))
    rhythm = np.zeros_like(music)
    bass = np.zeros_like(music)
    takes = {}
    for part, events in parts.items():
        is_drum = part in ('Kit', 'Percussion')
        for start, stop, note, velocity in sorted(events):
            gain, pan = LEVEL[note if is_drum else part]
            if is_drum:
                takes[note] = takes.get(note, 0) + 1
                x = drum(note, velocity, takes[note], style)
                bus = rhythm
            else:
                x = instrument(part, note, (stop - start) * 60 / bpm / PPQ, style)
                bus = bass if part == 'Bass' else music
                if part != 'Bass':
                    pan += .017 * (note - 59)
            # Fade the last 12 ms even when a short source recording ends before note-off.
            x[:44] *= np.linspace(0, 1, 44)
            x[-529:] *= np.linspace(1, 0, 529)
            x *= gain * (velocity / 100) ** 1.3 / np.std(x[:round(.15 * SR)])
            offset = round(start * SR * 60 / bpm / PPQ)
            bus[(offset + np.arange(len(x))) % frames] += x[:, None] * np.sqrt([1 - pan, 1 + pan])

    # Tempo-locked stereo movement, subtle tape drift on the lo-fi keys.
    n = np.arange(frames)
    angle = 2 * pi * n / frames
    if style == 'soul':
        music *= 1 + .19 * np.sin(64 * angle[:, None]) * np.array([-1, 1])
    elif style == 'lofi':
        position = n + 28 * np.sin(11 * angle) + 1.8 * np.sin(98 * angle)
        for ch in range(2):
            music[:, ch] = np.interp(position, n, music[:, ch], period=frames)
        rhythm = tone(np.vstack((rhythm[-SR:], rhythm)), 26, 6400)[SR:]
    music += .096 * np.roll(music[:, ::-1], round(.75 * SR * 60 / bpm), axis=0)
    mix = music + rhythm + bass + .19 * room(music + .42 * rhythm, rng)
    mix = np.tanh(1.5 * mix)
    # Preserve the tails at the wrap. Remove only the local offset around sample
    # zero so starting from silence doesn't add a step to the waveform.
    mix -= mix.mean(axis=0)
    window = np.arange(-220, 221)
    mix[window] -= np.hanning(len(window))[:, None] * mix[0]
    # Match perceived loudness without limiting transients. Retain at least 3 dB headroom.
    mix *= min(10 ** ((-18 - METER.integrated_loudness(mix)) / 20), .70 / abs(mix).max())
    mix += (rng.random(mix.shape) - rng.random(mix.shape)) / 32768
    return mix


def verify(path, bpm, chords):
    song = mido.MidiFile(path.with_suffix('.mid'))
    markers = [event.text for event in song.tracks[0] if event.type == 'marker']
    assert markers == chords
    for track in song.tracks:
        assert sum(event.time for event in track) == len(chords) * 4 * PPQ
    audio, rate = sf.read(path.with_suffix('.wav'))
    assert rate == SR and len(audio) * bpm == len(chords) * 240 * rate
    assert abs(song.length - len(audio) / rate) < .0001
    assert abs(audio[0]).max() < .0001
    around = np.vstack((audio[-1024:], audio[:1024]))
    step = np.abs(np.diff(around, axis=0))
    assert np.all(step[1023] <= np.quantile(step, .99, axis=0))
    assert abs(audio).max() < .71
    assert -19 < METER.integrated_loudness(audio) < -17


def export():
    prepare()
    OUT.mkdir(exist_ok=True)
    catalog = [
        '// Generated by scripts/grooves/render.py. Each chord lasts one bar of 4/4.',
        'export const grooves: { title: string; file: string; bpm: number; key: string; chords: string[] }[] = [',
    ]
    for style, (title, bpm, key, chart) in CHARTS.items():
        parts = arrange(style)
        midi(style, parts).save(OUT / f'{style}.mid')
        audio = mix(style, parts)
        sf.write(OUT / f'{style}.wav', audio, SR, subtype='PCM_16')
        # Retain the same room and swing but leave harmony to the exercise.
        drums = mix(style, {k:v for k,v in parts.items() if k in ('Kit', 'Percussion')})
        sf.write(OUT / f'{style}-drums.wav', drums.mean(axis=1), SR, subtype='PCM_16')
        verify(OUT / style, bpm, chart.split())
        print(f'{title}: {len(audio)/SR:.4f} s, {METER.integrated_loudness(audio):.1f} LUFS, '
              f'{20*np.log10(abs(audio).max()):.1f} dBFS, seam {abs(audio[0]-audio[-1]).max():.5f}')
        catalog.extend(['  {', f'    title: {title!r},', f"    file: 'grooves/{style}.wav',",
                        f'    bpm: {bpm},', f'    key: {key!r},', f'    chords: {chart.split()!r},', '  },'])
    (ROOT / 'src/lib/grooves.ts').write_text('\n'.join(catalog + ['];', '']))


if __name__ == '__main__':
    export()
