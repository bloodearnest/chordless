/**
 * Changing the chords and the words of a song on its lead sheet (docs/CHART_EDITOR.md, "Changing chords"): which chord of the sheet each chord of
 * the chart is, and the sheet and the chart with some of them, and some words (`sheet-words.ts`), changed. Only for a chart that was made from the sheet (`sheet-chart.ts`).
 *
 * Nothing is matched by how alike it is, and nothing is stored for it: the chart is made again with every chord of the sheet marked, and
 * the marks say where each chord went. What the chart was laid out with is not known, so each of the song's charts is tried, and the one
 * that makes the very chords and words the chart has is it. That is only to find them: the chart's own text is what is changed, a chord at a time. (One
 * made again after a chord is taken out can have its words elsewhere, as what is a line and which section some words are in goes by the chords on them.)
 */
import { keyOfChart } from '../chart/chart-details.ts'
import { isChord, sheetChart } from '../chart/sheet-chart.ts'
import type { Score, ScoreChord, ScoreEvent, ScoreMeasure } from './score.ts'
import {
  changeMarked,
  changeSyllables,
  markChart,
  type ShownSyllable,
  type SyllableChange,
  syllablesIn,
  typedSyllables,
  withWordsOf,
} from './sheet-words.ts'
import {
  markNumber,
  markOf,
  markSyllables,
  marksOf,
  type SyllableAt,
  syllableAt,
  unmarked,
} from './syllable-marks.ts'

/** A chord of the sheet: its bar (an index into the score's measures), and its place among the chords of that bar */
export interface SheetChordAt {
  bar: number
  index: number
}

/** A chord that the sheet has not, and a person added: when it is played, in quarter notes from the start of its bar */
export interface AddedChordAt {
  bar: number
  start: number
}

export type ChordAt = SheetChordAt | AddedChordAt

export const isAdded = <T extends ChordAt>(at: T): at is T & AddedChordAt => 'start' in at

/** A chord to put in the place of one of the sheet's, or to add to it, in the sheet's own key; null takes it out */
export type ChordChange = ChordAt & { to: string | null }

export interface TracedChart {
  /** The chord of the sheet that each chord of the chart is, in the order the chart writes them: one the sheet prints once can be sung more than once */
  chords: ChordAt[]
  /** What it shows on each note: none where its words were not found */
  readonly syllables: ShownSyllable[]
  /** What a chord of the sheet is: none for one that is added */
  textAt(at: ChordAt): string | undefined
  /** When a note is played, for a chord on it: the sheet's own where it has one there */
  chordOn(at: SyllableAt): ChordAt
  /** The sheet and its chart with these changes */
  change(changes: SheetChanges): ChangedChart
}

/** What is to be changed */
export interface SheetChanges {
  chords: ChordChange[]
  words: SyllableChange[]
}

/** A sheet and its chart with some chords and words changed, and which chord of the sheet before that each of theirs is */
export interface ChangedChart {
  score: Score
  text: string
  /** Those of the chart, in the order it writes them */
  chords: ChordAt[]
  /** What was changed: as it was asked, but for a chord that had to leave a bar of rest behind */
  changes: SheetChanges
  /** The text with the mark of each syllable of the sheet in it, and which each is: null where its words were not found */
  words: Words | null
}

/** What stands for a bar of rest, where a section with no words has no chord left: with none it would be no section */
const REST = 'N.C.'

const CHORD = /\[([^\]]*)\]/g
const CHORD_OR_MARK = /\[[^\]]*\]|[\u{F0000}-\u{FFFFD}]/gu
const chordsIn = (text: string) => [...text.matchAll(CHORD)].map(match => match[1] as string)

