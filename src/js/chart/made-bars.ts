/**
 * The bars of the sections of a chart that was made from a lead sheet (`sheet-chart.ts`). Each says which part of the sheet it is
 * (`ChartSection.part`), and the sheet is read again as it was to write it (`deriveSections`), so its bars are the very ones it was written from.
 * Nothing is looked for, and nothing in the chart's words or chords is compared: a person may have changed either.
 */
import type { ChartSection } from '../data-types.ts'
import type { Score } from '../score/score.ts'
import { type SheetSection, sheetSections } from '../score/score-structure.ts'
import { type DerivedSection, deriveSections, type SheetRow } from './derive-chordpro.ts'

type Made = Pick<ChartSection, 'label' | 'part'>

/** The sheet with a box at the bar of each of the chart's parts: one that names none itself was given the names of the song's own chart (`namedByChart`) */
function withBoxes(sheet: Score, sections: Made[]): Score {
  const starts = new Set(sheetSections(sheet).map(box => box.from))
  const lacking = new Map(
    sections.flatMap(({ part, label }) =>
      part && !starts.has(part.bar - 1) ? [[part.bar - 1, label || 'Section'] as const] : []
    )
  )
  if (!lacking.size) return sheet
  return {
    ...sheet,
    measures: sheet.measures.map((measure, bar) => {
      const section = lacking.get(bar)
      return section ? { ...measure, section } : measure
    }),
  }
}

const range = ({ from, to }: SheetSection) => Array.from({ length: to - from }, (_, i) => from + i)

/**
 * The bars of each section, as indices into the sheet's measures; undefined for one that says no part, or a part that this sheet has not got (it
 * is another sheet). `isLike` says whether some bars have the chords the chart has for a section: it only settles which ending a box's last row of
 * words is sung with, which was settled by the song's own chart when this one was made (`lastRowLastPass`)
 */
export function barsOfMade(
  sheet: Score,
  sections: Made[],
  isLike: (section: number, bars: number[]) => boolean
): (number[] | undefined)[] {
  if (!sections.some(section => section.part)) return sections.map(() => undefined)
  const score = withBoxes(sheet, sections)
  const boxes = sheetSections(score)
  const rows = sections.map(({ part }): SheetRow | null => {
    const box = part ? boxes.findIndex(each => each.from === part.bar - 1) : -1
    return part && box >= 0 ? { box, row: part.row - 1 } : null
  })
  const wanted = rows.filter(row => row !== null)
  // (the first words, before the first box with a name, are written in its section)
  const [first] = boxes
  const lead =
    first &&
    !first.name &&
    !wanted.some(row => row.box === 0) &&
    range(first).some(bar => score.measures[bar]?.chords.length)
      ? range(first)
      : []
  const leads = Math.min(...wanted.filter(row => row.box === 1).map(row => row.row))
  const read = (lastRowLastPass: boolean) => {
    const drawn = deriveSections(score, { lastRowLastPass, forDrawing: wanted })
    return rows.map(row => {
      if (!row) return undefined
      const found = drawn.find(
        (each: DerivedSection) => each.box === row.box && each.row === row.row
      )
      const bars = found?.bars ?? range(boxes[row.box] as SheetSection)
      return row.box === 1 && row.row === leads ? [...new Set([...lead, ...bars])] : bars
    })
  }
  const usual = read(false)
  const other = read(true)
  return usual.map((bars, i) => {
    const last = other[i]
    return bars && last && last.join() !== bars.join() && !isLike(i, bars) && isLike(i, last)
      ? last
      : bars
  })
}
