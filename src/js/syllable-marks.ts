/**
 * A mark on each syllable of a score, so that where each went is known once a chart is made from it (`sheet-words.ts`): a private use character
 * in front of it, which is no letter and no space, so that nothing that compares words, or lays them out, sees it.
 */
import { isSungNote, type Score, type ScoreMeasure, type ScoreNote } from './score.ts'

/** A syllable of a sheet: its bar and note (indexes into the score), and its row of words */
export interface SyllableAt {
  bar: number
  voice: number
  event: number
  row: number
}

const FIRST = 0xf0000
/** A mark, and what is after it as far as the next, a space or a chord */
export const MARKED = /([\u{F0000}-\u{FFFFD}])([^\s[\u{F0000}-\u{FFFFD}]*)/gu
const MARK = /[\u{F0000}-\u{FFFFD}]/gu

export const unmarked = (text: string): string => text.replace(MARK, '')
/** The marks of a text, for one that is to take its place */
export const marksOf = (text: string): string => (text.match(MARK) ?? []).join('')
/** Which a mark is */
export const markNumber = (mark: string): number => (mark.codePointAt(0) as number) - FIRST
export const markOf = (n: number): string => String.fromCodePoint(FIRST + n)

/** A name for a syllable, to keep things by */
export const syllableId = ({ bar, voice, event, row }: SyllableAt): string =>
  `${bar}/${voice}/${event}/${row}`

/** What a score has there */
export function syllableAt(score: Score, { bar, voice, event, row }: SyllableAt): string {
  const note = score.measures[bar]?.voices[voice]?.[event] as ScoreNote
  return note.syllables[row] ?? ''
}

/** The score with each of its syllables as `change` gives it */
export function withSyllables(
  score: Score,
  change: (syllable: string, at: SyllableAt) => string
): Score {
  const changed = (note: ScoreNote, at: Omit<SyllableAt, 'row'>): ScoreNote => ({
    ...note,
    syllables: note.syllables.map((syllable, row) =>
      syllable.trim() ? change(syllable, { ...at, row }) : syllable
    ),
  })
  const inBar = (measure: ScoreMeasure, bar: number): ScoreMeasure => ({
    ...measure,
    voices: measure.voices.map((events, voice) =>
      events.map((each, event) => (isSungNote(each) ? changed(each, { bar, voice, event }) : each))
    ),
  })
  return { ...score, measures: score.measures.map(inBar) }
}

/** The score with every syllable marked, and which each mark is */
export function markSyllables(score: Score): { score: Score; places: SyllableAt[] } {
  const places: SyllableAt[] = []
  // (a star before the first says whose words they are, and is looked for there)
  const marked = withSyllables(score, (syllable, at) =>
    syllable.replace(/^\s*\*?/, start => start + markOf(places.push(at) - 1))
  )
  return { score: marked, places }
}
