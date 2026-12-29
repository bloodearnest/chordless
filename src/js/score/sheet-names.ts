/**
 * A lead sheet that names none of its sections, with its chart's names on it (docs/RECONCILE.md, "A sheet that names no sections"):
 * Our God He Reigns' sheet is one run of bars with no box over any of them, and its chart names seven sections. The words of each of the
 * chart's sections are found on the sheet, and a box with its name is put at the bar they start at, so that everything that reads
 * a sheet's boxes reads these. The order sung is still the sheet's own: its repeats, endings and jumps.
 *
 * It is all or nothing: a sheet that names any section, and one the chart's words do not place clearly, is given back as it is.
 * The score given is not changed, and neither is the MusicXML that is kept: the names are of this reading only.
 */
import { type ReadChart, type ReadSection, readChart } from '../chart/chart-read.ts'
import { partName, rowNames } from '../chart/section-label.ts'
import { lyricWords } from '../utils/lyric-words.ts'
import { isSungNote, type Score, type ScoreMeasure, type ScoreNote } from './score.ts'
import { isSingerMark, isTempoMark } from './score-directions.ts'
import { unmarked } from './syllable-marks.ts'

/** How much of a section's words (their letters) must be on the sheet, in order, for it to be there: a repeat the chart writes out is not */
const PLACED = 0.7
/** How much of the sheet's words must be in the sections placed: with less, the sheet sings something the chart does not name */
const COVERED = 0.85
/** What a letter passed over costs, on the sheet or in the chart, against one found */
const PASSED = 0.5

/** A word of a row of the sheet, and where it starts: the bar's index, and the beats from its start */
interface SheetWord {
  text: string
  bar: number
  start: number
}

/** A section of the chart: its label and its words */
interface Section {
  name: string
  words: string[]
}

/** A section found on the sheet: its row of words, and which of them it has, from and up to but not including `to` */
interface Place {
  section: Section
  row: number
  from: number
  to: number
  /** The letters found, less what was passed over */
  score: number
}

/** The names a chart made of a sheet with no names gives its sections (`sheet-chart.ts`): no name to put on a sheet */
const PLACEHOLDER = /^Section(?: \d+)?$/

const letters = (words: string[]) => words.reduce((sum, word) => sum + word.length, 0)

/** The notes of a measure that can have words, in the order they are sung */
const notesOf = (measure: ScoreMeasure): ScoreNote[] =>
  measure.voices
    .flat()
    .filter(isSungNote)
    .sort((a, b) => a.start - b.start)

/** The words of a row of the sheet, in the order it writes them, a word of more than one syllable put together */
function wordsOfRow(score: Score, row: number): SheetWord[] {
  const out: SheetWord[] = []
  let begun: SheetWord | null = null
  for (const [bar, measure] of score.measures.entries())
    for (const note of notesOf(measure)) {
      const syllable = unmarked(note.syllables[row] ?? '').trim()
      if (!syllable) continue
      begun ??= { text: '', bar, start: note.start }
      begun.text += syllable.replace(/-$/, '')
      if (syllable.endsWith('-')) continue
      const { start } = begun
      const at = begun.bar
      out.push(...lyricWords(begun.text).map(text => ({ text, bar: at, start })))
      begun = null
    }
  return out
}

const rowsOf = (score: Score): SheetWord[][] => {
  const notes = score.measures.flatMap(notesOf)
  const rows = notes.reduce((most, note) => Math.max(most, note.syllables.length), 0)
  return Array.from({ length: rows }, (_, row) => wordsOfRow(score, row))
}

/**
 * Where a section's words are best found from a word of the row on: its first word there, and the others after it in order. A word one
 * of them writes as two ("for ever") is the same word. Null where the first is not there, or too few of them are
 */