/** Where the sections of a chart made from a sheet start: what is before them is its details */
const bodyAt = (text: string) => text.search(/^\{comment:/m)

/** A name for a chord of the sheet, to keep things by */
export const chordId = (at: ChordAt): string =>
  isAdded(at) ? `${at.bar}@${Math.round(at.start * 1000)}` : `${at.bar}/${at.index}`

/** (a third of a beat is not quite the same once it is written and read) */
export const isSameTime = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3

const chordAt = (score: Score, { bar, index }: SheetChordAt) => score.measures[bar]?.chords[index]
const noteAt = (score: Score, { bar, voice, event }: SyllableAt) =>
  score.measures[bar]?.voices[voice]?.[event] as ScoreEvent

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
function withChords(
  score: Score,
  change: (text: string, at: SheetChordAt) => string | null
): Score {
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

/** The score with these chords too */
function withAdded(score: Score, added: (AddedChordAt & { text: string })[]): Score {
  if (!added.length) return score
  return {
    ...score,
    measures: score.measures.map((measure, bar) => {
      const own = added.filter(each => each.bar === bar)
      if (!own.length) return measure
      const chords = [...measure.chords, ...own.map(({ start, text }) => ({ start, text }))]
      return { ...measure, chords: chords.sort((a, b) => a.start - b.start) }
    }),
  }
}

/** Something of a chart that has its time on the sheet, a chord or a syllable, and where it is in the text */
interface Timed {
  section: number
  line: number
  at: number
  bar: number
  start: number
  isChord: boolean
}

const isBefore = (a: AddedChordAt, b: AddedChordAt) =>
  a.bar === b.bar ? a.start < b.start && !isSameTime(a.start, b.start) : a.bar < b.bar

/**
 * A marked chart with a chord more, wherever its bar is sung: on the first word at or after it, as the generator has it (`deriveSections`). (Another
 * verse can have no word where this one has: the chord is played there too.) With which chord of the sheet each of its chords is
 */
function placeAdded(score: Score, words: Words, chords: ChordAt[], added: AddedChordAt) {
  const lines = words.text.split('\n')
  let section = -1
  let n = 0
  const timed = lines.flatMap((text, line): Timed[] => {
    if (text.startsWith('{')) {
      if (text.startsWith('{comment:')) section++
      return []
    }
    return [...text.matchAll(CHORD_OR_MARK)].map(({ 0: sign, index }) => {
      const where = { section, line, at: index }
      if (sign.startsWith('[')) {
        const at = chords[n++] as ChordAt
        const start = isAdded(at) ? at.start : chordAt(score, at)?.start
        return { ...where, bar: at.bar, start: start as number, isChord: true }
      }
      const place = words.places[markNumber(sign)] as SyllableAt
      return { ...where, bar: place.bar, start: noteAt(score, place).start, isChord: false }
    })
  })
  const { ending } = score.measures[added.bar] as ScoreMeasure
  /** What the chord is before: the first of its section */
  const isFirst = (i: number) => timed[i - 1]?.section !== timed[i]?.section
  const leadsIn = (each: Timed, i: number) =>
    isFirst(i) && each.bar === added.bar && !isBefore(each, added)
  /** The sections that start in its bar: the end of it is theirs, and not that of the one that ends there */
  const startHere = new Set(
    timed.flatMap((each, i) => (isFirst(i) && each.bar === added.bar ? [each.section] : []))
  )
  const put: { line: number; at: number; text: string; before: number }[] = []
  const name = '[+]'
  let before = 0
  for (const [i, each] of timed.entries()) {
    // (always on a word that is sung with it)
    const isOn = !each.isChord && each.bar === added.bar && isSameTime(each.start, added.start)
    const isPut = put.some(({ line, at }) => line === each.line && at === each.at)
    if (!isPut && (isOn || leadsIn(each, i)))
      put.push({ line: each.line, at: each.at, text: name, before })
    if (each.isChord) before++
    if (!isBefore(each, added)) continue
    const next = isFirst(i + 1) ? undefined : timed[i + 1]
    const isIn = [each.bar, next?.bar].includes(added.bar)
    if (
      next
        ? isBefore(next, added) || (!isIn && ending)
        : !isIn || (startHere.size && !startHere.has(each.section))
    )
      continue
    // (after a line, where the next has a chord on its first word)
    const isAfter = !next || (next.line !== each.line && next.isChord)
    const { line, at } = isAfter ? { line: each.line, at: lines[each.line]?.length } : next
    put.push({ line, at: at as number, text: isAfter ? ` ${name}` : name, before })
  }
  const all = [...chords]
  for (const { line, at, text, before } of put.sort(
    (a, b) => b.before - a.before || b.line - a.line || b.at - a.at
  )) {
    const own = lines[line] as string
    lines[line] = own.slice(0, at) + text + own.slice(at)
    all.splice(before, 0, added)
  }
  return { words: { ...words, text: lines.join('\n') }, chords: all }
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
  const places = words?.places ?? []
  return {
    chords,
    get syllables() {
      return syllablesIn(words?.text ?? body, places)
    },
    textAt: at => (isAdded(at) ? undefined : chordAt(score, at)?.text),
    chordOn(at) {
      const { start } = noteAt(score, at)
      const { chords: own } = score.measures[at.bar] as ScoreMeasure
      const index = own.findIndex(each => isSameTime(each.start, start) && isChord(each.text))
      return index < 0 ? { bar: at.bar, start } : { bar: at.bar, index }
    },
    change({ chords: changes, words: typed }) {
      const to = new Map(changes.map(each => [chordId(each), each.to]))
      const added = changes.filter(isAdded).filter(each => each.to !== null)
      // (there are none to add where the words were not found)
      let all = { words: words ?? { text: body, places }, chords }
      for (const { bar, start } of added)
        all = placeAdded(score, all.words, all.chords, { bar, start })
      const marked = all.words.text
      for (const section of wordless(unmarked(marked))) {
        const own = section.map(n => chordId(all.chords[n] as ChordAt))
        if (own.length && own.every(each => to.get(each) === null)) to.set(own[0] as string, REST)
      }
      const next = (at: ChordAt, chord: string) => {
        const changed = to.get(chordId(at))
        return changed === undefined ? chord : changed
      }
      const written = chordsIn(marked)
      const stays = (at: ChordAt) => to.get(chordId(at)) !== null
      const syllables = typedSyllables(typed)
      const text = withLineChords(changeMarked(marked, places, syllables), n =>
        next(all.chords[n] as ChordAt, written[n] as string)
      )
      const changed = withAdded(
        withChords(score, (chord, at) => next(at, chord)),
        added.map(({ bar, start, to }) => ({ bar, start, text: to as string }))
      )
      return {
        chords: all.chords.filter(stays),
        score: changeSyllables(changed, syllables),
        text: head + unmarked(text),
        changes: {
          chords: changes.map(each => ({ ...each, to: to.get(chordId(each)) as string | null })),
          words: typed,
        },
        words: words && { text: head + text, places },
      }
    },
  }
}

/** A sheet to lay a chart out by: its chords marked, and which of the score's own each mark is, if it has it still, and what that is */
interface Layout {
  sheet: Score
  chordPlaces: (SheetChordAt | undefined)[]
  /** The score's own that it has none for: they were added since, and are put where they were then */
  added: SheetChordAt[]
}

/**
 * The scores to lay a chart out by, for those of the same notes: each as it is, chords and words, and then with the score's own chords, some of
 * which that one may not have
 */
function layouts(score: Score, sheets: Score[]): Layout[] {
  const layout = (sheet: Score): Layout => {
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
      return chord + markOf(chordPlaces.push(at === undefined ? undefined : { bar, index: at }) - 1)
    })
    const known = new Set(chordPlaces.flatMap(at => (at ? [chordId(at)] : [])))
    const added = score.measures.flatMap(({ chords }, bar) =>
      chords.flatMap(({ text }, index) =>
        isChord(text) && !known.has(chordId({ bar, index })) ? [{ bar, index }] : []
      )
    )
    return { sheet: marked, chordPlaces, added }
  }
  return sheets.flatMap(sheet => {
    const words = withWordsOf(score, sheet)
    if (!words) return []
    return sheet === score ? [layout(score)] : [layout(sheet), layout(words)]
  })
}

