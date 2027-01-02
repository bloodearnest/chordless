/**
 * The chart a lead sheet's version of a song shows (`docs/DERIVED_CHARTS.md`, "The generator"): the sheet's own sections, by its own names,
 * with every chord it has and the words each section sings, as ChordPro.
 *
 * Each section says which part of the sheet it was made from (`SHEET_PART`), so that the song's form has it bound exactly (`bindMade`,
 * `form-binding.ts`), with nothing to work out from its name or its words.
 *
 * This is not the text the difference detector compares with the song's ChordPro (`toChordPro`): that one leaves out what a chart
 * leaves out, and is what the detector was measured with.
 */
import type { ChartSegment } from '../data-types.ts'
import type { Score, ScoreMeasure } from '../score/score.ts'
import { isSingerMark, isTempoMark } from '../score/score-directions.ts'
import {
  goesThrough,
  isAlternateRow,
  isPickupRow,
  playSteps,
  type SheetSection,
  sheetSections,
  sings,
} from '../score/score-structure.ts'
import { namedByChart } from '../score/sheet-names.ts'
import { unmarked } from '../score/syllable-marks.ts'
import { type DerivedSection, deriveSections, type SheetRow } from './derive-chordpro.ts'
import type { Binding } from './form-binding.ts'
import { CHORDS_ONLY, SHEET_PART } from './parser.ts'
import { indexChart, type LaidOutSection, reconcileChordPro } from './reconcile-chordpro.ts'
import { boxLabel, CLOSING, INSTRUMENTAL, rowNames } from './section-label.ts'
import { goesOf } from './song-form-document.ts'
import { parseChord, transposeKeyName } from './transpose.ts'

/** The most bars before the first box with a name that are the first words of its section, not a section */
const LEAD_IN_BARS = 2

/** Whether a chord of the sheet is one: words can be written as chords (a second set of words above the first), which are not drawn */
export const isChord = (text: string) => {
  // (parseChord takes no text for a sign that is not a chord, and it is not one either)
  if (!text) return false
  const { isValid, isSpecial } = parseChord(unmarked(text))
  return isValid || isSpecial
}

/**
 * Take the marks off the end of a line (a full stop, a comma): a sheet writes its words as sentences, and has them where a chart has a new
 * line. Those within a line stay, and so do a quotation's end, a bracket and an apostrophe ("singin'")
 */
function trimMarks(line: ChartSegment[]): void {
  for (const segment of [...line].reverse()) {
    segment.lyrics = segment.lyrics.replace(/[^\p{L}\p{M}\p{N}]+$/u, end =>
      end.replace(/\s*[.,;:!?…–—]/g, '')
    )
    // (chords played after the last word have none of their own)
    if (/[\p{L}\p{N}]/u.test(segment.lyrics)) return
  }
}

/**
 * The full stops and semicolons within a line as commas, which is how a chart is written: a sheet writes its words as sentences. None is needed
 * before a closing bracket, and dots in a row are not a full stop
 */