function placeFrom(section: Section, row: SheetWord[], from: number): Omit<Place, 'row'> | null {
  const { words } = section
  const total = letters(words)
  // (no more of the row than the section could be with as many words again passed over)
  const sheet = row.slice(from, from + words.length * 2).map(word => word.text)
  /** How many words of each make one word, the same, at these places: one and one, two and one, or one and two */
  const same = (i: number, k: number) =>
    (
      [
        [1, 1],
        [2, 1],
        [1, 2],
      ] as const
    ).find(
      ([a, b]) =>
        i + a <= words.length &&
        k + b <= sheet.length &&
        words.slice(i, i + a).join('') === sheet.slice(k, k + b).join('')
    )
  const first = same(0, 0)
  if (!first) return null
  /** The best way to each place in the two: the letters found, and those less what was passed over */
  const best = Array.from({ length: words.length + 1 }, () =>
    Array.from({ length: sheet.length + 1 }, () => ({ found: 0, score: Number.NEGATIVE_INFINITY }))
  )
  type Cell = { found: number; score: number }
  const at = (i: number, k: number) => (best[i] as Cell[])[k] as Cell
  const reach = (i: number, k: number, found: number, score: number) => {
    if (score > at(i, k).score) (best[i] as Cell[])[k] = { found, score }
  }
  const opening = letters(words.slice(0, first[0]))
  reach(first[0], first[1], opening, opening)
  for (let i = 1; i <= words.length; i++)
    for (let k = 1; k <= sheet.length; k++) {
      const { found, score } = at(i, k)
      if (score === Number.NEGATIVE_INFINITY) continue
      if (i < words.length) reach(i + 1, k, found, score - PASSED * letters([words[i] as string]))
      if (k < sheet.length) reach(i, k + 1, found, score - PASSED * letters([sheet[k] as string]))
      const step = same(i, k)
      if (!step) continue
      const more = letters(words.slice(i, i + step[0]))
      reach(i + step[0], k + step[1], found + more, score + more)
    }
  let to = 1
  for (let k = 2; k <= sheet.length; k++)
    if (at(words.length, k).score > at(words.length, to).score) to = k
  const { found, score } = at(words.length, to)
  return found >= PLACED * total ? { section, from, to: from + to, score } : null
}

/** Where the sections are on the sheet, the best found first, no two in the same words */
function placesOf(sections: Section[], rows: SheetWord[][]): Place[] {
  const found = sections.flatMap(section =>
    rows.flatMap((words, row) =>
      words.flatMap((_, from) => {
        const place = placeFrom(section, words, from)
        return place ? [{ ...place, row }] : []
      })
    )
  )
  const places: Place[] = []
  for (const place of found.sort((a, b) => b.score - a.score || a.from - b.from))
    if (places.every(p => p.row !== place.row || p.to <= place.from || p.from >= place.to))
      places.push(place)
  return places
}

/** The bar a section's box is over: the one its words start in, or the next, where they start in the last beat of one or in a pickup bar */
function boxBar(score: Score, { bar, start }: SheetWord): number {
  const measure = score.measures[bar] as ScoreMeasure
  const lead = bar === 0 && !measure.full
  return lead || start >= (measure.beats * 4) / measure.beatType - 1 ? bar + 1 : bar
}

/** The name of a box over a row of words for each of these sections: "Verse 1 & Verse 2" */
const nameOf = (names: string[]) => names.join(' & ')

/** Whether the rows of a box with that name are read as those sections (`rowNames`) */
const isReadAs = (names: string[]) => {
  const read = rowNames(nameOf(names), names.length)
  return names.every((name, i) => read[i] === name)
}

const withBoxes = (score: Score, boxes: Map<number, string[]>): Score => ({
  ...score,
  measures: score.measures.map((measure, bar) => {
    const names = boxes.get(bar)
    return names ? { ...measure, section: nameOf(names) } : measure
  }),
})

/** The boxes of the sheet a chart was made from, as it names them: each of its sections says which part of the sheet it is */
function boxesOfMade(sections: ReadSection[]): Map<number, string[]> {
  const boxes = new Map<number, string[]>()
  const made = sections.flatMap(({ part, label }) => (part && label ? [{ part, label }] : []))
  if (made.some(({ label }) => PLACEHOLDER.test(label.text))) return boxes
  for (const { part, label } of made.sort((a, b) => a.part.row - b.part.row)) {
    const rows = boxes.get(part.bar - 1) ?? []
    // (one a person copied is the part once)
    if (rows.length < part.row) boxes.set(part.bar - 1, [...rows, label.text])
  }
  return boxes
}

