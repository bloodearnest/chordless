/**
 * A song of a setlist drawn in the structure a leader set for it (docs/RECONCILE.md, "Structures"): the parts the structure names, in
 * its order, and nothing else. A chart's structure draws the chart's own parts, with its names, words and chords. A lead sheet's draws
 * the lead sheet's: its names, and the words and chords written in it, for which the chart lends only the breaks between lines and the
 * spelling (`reconcileChordPro`). An edited one draws whichever of the two it was edited from.
 *
 * Each step names the exact part sung (`FormDocument`), so nothing is matched here by its name or its words. Where a step cannot be
 * drawn exactly, there is no drawing, and the song is shown as its chart is written: a part that is not in the song's form (or not
 * drawn from the lead sheet), a chart whose sections are not where the form has them, a lead sheet that is not on the device, or is
 * not the one the form was worked out from.
 *
 * Loaded only for a song that has a structure: it brings the code that reads words and chords out of a lead sheet with it.
 */
import type {
  ChartLine,
  ChartSection,
  ChartSegment,
  ParsedChart,
  ScoreRecord,
} from './data-types.ts'
import { type DerivedSection, deriveSections } from './derive-chordpro.ts'
import { reconcileChordPro } from './reconcile-chordpro.ts'
import type { Score, ScoreMeasure } from './score.ts'
import { wordsOf } from './score-section.ts'
import { scoreWithKey } from './score-shown.ts'
import { type SheetSection, sheetSections } from './score-structure.ts'
import type { SetlistStructure } from './setlist-structure.ts'
import type { ChartPart, FormDocumentSection, SheetPart } from './song-form-document.ts'
import { formOf, partsOf } from './song-structures.ts'
import {
  getKeyOffset,
  parseChord,
  transposeChordBySemitones,
  transposeKeyName,
} from './transpose.ts'
import { sha256Hex } from './utils/bytes.ts'

/** A section to draw (an index into the drawing's sections), and how many times in a row it is sung there */
export interface DrawnStep {
  index: number
  times: number
}

/** A part of the lead sheet that is drawn, and where */
export interface DrawnPart {
  /** Its index in the drawing's sections */
  index: number
  /** The section of the chart it is, by its index in the chart; null for one the chart has not */
  home: number | null
  box: number
  row: number
}

export interface Drawing {
  /**
   * The song's chart, or for the lead sheet's parts: the chart's sections with the sheet's part in place of each that is one (so that
   * what a person set for a section of the song is still of that section), then the sheet's other parts
   */
  parsed: ParsedChart
  order: DrawnStep[]
  /** The lead sheet's parts, where they are what is drawn; null where it is the chart's */
  sheet: {
    parts: DrawnPart[]
    /** Sections of the chart that go on from another (`~~`), each with that other: the sheet's part is both */
    absorbed: [index: number, home: number][]
  } | null
}

export interface DrawingSource {
  structure: SetlistStructure | undefined
  form?: unknown
  /** The song's chart, in the key it is shown in */
  parsed: ParsedChart
  sourceText: string
  originalKey: string | null | undefined
  currentKey: string | null | undefined
}

/** The sections of a chart a part of it is, in its form (`ChartPart.at`): the first labelled as the part is */
const isWhere = (part: ChartPart, sections: ChartSection[]) =>
  part.at.length > 0 &&
  part.at.every(index => sections[index]) &&
  ((sections[part.at[0] as number] as ChartSection).label ?? '').trim() === part.label.trim()

/** Kinds of section with nothing to sing: how one only the lead sheet has is told from a part of the song with words of its own */
const INSTRUMENTAL: ReadonlySet<string> = new Set([
  'intro',
  'instrumental',
  'interlude',
  'turnaround',
  'riff',
])

const hasWords = (sections: (ChartSection | undefined)[]) =>
  sections.some(section =>
    section?.lines.some(line => wordsOf(line.segments.map(s => s.lyrics).join('')).length > 0)
  )

/** Steps as they are drawn: the same part again straight after itself is drawn once, with its times */
function orderOf(steps: string[], sectionsOf: (id: string) => number[]): DrawnStep[] {
  const order: DrawnStep[] = []
  let times = 0
  steps.forEach((id, i) => {
    times = id === steps[i - 1] ? times + 1 : 1
    if (id === steps[i + 1]) return
    // (a part of more than one section has its times after the first's title)
    order.push(...sectionsOf(id).map((index, at) => ({ index, times: at ? 1 : times })))
  })
  return order
}

/** Whether a chord of the sheet is one: words can be written as chords (a second set of words above the first), which are not drawn */
const isChord = (text: string) => {
  // (parseChord takes no text for a sign that is not a chord, and it is not one either)
  if (!text) return false
  const { isValid, isSpecial } = parseChord(text)
  return isValid || isSpecial
}

