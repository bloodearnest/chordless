/**
 * Changing the chords of a song on its lead sheet (docs/CHART_EDITOR.md, "Changing chords"): which chord of the sheet each chord of the
 * chart is, and the sheet and the chart with some of them changed. Only for a chart that was made from the sheet (`sheet-chart.ts`).
 *
 * Nothing is matched by how alike it is, and nothing is stored for it: the chart is made again with every chord of the sheet marked, and
 * the marks say where each chord went. What the chart was laid out with is not known, so each of the song's charts is tried, and the one
 * that makes the very chords the chart has is it. That is only to find them: the chart's own text is what is changed, a chord at a time. (One
 * made again after a chord is taken out can have its words elsewhere, as what is a line and which section some words are in goes by the chords on them.)
 */
import { keyOfChart } from './chart-details.ts'
import type { Score } from './score.ts'
import { isChord, sheetChart } from './sheet-chart.ts'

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
  change(changes: ChordChange[]): ChangedChart
}

/** A sheet and its chart with some chords changed, and which chord of the sheet before that each of theirs is */
export interface ChangedChart {
  score: Score
  text: string
  /** Those of the chart, in the order it writes them */
  chords: ChordAt[]
  /** Those of each bar of the sheet */
  bars: ChordAt[][]
}

/** A chord that is shown, and can be pressed: which of the sheet's it is, and whether it was changed */
export interface ChordPlace {
  at: ChordAt
  changed: boolean
}

/** A song with the changes in it, and which chord of the sheet each one shown is */
export interface ShownChords {
  text: string
  score: Score
  /** The chords of the chart, in the order it writes them */
  inText: ChordPlace[]
  /** The nth chord of a bar of the sheet, as the bar grid has them (it draws no words that are written as chords) */
  inBar(bar: number, nth: number): ChordPlace | undefined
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

/** A chart, and the chord of the sheet that each of its chords is */
const tracedChart = (score: Score, head: string, body: string, chords: ChordAt[]): TracedChart => ({
  chords,
  textAt: ({ bar, index }) => score.measures[bar]?.chords[index]?.text,
  change(changes) {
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
    return {
      chords: chords.filter(stays),
      bars: score.measures.map((measure, bar) =>
        measure.chords.map((_, index) => ({ bar, index })).filter(stays)
      ),
      score: withChords(score, (chord, at) => next(at, chord)),
      text: head + withLineChords(body, n => next(chords[n] as ChordAt, written[n] as string)),
    }
  },
})

/**
 * Find the chords of a chart on the sheet it was made from. `charts` are the song's others, the most likely first: one of them gave this
 * one its line ends. Null where none of them, and not the sheet alone, makes the chords it has: it was not made from this sheet, or was edited since
 */
export function traceChart(score: Score, text: string, charts: string[]): TracedChart | null {
  const key = keyOfChart(text)
  const start = bodyAt(text)
  if (!key || start < 0) return null
  const [head, body] = [text.slice(0, start), text.slice(start)]
  const wanted = chordsIn(body).join(' ')

  const places: ChordAt[] = []
  const names: string[] = []
  const marked = withChords(score, (chord, at) => {
    // (words written as chords are not drawn, and marked as one they would be)
    if (!isChord(chord)) return chord
    names.push(chord)
    return `C${places.push(at) - 1}`
  })

  let near: TracedChart | null = null
  for (const chordpro of [...new Set([...charts, null])]) {
    for (const lastRowLastPass of [false, true]) {
      const options = { key, lastRowLastPass }
      const made = sheetChart(marked, chordpro, options)
      const marks = chordsIn(made).map(mark => Number(mark.slice(1)))
      if (marks.map(mark => names[mark]).join(' ') !== wanted) continue
      const traced = tracedChart(
        score,
        head,
        body,
        marks.map(mark => places[mark] as ChordAt)
      )
      const same = made.replace(CHORD, (_, mark: string) => `[${names[Number(mark.slice(1))]}]`)
      if (same.trimEnd() === body.trimEnd()) return traced
      // (the same chords on other lines: the chart it was laid out with has been put right since)
      near ??= traced
    }
  }
  return near
}
