"""The chart, voicings, and performance shared by the MIDI and WAV exports."""
from collections import defaultdict
import random

import mido

PPQ = 960
CHARTS = {
    'soul': ('Velvet Soul', 84, 'C major', 'Dm9 G13 Cmaj9 Am9 Dm9 G13 Em7 Am9'),
    'bossa': ('Sunroom Bossa', 112, 'F major', 'Fmaj7 Dm7 Gm9 C13 Am7 Dm7 Gm9 C9'),
    'lofi': ('Midnight Lo-Fi', 72, 'A minor', 'Am9 Em7 Fmaj9 Dm9 Am9 Em7 Fmaj9 G6'),
}
# Bass root followed by the right hand or the four fingerpicked strings.
VOICINGS = {
    'Dm9':   (38, 53, 57, 60, 64),
    'G13':   (31, 53, 57, 59, 64),
    'Cmaj9': (36, 52, 55, 59, 62),
    'Am9':   (33, 48, 55, 59, 64),
    'Em7':   (28, 52, 55, 59, 62),
    'Fmaj7': (29, 53, 57, 60, 64),
    'Dm7':   (38, 50, 57, 60, 65),
    'Gm9':   (31, 53, 58, 62, 69),
    'C13':   (36, 52, 58, 62, 69),
    'Am7':   (33, 52, 55, 60, 64),
    'C9':    (36, 52, 58, 62, 67),
    'Fmaj9': (29, 52, 55, 57, 60),
    'G6':    (31, 50, 55, 59, 64),
}
# Channel, GM program
PARTS = {
    'Tines': (0, 4), 'Nylon': (1, 24), 'Felt piano': (2, 0), 'Bass': (3, 33),
    'Kit': (9, 0), 'Percussion': (9, 0),
}