/** Lines of the sheet as the chart's are kept: a segment for each chord, with the words up to the next */
function linesOf(section: DerivedSection, chordOf: (text: string) => ChartSegment): ChartLine[] {
  /** Chords with no words under them, a space between them */
  const alone = (written: string[]) => {
    const chords = written.filter(isChord)
    return chords.map((chord, i) => ({
      ...chordOf(chord),
      lyrics: i < chords.length - 1 ? ' ' : '',
    }))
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
      segments.push(...chords.map(chordOf))
      const last = segments.at(-1)
      if (last) last.lyrics += text
      else segments.push({ chord: '', lyrics: text })
    }
    lines.push(segments)
  }
  playOn(section.after ?? [])
  for (const line of lines) {
    const end = line.at(-1)
    if (end) end.lyrics = end.lyrics.trimEnd()
  }
  return lines.map(segments => ({ segments }))
}

/** The key a box of the sheet is in, where the sheet has changed key by it: the song's moved as far as the key signature has */
function keyOf(
  score: Score,
  box: SheetSection,
  key: string | null | undefined
): string | undefined {
  const fifthsAt = (index: number) => (score.measures[index] as ScoreMeasure).fifths
  const fifths = fifthsAt(box.from) - fifthsAt(0)
  return key && fifths ? transposeKeyName(key, (((fifths * 7) % 12) + 12) % 12) : undefined
}

/** The drawing of a chart's structure: its own sections, in the structure's order */
function chartDrawing(
  steps: string[],
  parts: Map<string, ChartPart>,
  parsed: ParsedChart
): Drawing {
  return { parsed, order: orderOf(steps, id => (parts.get(id) as ChartPart).at), sheet: null }
}

/** The drawing of a lead sheet's structure: the sheet's parts, in the structure's order */
function sheetDrawing(
  source: DrawingSource,
  steps: string[],
  sung: { part: SheetPart; section: FormDocumentSection; name: string }[],
  chart: Map<string, ChartPart>,
  sheet: { melody: Score; key: string }
): Drawing | null {
  const { parsed, sourceText, currentKey } = source
  const { melody } = sheet
  const boxes = sheetSections(melody)
  const read = reconcileChordPro(
    deriveSections(melody, { forDrawing: sung.map(({ part: { box, row } }) => ({ box, row })) }),
    sourceText
  )
  const shift = getKeyOffset(sheet.key, currentKey)
  const sections = [...parsed.sections]
  const parts: DrawnPart[] = []
  const absorbed: [number, number][] = []
  const indexes = new Map<string, number>()
  const taken = new Set<number>()
  for (const { part, section, name } of sung) {
    const found = read.find(each => each.box === part.box && each.row === part.row)
    if (!found) continue
    const own = part.part === null ? undefined : chart.get(part.part)
    const home = own?.at[0] ?? null
    const key = keyOf(melody, boxes[part.box] as SheetSection, currentKey)
    const lines = linesOf(found, text => ({
      ...transposeChordBySemitones(text, shift, key ?? currentKey ?? null),
      lyrics: '',
    }))
    // (words over a part the song has none in, a singer's own on the recording the sheet was written from: kept, not shown at first)
    const wordless = own
      ? !hasWords(own.at.map(index => parsed.sections[index]))
      : INSTRUMENTAL.has(section.kind)
    const drawn: ChartSection = {
      type: 'section',
      label: name,
      ...(key ? { key } : {}),
      ...(wordless && found.lyrical ? { chordsOnly: true as const } : {}),
      lines,
    }
    let index: number
    if (own && home !== null && !taken.has(home)) {
      taken.add(home)
      index = home
      sections[home] = drawn
      for (const at of own.at.slice(1)) absorbed.push([at, home])
    } else index = sections.push(drawn) - 1
    indexes.set(part.id, index)
    parts.push({ index, home, box: part.box, row: part.row })
  }
  if (!steps.every(id => indexes.has(id))) return null
  return {
    parsed: { ...parsed, sections },
    order: orderOf(steps, id => [indexes.get(id) as number]),
    sheet: { parts, absorbed },
  }
}

/**
 * A song as its structure in the setlist draws it, or null where it has none, or it cannot be drawn exactly. `record` gives the song's
 * lead sheet: it is asked for only where the structure is the sheet's
 */
export async function drawingOf(
  source: DrawingSource,
  record: () => Promise<ScoreRecord | undefined>
): Promise<Drawing | null> {
  const form = formOf(source.form)
  const steps = source.structure?.steps
  if (!form || !steps?.length) return null
  const chart = new Map(form.sections.flatMap(s => s.chart).map(part => [part.id, part]))
  // (the chart was changed since the form was worked out, and its sections with it)
  if (![...chart.values()].every(part => isWhere(part, source.parsed.sections))) return null
  if (steps.every(id => chart.has(id))) return chartDrawing(steps, chart, source.parsed)

  const names = new Map(partsOf(form).sheet.map(part => [part.id, part.name]))
  if (!steps.every(id => names.has(id))) return null
  const kept = await record()
  const sheet = scoreWithKey(kept, source.originalKey)
  if (!kept || !sheet || form.made.sheet !== (await sha256Hex(kept.xml))) return null
  const sung = form.sections.flatMap(section =>
    section.sheet.flatMap(part => {
      const name = names.get(part.id)
      return name === undefined ? [] : [{ part, section, name }]
    })
  )
  return sheetDrawing(source, steps, sung, chart, sheet)
}
