/**
 * The chords and words of a line, or the chords of a bar, as they are given to a person to change (docs/CHART_EDITOR.md, "Press and hold"): each
 * chord as it is shown, over the words, with which of the lead sheet's it is; and which notes of the sheet each word is on.
 */
import type { ChordAt } from './sheet-chords.ts'
import type { LineWord, WordChange } from './sheet-words.ts'
import type { ChordFrame } from './typed-chord.ts'

/** Some words of a line, and the chord over their start */
export interface LinePiece {
  lyrics: string
  /** As it is shown, or '' */
  chord: string
  /** Which of the sheet's it is: one that is on none cannot be changed */
  at?: ChordAt | undefined
  /** The word it is, or a part of: one that is on no note cannot be changed */
  word?: LineWord | undefined
}

export interface LineChords {
  /** The line breaks between units, never inside one */
  units: LinePiece[][]
  frame: ChordFrame
  /** The chord that was held (`chordId`), if one was */
  held?: string | undefined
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

/** Whether there are words in a line that can be changed */
export const hasWords = ({ units }: LineChords): boolean =>
  units.some(unit => unit.some(({ word }) => word))

/** The line, where there is a chord or a word in it that can be changed */
export const lineToChange = (line: LineChords): LineChords | null =>
  hasWords(line) || line.units.some(unit => unit.some(({ at }) => at)) ? line : null

/** A line's pieces with the word each is of: as they are where the words are not those of the line */
export function withWords(units: LinePiece[][], words: LineWord[]): LinePiece[][] {
  let n = -1
  let isBetween = true
  const found = units.map(unit =>
    unit.map(piece => {
      if (!/\S/.test(piece.lyrics)) {
        isBetween ||= piece.lyrics !== ''
        return piece
      }
      if (isBetween || /^\s/.test(piece.lyrics)) n++
      isBetween = /\s$/.test(piece.lyrics)
      const word = words[n]
      return word?.at.length ? { ...piece, word } : piece
    })
  )
  return n + 1 === words.length ? found : units
}