def arrange(style):
    _, bpm, _, chart = CHARTS[style]
    rng = random.Random(style)
    parts = defaultdict(list)
    soul, bossa = style == 'soul', style == 'bossa'
    swing = {'soul': .044, 'bossa': 0, 'lofi': .079}[style]

    def play(part, beat, note, duration, velocity, lag=0):
        # Push the off-sixteenths back, keep bar lines locked, allow small hand offsets.
        offset = swing if beat * 4 % 2 else 0
        start = 4 * i + beat + offset + (lag + rng.uniform(-3, 3)) * bpm / 60000
        start = round(max(start, 4 * i) * PPQ)
        stop = min(start + round(duration * PPQ), (i + 1) * 4 * PPQ - 1)
        parts[part].append((start, stop, note, velocity + rng.randint(-3, 3)))

    def chord(part, hits):
        for beat, duration, velocity in hits:
            for j, note in enumerate(notes):
                play(part, beat, note, duration, velocity + (5 if j == 3 else 0), 6 + j * 5)

    def kit(note, beats, lag=0):
        for beat, velocity in beats:
            play('Kit' if note < 50 else 'Percussion', beat, note, .12, velocity, lag)

    for i, label in enumerate(chart.split()):
        root, *notes = VOICINGS[label]
        fifth = root + 7 if root < 35 else root - 5
        odd, end = i % 2, i % 4 == 3

        if bossa:
            # Two-bar partido alto-inspired comping with lightly muted upbeats.
            chord('Nylon', [(0, .7, 77), (1.5, .39, 68), (2.5, .77, 75)] if not odd else
                  [(0, .28, 65), (.5, .71, 76), (2, .45, 72), (3, .55, 64)])
            bass = [(0, root, 1.42, 87), (2, fifth, 1.32, 78)]
            if odd:
                bass.append((3.5, root + 12, .36, 61))
            kit(36, [(0, 75), (1.5, 48), (2, 72), (3.5, 52)])
            kit(37, [(0, 67), (1.5, 73), (3, 69)] if not odd else [(1, 65), (2.5, 72)], 6)
            kit(70, [(j / 2, [58, 42, 69, 44][j % 4]) for j in range(8)])
            kit(42, [(1, 46), (3, 50)])
            kit(63, [(1.75, 49), (3.5, 66)] if end else [(2.75, 48)] if odd else [(3.5, 54)])
            if i in (2, 6):
                play('Felt piano', 1.5, 65, .49, 55)
                play('Felt piano', 2, 62, 1.38, 59)
        else:
            if soul:
                chord('Tines', [(0, 1.25, 78), (1.75, .42, 62), (2.5, 1.03, 73)] if not odd else
                      [(0, 1.66, 74), (2.25, .33, 60), (3, .68, 69)])
                bass = [(0, root, 1.24, 90), (1.5, fifth, .32, 69), (2.5, root + 12, .65, 77),
                        (3.5, fifth, .32, 63)] if not odd else [
                            (0, root, 1.7, 89), (2, fifth, .74, 76), (3.25, root, .52, 77)]
                kit(36, [(0, 100), (1.5, 76), (2.5, 87)] if not odd else
                    [(0, 95), (.75, 60), (2, 90), (3.25, 67)])
                kit(54, [(1, 51), (3, 58)], 12)
                kit(38, [(1.75, 32)] if not end else [(2.75, 35), (3.75, 42)], 7)
                if i in (1, 5, 7):
                    play('Nylon', 2.5, notes[2] + 12, .35, 55)
                    play('Nylon', 3, notes[1] + 12, .69, 59)
            else:
                chord('Felt piano', [(0, 2.57, 77), (3.25, .48, 56)] if not odd else
                      [(0, 1.39, 71), (1.75, 1.96, 66)])
                # High, sparse tine answers, leaving the middle register open.
                play('Tines', 2.5 if odd else 1.5, notes[1] + 12, .85, 57)
                if not odd:
                    play('Tines', 2.25, notes[2] + 12, 1.15, 61)
                bass = [(0, root, 1.95, 85), (2.25, fifth, .53, 69), (3, root, .66, 74)] if odd else [
                    (0, root, 2.3, 91), (2.75, fifth, .88, 77)]
                kit(36, [(0, 96), (1.75, 72), (2.25, 83)] if odd else
                    [(0, 99), (.75, 63), (2.75, 82)])
                kit(39, [(1, 52), (3, 62)], 31)
                if end:
                    kit(38, [(3.5, 40), (3.75, 31)], 18)

            kit(38, [(1, 88), (3, 96)], 17 if soul else 27)
            kit(42, [(j / 2, [69, 42, 58, 46, 64, 39, 57, 48][j]) for j in range(7 if end else 8)], 6)
            if end:
                kit(46, [(3.5, 48)])
            elif odd:
                kit(42, [(1.75, 35), (2.75, 29)], 5)

        for beat, note, length, velocity in bass:
            play('Bass', beat, note, length, velocity, 7)

    return parts


def midi(style, parts):
    title, bpm, key, chart = CHARTS[style]
    song = mido.MidiFile(type=1, ticks_per_beat=PPQ)
    length = len(chart.split()) * 4 * PPQ
    meta = song.add_track(title)
    meta.append(mido.MetaMessage('time_signature', numerator=4, denominator=4))
    meta.append(mido.MetaMessage('key_signature', key=key.replace(' major', '').replace(' minor', 'm')))
    meta.append(mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(bpm)))
    for bar, name in enumerate(chart.split()):
        meta.append(mido.MetaMessage('marker', text=name, time=4 * PPQ if bar else 0))
    meta.append(mido.MetaMessage('end_of_track', time=4 * PPQ))
    for part, events in parts.items():
        track = song.add_track(part)
        channel, program = PARTS[part]
        if channel != 9:
            track.append(mido.Message('program_change', channel=channel, program=program))
        messages = []
        for start, stop, note, velocity in events:
            messages.extend([(start, 'note_on', note, velocity), (stop, 'note_off', note, 0)])
        previous = 0
        for tick, kind, note, velocity in sorted(messages):
            track.append(mido.Message(kind, channel=channel, note=note, velocity=velocity, time=tick - previous))
            previous = tick
        track.append(mido.MetaMessage('end_of_track', time=length - previous))
    return song