const textOf = (section: ReadSection) =>
  section.lines
    .map(line => line.pieces.map(piece => (piece.type === 'words' ? piece.text : '')).join(''))
    .join(' ')
    // (a word the chords split, "Je - sus": as `song-form.ts` reads it)
    .replace(/(\p{L})\s+-\s+(\p{L})/gu, '$1$2')

/** The chart's sections as they are looked for: each with those that go on from it (`~~`), by the name its label gives. Null where one has none, or is named for two */
function sectionsOf(chart: ReadChart): Section[] | null {
  const sections: Section[] = []
  for (const section of chart.sections) {
    const last = sections.at(-1)
    const words = section.chordsOnly ? [] : lyricWords(textOf(section))
    const [part, ...others] = section.label?.parts ?? []
    if (section.label?.continues && last) last.words.push(...words)
    else if (part && !others.length) sections.push({ name: partName(part), words })
    else return null
  }
  return sections
}

/** The boxes of a sheet by where the words of the chart's sections are on it; none where they do not place every one that is sung */
function boxesByWords(score: Score, sections: Section[]): Map<number, string[]> {
  const boxes = new Map<number, string[]>()
  const rows = rowsOf(score)
  const wordAt = (row: number, k: number) => (rows[row] as SheetWord[])[k] as SheetWord
  // (a section the chart writes again is the one it wrote first)
  const sung = sections.filter(
    (section, i) =>
      section.words.length &&
      sections.findIndex(each => each.words.join('') === section.words.join('')) === i
  )
  const places = placesOf(sung, rows)
  if (!sung.every(section => places.some(place => place.section === section))) return boxes
  const all = letters(rows.flat().map(word => word.text))
  const covered = places.map(({ row, from, to }) =>
    letters((rows[row] as SheetWord[]).slice(from, to).map(word => word.text))
  )
  if (covered.reduce((sum, each) => sum + each, 0) < COVERED * all) return boxes

  const placed = places
    .map(place => ({
      ...place,
      bar: boxBar(score, wordAt(place.row, place.from)),
      last: wordAt(place.row, place.to - 1).bar,
    }))
    .sort((a, b) => a.bar - b.bar || a.row - b.row)
  // (rows sung to the same bars start at the same one, a row each from the first: a box is over all of its rows)
  for (const { bar, last, row, section } of placed) {
    const under = placed.filter(each => each.bar <= last && each.last >= bar)
    if (under.some(each => each.row !== row && each.bar !== bar)) return new Map()
    const names = boxes.get(bar) ?? []
    if (names.length !== row) return new Map()
    boxes.set(bar, [...names, section.name])
  }
  if (![...boxes.values()].every(isReadAs)) return new Map()

  // A section with no words is the bars with none after the section the chart writes it after, up to the next
  const wordless = (bar: number) =>
    bar < score.measures.length && !rows.some(row => row.some(word => word.bar === bar))
  let before: Section | null = null
  for (const section of sections) {
    if (section.words.length) {
      before = section
      continue
    }
    const name = before?.words.join('')
    const starts = before
      ? placed.filter(place => place.section.words.join('') === name).map(place => place.last + 1)
      : [0]
    const bar = starts.find(start => wordless(start) && !boxes.has(start))
    if (bar !== undefined) boxes.set(bar, [section.name])
  }
  return boxes
}

/**
 * The score with its chart's names over its sections, where it names none itself and the chart names at least two; else the score
 * given, the same object
 */
export function namedByChart(score: Score, chordpro: string): Score {
  const isName = ({ section }: ScoreMeasure) =>
    section && !isTempoMark(section) && !isSingerMark(section)
  if (score.measures.some(isName)) return score
  const chart = readChart(chordpro)
  const made = chart.sections.some(section => section.part)
  const sections = made ? null : sectionsOf(chart)
  const boxes = made
    ? boxesOfMade(chart.sections)
    : sections
      ? boxesByWords(score, sections)
      : new Map<number, string[]>()
  return new Set([...boxes.values()].flat()).size < 2 ? score : withBoxes(score, boxes)
}
