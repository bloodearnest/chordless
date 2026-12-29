/**
 * The chords and words of a line, as they are given to a person to change (docs/CHART_EDITOR.md, "The song editor"): each chord over its words, with
 * which of the lead sheet's it is; and which notes of the sheet each word is on.
 */
import type { ChordAt } from '../score/sheet-chords.ts'
import type { LineWord, WordChange } from '../score/sheet-words.ts'

/** Some words of a line, and the chord over their start */
export interface LinePiece {
  lyrics: string
  /** The chord, or '' */
  chord: string
  /** Which of the sheet's it is */
  at?: ChordAt | undefined
  /** With no chord: where one that is added over its start would be */
  free?: ChordAt | undefined
}

export interface LineChords {
  /** The line breaks between units, never inside one */
  units: LinePiece[][]
  /** The same, with a piece for each syllable, to add chords to: none where there is nowhere to */
  places: LinePiece[][]
  /** Its words, with the notes of the sheet they are on: none where they were not found there */
  words: LineWord[]
}

/** What was typed for a line */
export interface LineChanges {
  chords: TypedChord[]
  words: WordChange[]
}

/** A chord that is to be another, as it was typed (`readTyped`), or none */
export interface TypedChord {
  at: ChordAt
  to: string | null
}
