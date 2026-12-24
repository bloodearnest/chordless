/**
 * A song of a setlist drawn in the structure a leader set for it (docs/RECONCILE.md, "Structures"): the parts the structure names, in
 * its order, and nothing else. A chart's structure draws the chart's own parts, with its names, words and chords. A lead sheet's draws
 * the lead sheet's: its names, and the words and chords written in it, for which the chart lends only the breaks between lines and the
 * spelling (`reconcileChordPro`). An edited one draws whichever of the two it was edited from. Where the chart was made from the lead
 * sheet (`sheet-chart.ts`) its sections are the sheet's parts, already written, and are drawn as they are.
 *
 * Each step names the exact part sung (`FormDocument`), so nothing is matched here by its name or its words. Where a step cannot be
 * drawn exactly, there is no drawing, and the song is shown as its chart is written: a part that is not in the song's form (or not
 * drawn from the lead sheet), a chart whose sections are not where the form has them, a lead sheet that is not on the device, or is
 * not the one the form was worked out from.
 *
 * Loaded only for a song that has a structure: it brings the code that reads words and chords out of a lead sheet with it.
 */
import type { ChartSection, ParsedChart, ScoreRecord } from './data-types.ts'
import { deriveSections } from './derive-chordpro.ts'
import { reconcileChordPro } from './reconcile-chordpro.ts'
import type { Score } from './score.ts'
import { wordsOf } from './score-section.ts'
import { scoreWithKey } from './score-shown.ts'
import { type SheetSection, sheetSections } from './score-structure.ts'
import { INSTRUMENTAL } from './section-label.ts'
import type { SetlistStructure } from './setlist-structure.ts'
import { keyOfBox, linesOfPart } from './sheet-chart.ts'
import { namedByChart } from './sheet-names.ts'
import type { ChartPart, FormDocumentSection, SheetPart } from './song-form-document.ts'
import { formOf, partsOf } from './song-structures.ts'
import { getKeyOffset, transposeChordBySemitones } from './transpose.ts'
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
  /** The structure it is drawn in: the ids of the parts sung, in order */
  steps: string[]
  /** Where each part sung is first drawn, by its id: an index into the drawing's sections (the first, for a part of several) */
  places: Map<string, number>
  /** The lead sheet's parts, where they are what is drawn; null where it is the chart's */
  sheet: {
    /** The sheet's score, its boxes those the parts are in: with the chart's names over them where it has none (`namedByChart`) */
    melody: Score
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

/** Whether a box is the one a part of the form is in, by its name: the part's, or one of those it is over ("Verse 1 & Verse 2") */
const isOver = (box: SheetSection | undefined, { name }: SheetPart) =>
  box?.name === name || Boolean(box?.name.split(' & ').includes(name))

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

/** What a drawing has of the structure it is in, given where the sections of each part are */
const orderedBy = (steps: string[], sectionsOf: (id: string) => number[]) => ({
  order: orderOf(steps, sectionsOf),
  steps,
  places: new Map(steps.map(id => [id, sectionsOf(id)[0] as number])),
})

/** The drawing of a chart's structure: its own sections, in the structure's order */
function chartDrawing(
  steps: string[],
  parts: Map<string, ChartPart>,
  parsed: ParsedChart
): Drawing {
  const at = (id: string) => (parts.get(id) as ChartPart).at
  return { parsed, ...orderedBy(steps, at), sheet: null }
}

/**
 * The drawing of a lead sheet's structure where the chart was made from the sheet: each part is the section made from it, as it is
 * written. `melody` is the sheet it was made from, which has the bars and notes of each; null where that is not known
 */
function madeDrawing(
  steps: string[],
  sung: SheetPart[],
  chart: Map<string, ChartPart>,
  parsed: ParsedChart,
  melody: Score | null
): Drawing {
  const own = new Map(sung.map(part => [part.id, chart.get(part.part as string) as ChartPart]))
  const parts = sung.map(({ id, box, row }) => {
    const index = (own.get(id) as ChartPart).at[0] as number
    return { index, home: index, box, row }
  })
  // (a section a person has made go on into another (`~~`) is no longer one part of the sheet)
  const whole = [...own.values()].every(part => part.at.length === 1)
  return {
    ...chartDrawing(steps, own, parsed),
    sheet: melody && whole ? { melody, parts, absorbed: [] } : null,
  }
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
    const key = keyOfBox(melody, boxes[part.box] as SheetSection, currentKey)
    const lines = linesOfPart(found).map(line => ({
      segments: line.map(({ chord, lyrics }) =>
        chord
          ? { ...transposeChordBySemitones(chord, shift, key ?? currentKey ?? null), lyrics }
          : { chord, lyrics }
      ),
    }))
    // (words over a part the song has none in, a singer's own on the recording the sheet was written from: kept, not shown at first)
    const theirs = own?.at.map(index => parsed.sections[index])
    const wordless = theirs
      ? !hasWords(theirs) || theirs.every(each => each?.chordsOnly)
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
    ...orderedBy(steps, id => [indexes.get(id) as number]),
    sheet: { melody, parts, absorbed },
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
  const known = Boolean(kept && sheet) && form.made.sheet === (await sha256Hex(kept?.xml ?? ''))
  const sung = form.sections.flatMap(section =>
    section.sheet.flatMap(part => {
      const name = names.get(part.id)
      return name === undefined ? [] : [{ part, section, name }]
    })
  )
  const made = sung.map(each => each.part).filter(part => part.by === 'made')
  const melody = known && sheet ? namedByChart(sheet.melody, source.sourceText) : null
  // (parts by the chart's names, and a chart changed since: its sections may be elsewhere on the sheet now, or not to be found)
  const boxes = melody && form.structures.sheet?.names ? sheetSections(melody) : null
  const there = !boxes || sung.every(({ part }) => isOver(boxes[part.box], part))
  if (made.length) return madeDrawing(steps, made, chart, source.parsed, there ? melody : null)
  return melody && sheet && there
    ? sheetDrawing(source, steps, sung, chart, { ...sheet, melody })
    : null
}
