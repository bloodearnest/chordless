/**
 * The chords of a line, or of a bar, as they are given to a person to change (docs/CHART_EDITOR.md, "One editor for a line"): over its words, each
 * as it is shown, with which of the lead sheet's it is.
 */
import type { ChordAt } from './sheet-chords.ts'
import type { ChordFrame } from './typed-chord.ts'

/** Some words of a line, and the chord over their start */
export interface LinePiece {
  lyrics: string
  /** As it is shown, or '' */
  chord: string
  /** Which of the sheet's it is: one that is on none cannot be changed */
  at?: ChordAt | undefined
}

export interface LineChords {
  /** The line breaks between units, never inside one */
  units: LinePiece[][]
  frame: ChordFrame
  /** The chord that was held (`chordId`), if one was */
  held?: string | undefined
}

/** A chord that is to be another, as it was typed (`readTyped`), or none */
export interface TypedChord {
  at: ChordAt
  to: string | null
}

/** The line, where there is a chord in it that can be changed */
export const lineToChange = (line: LineChords): LineChords | null =>
  line.units.some(unit => unit.some(({ at }) => at)) ? line : null
