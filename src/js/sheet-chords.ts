/**
 * Changing the chords and the words of a song on its lead sheet (docs/CHART_EDITOR.md, "Changing chords"): which chord of the sheet each chord of
 * the chart is, and the sheet and the chart with some of them, and some words (`sheet-words.ts`), changed. Only for a chart that was made from the sheet (`sheet-chart.ts`).
 *
 * Nothing is matched by how alike it is, and nothing is stored for it: the chart is made again with every chord of the sheet marked, and
 * the marks say where each chord went. What the chart was laid out with is not known, so each of the song's charts is tried, and the one
 * that makes the very chords and words the chart has is it. That is only to find them: the chart's own text is what is changed, a chord at a time. (One
 * made again after a chord is taken out can have its words elsewhere, as what is a line and which section some words are in goes by the chords on them.)
 */
import { keyOfChart } from './chart-details.ts'
import type { Score, ScoreMeasure } from './score.ts'
import { isChord, sheetChart } from './sheet-chart.ts'
import {
  changeMarked,
  changeSyllables,
  type LineWord,
  markChart,
  typedSyllables,
  type WordChange,
  withWordsOf,
} from './sheet-words.ts'
import { markSyllables, type SyllableAt, syllableAt, unmarked } from './syllable-marks.ts'

/** A chord of the sheet: its bar (an index into the score's measures), and its place among the chords of that bar */
export interface ChordAt {
  bar: number
  index: number
}

/** A chord to put in the place of one of the sheet's, in the sheet's own key; null takes it out */
export interface ChordChange extends ChordAt {
  to: string | null
}

export interface TracedChart {
  /** The chord of the sheet that each chord of the chart is, in the order the chart writes them: one the sheet prints once can be sung more than once */
  chords: ChordAt[]
  /** What a chord of the sheet is */
  textAt(at: ChordAt): string | undefined
  /** The sheet and its chart with these changes */
  change(changes: SheetChanges): ChangedChart
}

/** What is to be changed */
export interface SheetChanges {
  chords: ChordChange[]
  words: WordChange[]
}

/** A sheet and its chart with some chords and words changed, and which chord of the sheet before that each of theirs is */
export interface ChangedChart {
  score: Score
  text: string
  /** Those of the chart, in the order it writes them */
  chords: ChordAt[]
  /** Those of each bar of the sheet */
  bars: ChordAt[][]
  /** The text with the mark of each syllable of the sheet in it, and which each is: null where its words were not found */
  words: Words | null
}

/** A chord that is shown, and can be pressed: which of the sheet's it is, and whether it was changed */
export interface ChordPlace {
  at: ChordAt
  changed: boolean
}

/** A song with the changes in it, and which chord and syllables of the sheet what is shown is */
export interface ShownChords {
  text: string
  score: Score
  /** The chords of the chart, in the order it writes them */
  inText: ChordPlace[]
  /** The nth chord of a bar of the sheet, as the bar grid has them (it draws no words that are written as chords) */
  inBar(bar: number, nth: number): ChordPlace | undefined
  /** The words of a line of a section of the chart: none where they were not found on the sheet */
  wordsOf(section: number, line: number): LineWord[]
}

/** What stands for a bar of rest, where a section with no words has no chord left: with none it would be no section */
const REST = 'N.C.'

const CHORD = /\[([^\]]*)\]/g
const chordsIn = (text: string) => [...text.matchAll(CHORD)].map(match => match[1] as string)

/** Where the sections of a chart made from a sheet start: what is before them is its details */
const bodyAt = (text: string) => text.search(/^\{comment:/m)

/** A name for a chord of the sheet, to keep things by */
export const chordId = ({ bar, index }: ChordAt): string => `${bar}/${index}`

/** The lines of a chart with its nth chord as `nth` gives it: null takes it out, with the room it had, and a line that has nothing left */
function withLineChords(text: string, nth: (n: number) => string | null): string {
  let n = 0
  return text
    .split('\n')
    .flatMap(line => {
      let taken = false
      const changed = line.replace(CHORD, () => {
        const chord = nth(n++)
        taken ||= chord === null
        return chord === null ? '' : `[${chord}]`
      })
      if (!taken) return changed
      return changed.trim() ? changed.replace(/ {2,}/g, ' ').trimEnd() : []
    })
    .join('\n')
}

/** The chords of each section with no words, as the places in the chart of its chords */
function wordless(body: string): number[][] {
  let n = 0
  return body.split(/^(?=\{comment:)/m).flatMap(section => {
    const own = chordsIn(section).map(() => n++)
    return section.replace(/\{[^}]*\}|\[[^\]]*\]/g, '').trim() ? [] : [own]
  })
}

/** The score with each of its chords as `change` gives it: null takes it out */
function withChords(score: Score, change: (text: string, at: ChordAt) => string | null): Score {
  return {
    ...score,
    measures: score.measures.map((measure, bar) => ({
      ...measure,
      chords: measure.chords.flatMap((chord, index) => {
        const text = change(chord.text, { bar, index })
        return text === null ? [] : { ...chord, text }
      }),
    })),
  }
}

