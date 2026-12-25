import { Chord as TonalChord } from 'tonal'
import { getScaleOption } from '../../content/scales'
import { displayMusicText, pitchClassToSemitone } from '../theory/noteUtils'
import { pc } from '../../dev/pianogami/music'
import type { Phrase, ScalePrompt } from '../../types/music'
import type { ParsedMidiMessage } from '../midi/midiParser'

export type Guide = { symbol: string; notes: number[]; root: number; spellings: string[]; beats?: number }
export type LivePort = { receive: (message: ParsedMidiMessage) => void; panic: () => void }

export function distinct(notes: number[]) {
  return notes.filter((note, index) => notes.findIndex((v) => pc(v) === pc(note)) === index)
}
export function exerciseLine(phrase: Phrase | null, scale: ScalePrompt | null): Guide[] {
  if (scale) {
    const notes = distinct(scale.noteSequence.map((n) => n.midi))
    return [
      {
        symbol: displayMusicText(scale.tonic) + ' ' + getScaleOption(scale.scaleId).label,
        notes,
        root: pitchClassToSemitone(scale.tonic),
        spellings: notes.map((_, i) =>
          displayMusicText(scale.noteSequence[i].spelling.replace(/-?\d+$/, '')),
        ),
      },
    ]
  }
  if (!phrase) return []
  return phrase.events.map((event) => {
    const token = phrase.tokensById[event.chordTokenId]
    const notes = distinct(token.midiVoicing)
    const spellings = notes.map((n) =>
      displayMusicText(token.spelledVoicing[token.midiVoicing.indexOf(n)]?.replace(/-?\d+$/, '') ?? ''),
    )
    return {
      symbol: displayMusicText(token.symbol),
      notes,
      root: pitchClassToSemitone(token.pitchClasses[0]),
      spellings,
      beats: event.durationBeats,
    }
  })
}
export function fromSymbol(symbol: string): Guide {
  const chord = TonalChord.get(symbol.replaceAll('♭', 'b').replaceAll('♯', '#'))
  const pitches = chord.notes.map(pitchClassToSemitone)
  return {
    symbol: displayMusicText(symbol),
    root: pitches[0] ?? -1,
    notes: pitches.map((n) => 60 + n),
    spellings: chord.notes.map(displayMusicText),
  }
}
export function stepAt(line: Guide[], seconds: number, bpm: number) {
  const span = line.reduce((sum, c) => sum + (c.beats || 4), 0)
  if (!span) return 0
  let beat = ((seconds * bpm) / 60) % span
  for (let i = 0; i < line.length; i++) {
    beat -= line[i].beats || 4
    if (beat < 0) return i
  }
  return 0
}