function commasWithin(line: ChartSegment[]): void {
  for (const segment of line)
    segment.lyrics = segment.lyrics
      .replace(/(?<!\.)[.;](?=\))/g, '')
      .replace(/(?<!\.)[.;](?=["”’']*(?:\s|$))/g, ',')
}

/** Lines of the sheet as a chart's are kept: a segment for each chord, as the sheet writes it, with the words up to the next */
function linesOfPart(section: DerivedSection): ChartSegment[][] {
  /** Chords with no words under them, a space between them */
  const alone = (written: string[]): ChartSegment[] => {
    const chords = written.filter(isChord)
    return chords.map((chord, i) => ({ chord, lyrics: i < chords.length - 1 ? ' ' : '' }))
  }
  const lines: ChartSegment[][] = []
  /** Chords played after a line's last word: one or two are the end of the line, more are a line, or lines, of their own */
  const playOn = (written: string[][]) => {
    const chords = written.map(line => line.filter(isChord)).filter(line => line.length)
    const last = lines.at(-1)
    if (!last || chords.flat().length > 2) return void lines.push(...chords.map(alone))
    const end = last.at(-1)
    if (end && chords.length) end.lyrics = `${end.lyrics.trimEnd()} `
    last.push(...alone(chords.flat()))
  }
  for (const [i, words] of section.lines.entries()) {
    if (!section.lyrical) {
      lines.push(alone(words.map(word => word.chord)))
      continue
    }
    const segments: ChartSegment[] = []
    for (const [k, { chord, text }] of words.entries()) {
      const chords = chord.split(' ').filter(isChord)
      // (of the chords before a line's first word, the last is the word's: the others are played while the line before ends)
      if (i > 0 && k === 0 && chords.length > 1) playOn([chords.splice(0, chords.length - 1)])
      segments.push(...chords.map(each => ({ chord: each, lyrics: '' })))
      const last = segments.at(-1)
      if (last) last.lyrics += text
      else segments.push({ chord: '', lyrics: text })
    }
    lines.push(segments)
  }
  playOn(section.after ?? [])
  for (const line of lines) {
    trimMarks(line)
    commasWithin(line)
    const end = line.at(-1)
    if (end) end.lyrics = end.lyrics.trimEnd()
  }
  return lines
}

/** The key a box of the sheet is in, where the sheet has changed key by it: the song's moved as far as the key signature has */
export function keyOfBox(
  score: Score,
  box: SheetSection,
  key: string | null | undefined
): string | undefined {
  const fifthsAt = (index: number) => (score.measures[index] as ScoreMeasure).fifths
  const fifths = fifthsAt(box.from) - fifthsAt(0)
  return key && fifths ? transposeKeyName(key, (((fifths * 7) % 12) + 12) % 12) : undefined
}

/** A box's name, or none for a tempo or a mark of who sings that an older reading of a sheet has as one */
const nameOfBox = ({ name }: SheetSection) => (isTempoMark(name) || isSingerMark(name) ? '' : name)

/**
 * Whether a row of words below a box's first is a section: not other words for the rows above it, nor a pickup into the next box, nor
 * one whose only words are before the box (Man Of Sorrows: the second verse's own word into the chorus)
 */
const isSection = (score: Score, box: SheetSection, row: number) =>
  sings(score, box, row) && !isAlternateRow(score, box, row) && !isPickupRow(score, box, row)

/**
 * The parts of a sheet: each box's rows of words that are sections, and one for each section a box with one row of words is named for,
 * where it is played as often ("CHORUS 1 & 2" with a repeat half way through it: `deriveSections`)
 */
function partsOfSheet(score: Score, boxes: SheetSection[], read: DerivedSection[]): SheetRow[] {
  const steps = playSteps(score)
  return boxes.flatMap((box, index) => {
    const rows = read
      .filter(section => section.box === index)
      .map(section => section.row)
      .filter(row => !row || isSection(score, box, row))
    const { parts, together } = boxLabel(nameOfBox(box))
    const split =
      rows.length === 1 &&
      parts.length > 1 &&
      !together &&
      parts.every(part => part.kind !== 'other') &&
      goesThrough(steps, index).length >= parts.length
    return (split ? parts.map((_, k) => k) : rows).map(row => ({ box: index, row }))
  })
}

const wordsIn = (section: DerivedSection) =>
  section.lines
    .flat()
    .map(word => unmarked(word.text))
    .join('')

/** A section of the chart as ChordPro */
interface Written {
  name: string
  /** Where it is on the sheet: the bar its box starts at and its row of words, from 1 */
  part: string
  /** The key to change to before it: the one it is in, where the section before it is in another */
  key: string | undefined
  chordsOnly: boolean
  lines: ChartSegment[][]
}

const textOf = ({ name, part, key, chordsOnly, lines }: Written) =>
  [
    `{comment: ${name}}`,
    `{${SHEET_PART}: ${part}}`,
    ...(key ? [`{keychange: ${key}}`] : []),
    ...(chordsOnly ? [`{${CHORDS_ONLY}: yes}`] : []),
    ...lines.map(line =>
      line.map(({ chord, lyrics }) => (chord ? `[${chord}]${lyrics}` : lyrics)).join('')
    ),
  ].join('\n')

/** A section of the chart, by its box of the sheet and the row of words under it */
interface Placed extends Omit<Written, 'key'> {
  box: number
  row: number
}

/**
 * The sections in the order the sheet first sings them, each still once: a verse's row of words is where that verse is sung, not beside
 * the other rows of its box (All Hail King Jesus: verses 1 and 2, the pre-chorus, the chorus, and then verse 3). A section the sheet
 * never comes to stays after the one it is written after.
 */
function asSung(score: Score, written: Placed[], leadIn: boolean): Placed[] {
  const bindings: Binding[] = written.map(({ box, row }) => ({
    box,
    row,
    section: null,
    variant: null,
    by: 'made',
    sure: true,
    score: 1,
  }))
  if (leadIn) bindings.unshift({ ...(bindings[0] as Binding), box: 0, row: 0, by: 'lead-in' })
  const closes = (box: number) =>
    written.some(
      each => each.box === box && boxLabel(each.name).parts.some(({ kind }) => CLOSING.has(kind))
    )
  const order = new Set<Placed>()
  for (const go of goesOf(score, bindings, closes)) {
    const section = written.find(each => each.box === go.box && each.row === go.row)
    if (section) order.add(section)
  }
  const sung = [...order]
  for (const [i, section] of written.entries())
    if (!order.has(section)) sung.splice(sung.indexOf(written[i - 1] as Placed) + 1, 0, section)
  return sung
}

/**
 * The ChordPro of a lead sheet, written in `key` (the key the sheet is in). `chordpro` is the song's own, where it has one: only its
 * line ends and its spelling are taken (`reconcileChordPro`), its names for a sheet that has none (`namedByChart`), and what it has no words for: words over an instrumental that are
 * nowhere in it are a singer's own, on the recording the sheet was written from. They are kept, and shown when they are asked for.
 */
export function sheetChart(
  sheet: Score,
  chordpro: string | null,
  { key, lastRowLastPass = false }: { key: string; lastRowLastPass?: boolean }
): string {
  const score = chordpro === null ? sheet : namedByChart(sheet, chordpro)
  const boxes = sheetSections(score)
  const wanted = partsOfSheet(score, boxes, deriveSections(score, { lastRowLastPass }))
  const drawn = deriveSections(score, { lastRowLastPass, forDrawing: wanted })
  const read: LaidOutSection[] = chordpro === null ? drawn : reconcileChordPro(drawn, chordpro)
  const sungIn = new Set(
    chordpro === null
      ? []
      : indexChart(chordpro)
          .sections.filter(section => section.lines.length)
          .flatMap(section => boxLabel(section.label).parts.map(part => part.kind))
  )
  // (the first words of the first section, written before its box: with no name over them, and a bar or two)
  const [first] = boxes
  const before = read[0]
  const leadIn =
    first && before?.box === 0 && before.lyrical && !nameOfBox(first) && boxes.length > 1
      ? first.to - first.from <= LEAD_IN_BARS && before
      : false
  const written = boxes.flatMap((box, index): Placed[] => {
    const all = read.filter(section => section.box === index && section !== leadIn)
    // (a box named for two sections that sing the same each time is one)
    const same = new Set(all.map(wordsIn)).size === 1
    const parts = same ? all.slice(0, 1) : all
    const name = nameOfBox(box)
    const kinds = boxLabel(name).parts.map(part => part.kind)
    const instrumental = kinds.length > 0 && kinds.every(kind => INSTRUMENTAL.has(kind))
    // (a sheet with no name over a box, as a hymn of one part has none: the song's own chart may have one, and else words are a verse)
    const unnamed = parts[0]?.lyrical ? 'VERSE' : index === 0 ? 'INTRO' : 'Section'
    const names = name
      ? rowNames(name, parts.length)
      : rowNames(unnamed, parts.length).map((each, i) => parts[i]?.chartLabel || each)
    return parts.map((section, i) => ({
      box: index,
      row: section.row,
      name: names[i] as string,
      part: `${box.from + 1}/${section.row + 1}`,
      chordsOnly:
        instrumental &&
        section.lyrical &&
        section.chartLabel == null &&
        !kinds.some(kind => sungIn.has(kind)),
      lines: [
        ...(leadIn && index === 1 && i === 0 ? linesOfPart(leadIn) : []),
        ...linesOfPart(section),
      ],
    }))
  })
  let inKey = key
  return asSung(score, written, Boolean(leadIn))
    .map(section => {
      const now = keyOfBox(score, boxes[section.box] as SheetSection, key) ?? key
      const changed = now !== inKey
      inKey = now
      return `${textOf({ ...section, key: changed ? now : undefined })}\n`
    })
    .join('\n')
}