/**
 * Find the chords and the words of a chart on the sheet it was made from. `charts` are the song's others, the most likely first: one of them gave
 * this one its line ends. `sheets` are those to lay it out by, the most likely first: where lines end goes by the words too, so a version whose words were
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
  for (const { sheet, chordPlaces, added } of layouts(score, sheets)) {
    const { score: made, places } = markSyllables(sheet)
    const syllable = (mark: number) => syllableAt(score, places[mark] as SyllableAt)
    for (const chordpro of [...new Set([...charts, null])]) {
      for (const lastRowLastPass of [false, true]) {
        let chords: ChordAt[] = []
        let chart = sheetChart(made, chordpro, { key, lastRowLastPass }).replace(
          CHORD,
          (_all, name: string) => {
            const mark = markNumber(marksOf(name))
            const at = chordPlaces[mark]
            // (one that has been taken out since)
            if (!at) return ''
            chords.push(at)
            return `[${unmarked(name)}]`
          }
        )
        for (const at of added) {
          const { start } = chordAt(score, at) as ScoreChord
          const put = placeAdded(score, { text: chart, places }, chords, { bar: at.bar, start })
          chart = put.words.text
          chords = put.chords.map(each => (isAdded(each) ? at : each))
        }
        if (chords.map(at => chordAt(score, at as SheetChordAt)?.text).join(' ') !== wanted)
          continue
        const words = markChart(body, chart, syllable)
        // (the same chords in other words: the chart it was laid out with has been put right since)
        if (!words && near) continue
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