/** A chart and its words on the sheet: the text with the mark of each syllable in it, and which each is */
interface Words {
  text: string
  places: SyllableAt[]
}

/** A chart, the chord of the sheet that each of its chords is, and its words, where they were found */
function tracedChart(
  score: Score,
  head: string,
  body: string,
  chords: ChordAt[],
  words: Words | null
): TracedChart {
  const marked = words?.text ?? body
  const places = words?.places ?? []
  return {
    chords,
    textAt: ({ bar, index }) => score.measures[bar]?.chords[index]?.text,
    change({ chords: changes, words: typed }) {
      const to = new Map(changes.map(each => [chordId(each), each.to]))
      for (const section of wordless(body)) {
        const own = section.map(n => chordId(chords[n] as ChordAt))
        if (own.length && own.every(each => to.get(each) === null)) to.set(own[0] as string, REST)
      }
      const next = (at: ChordAt, chord: string) => {
        const changed = to.get(chordId(at))
        return changed === undefined ? chord : changed
      }
      const written = chordsIn(body)
      const stays = (at: ChordAt) => to.get(chordId(at)) !== null
      const syllables = typedSyllables(typed)
      const text = withLineChords(changeMarked(marked, places, syllables), n =>
        next(chords[n] as ChordAt, written[n] as string)
      )
      return {
        chords: chords.filter(stays),
        bars: score.measures.map((measure, bar) =>
          measure.chords.map((_, index) => ({ bar, index })).filter(stays)
        ),
        score: changeSyllables(
          withChords(score, (chord, at) => next(at, chord)),
          syllables
        ),
        text: head + unmarked(text),
        words: words && { text: head + text, places },
      }
    },
  }
}

/** A sheet to lay a chart out by: its chords marked, and which of the score's own each mark is, if it has it still, and what that is */
interface Layout {
  sheet: Score
  names: (string | undefined)[]
  chordPlaces: (ChordAt | undefined)[]
}

/**
 * The scores to lay a chart out by, for those of the same notes: each as it is, chords and words, and then with the score's own chords, some of
 * which that one may not have
 */
function layouts(score: Score, sheets: Score[]): Layout[] {
  const layout = (sheet: Score): Layout => {
    const names: Layout['names'] = []
    const chordPlaces: Layout['chordPlaces'] = []
    const marked = withChords(sheet, (chord, { bar, index }) => {
      // (words written as chords are not drawn, and marked as one they would be)
      if (!isChord(chord)) return chord
      // (two can be at one time: they are in order)
      const { chords } = sheet.measures[bar] as ScoreMeasure
      const start = chords[index]?.start
      const nth = chords.slice(0, index).filter(each => each.start === start).length
      const own = (score.measures[bar] as ScoreMeasure).chords
      const at = [...own.keys()].filter(i => own[i]?.start === start)[nth]
      names.push(at === undefined ? undefined : own[at]?.text)
      return `C${chordPlaces.push(at === undefined ? undefined : { bar, index: at }) - 1}`
    })
    return { sheet: marked, names, chordPlaces }
  }
  return sheets.flatMap(sheet => {
    const words = withWordsOf(score, sheet)
    if (!words) return []
    return sheet === score ? [layout(score)] : [layout(sheet), layout(words)]
  })
}

/**
 * Find the chords and the words of a chart on the sheet it was made from. `charts` are the song's others, the most likely first: one of them gave
 * this one its line ends. `sheets` are those to lay it out by, the most likely first: where lines end goes by the words too, so a variant whose words were
 * changed is laid out by those of the one it was made from, which has the same notes. Null where none of them, and not the sheet alone, makes the chords it has: it was not made from this sheet, or was
 * edited since. Its words are not found where only its chords are
 */
export function traceChart(
  score: Score,
  text: string,
  charts: string[],
  sheets: Score[] = [score]
): TracedChart | null {
  const key = keyOfChart(text)
  const start = bodyAt(text)
  if (!key || start < 0) return null
  const [head, body] = [text.slice(0, start), text.slice(start)]
  const wanted = chordsIn(body).join(' ')

  let near: TracedChart | null = null
  for (const { sheet, names, chordPlaces } of layouts(score, sheets)) {
    const { score: made, places } = markSyllables(sheet)
    const syllable = (mark: number) => syllableAt(score, places[mark] as SyllableAt)
    for (const chordpro of [...new Set([...charts, null])]) {
      for (const lastRowLastPass of [false, true]) {
        const marks: number[] = []
        const chart = sheetChart(made, chordpro, { key, lastRowLastPass }).replace(
          CHORD,
          (all, name: string) => {
            const mark = Number(name.slice(1))
            // (one that has been taken out since)
            if (!chordPlaces[mark]) return ''
            marks.push(mark)
            return all
          }
        )
        if (marks.map(mark => names[mark]).join(' ') !== wanted) continue
        const words = markChart(body, chart, syllable)
        // (the same chords in other words: the chart it was laid out with has been put right since)
        if (!words && near) continue
        const chords = marks.map(mark => chordPlaces[mark] as ChordAt)
        near = tracedChart(
          score,
          head,
          body,
          chords,
          words === null ? null : { text: words, places }
        )
        if (words) return near
      }
    }
  }
  return near
}
