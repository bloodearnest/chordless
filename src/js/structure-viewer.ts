/**
 * What the structure viewer shows (docs/RECONCILE.md, "The structure viewer"): the order a song's sections are sung in, beside the song,
 * which is drawn as its chart is written whatever that order is. Pure.
 */
import type { ChartSection } from './data-types.ts'
import { copyOfStructure, type SetlistStructure } from './setlist-structure.ts'
import type { ChartPart } from './song-form-document.ts'
import { codesOf, formOf, runsFor, songStructures } from './song-structures.ts'
import { t } from './text.ts'

/** A section in the order it is sung */
export interface ViewerEntry {
  /** Its short code ("V1") and its name ("Verse 1") */
  code: string
  name: string
  /** How many times in a row it is sung here */
  times: number
  /** The section of the chart it is, by its index in the chart; null where the chart has none to go to */
  index: number | null
}

/** An entry's code with how many times it is sung: "C×2" */
export function codeWithTimes({ code, times }: ViewerEntry): string {
  return times > 1 ? `${code}${t('structure-times', { times })}` : code
}

/**
 * The structure of a song the leader has set none for: the library's default, its lead sheet's or one a person edited or chose. None where
 * it is the one suggested from the chart and no person has said it is right, for that is a guess
 */
export function libraryStructure(form: unknown): SetlistStructure | undefined {
  const song = songStructures(form)
  const name = song?.structures.find(each => each.isDefault)?.name
  return name && (name !== 'chart' || song?.chosen) ? copyOfStructure(form, name) : undefined
}

/** Where a part of the chart is in it: where the form has it, if the section there has its name still (the chart may be changed since) */
function placeOf({ at, label }: ChartPart, sections: ChartSection[]): number | null {
  const [index] = at
  const section = index === undefined ? undefined : sections[index]
  return section && (section.label ?? '').trim() === label.trim() ? (index as number) : null
}

/**
 * The order a song is sung in, with the section of its chart for each: a part of the lead sheet by the name of the chart's section it is
 * the same as, for that is what is on the screen. None where the song has no structure, or its form has not all of it: an order with a
 * section left out would be a wrong one
 */
export function viewerEntries(
  structure: SetlistStructure | null | undefined,
  form: unknown,
  sections: ChartSection[]
): ViewerEntry[] {
  const kept = formOf(form)
  if (!structure || !kept) return []
  const chart = new Map(kept.sections.flatMap(each => each.chart).map(part => [part.id, part]))
  const bound = new Map(kept.sections.flatMap(each => each.sheet).map(part => [part.id, part.part]))
  const steps = structure.steps.map(id => bound.get(id) ?? id)
  const runs = runsFor(steps, form)
  if (runs.reduce((sum, { times }) => sum + times, 0) !== steps.length) return []
  const codes = codesOf(runs.map(({ section }) => section))
  return runs.map(({ section, times }, at) => {
    const part = chart.get(section.id)
    return {
      code: codes[at] as string,
      name: section.name,
      times,
      index: part ? placeOf(part, sections) : null,
    }
  })
}
