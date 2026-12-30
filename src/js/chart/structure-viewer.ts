/**
 * What the structure viewer shows (docs/RECONCILE.md, "The structure viewer"): the order a song's sections are sung in, beside the song.
 * The song itself is drawn as its chart is written, but for an order the leader edited (sung-order.ts). Pure.
 */
import type { ChartSection } from '../data-types.ts'
import { t } from '../text.ts'
import { type KeyedChart, stepBetween } from './key-changes.ts'
import { copyOfStructure, type SetlistStructure } from './setlist-structure.ts'
import type { ChartPart } from './song-form-document.ts'
import { codeOf, formOf, runsFor, songStructures } from './song-structures.ts'

/** A section in the order it is sung */
export interface ViewerEntry {
  /** Its short code ("V1") and its name ("Verse 1") */
  code: string
  name: string
  /** How many times in a row it is sung here */
  times: number
  /** The section of the chart it is, by its index in the chart; null where the chart has none to go to */
  index: number | null
  /** The key the song changes to here, and whether that is up or down (docs/KEY_CHANGES.md) */
  change?: { key: string; up: boolean }
}

/** A key change, as it is in the order: "↑D" */
export function changeCode({ key, up }: { key: string; up: boolean }): string {
  return t(up ? 'structure-key-up' : 'structure-key-down', { key })
}

/** An entry's code with how many times it is sung: "C×2" */
export function codeWithTimes({ code, times }: ViewerEntry): string {
  return times > 1 ? `${code}${t('structure-times', { times })}` : code
}

/** The order in one line, for paper: "V1 C ↑D C×2" */
export function orderLine(entries: ViewerEntry[]): string {
  return entries
    .flatMap(entry => [...(entry.change ? [changeCode(entry.change)] : []), codeWithTimes(entry)])
    .join(' ')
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
export function placeOf({ at, label }: ChartPart, sections: ChartSection[]): number | null {
  const [index] = at
  const section = index === undefined ? undefined : sections[index]
  return section && (section.label ?? '').trim() === label.trim() ? (index as number) : null
}

/**
 * The order a song is sung in, with the section of its chart for each: a part of the lead sheet by the name of the chart's section it is
 * the same as, for that is what is on the screen. None where the song has no structure, or its form has not all of it: an order with a
 * section left out would be a wrong one. A section in another key than the one before it says so; one that is on the lead sheet only is
 * in the key of the one before
 */
export function viewerEntries(
  structure: SetlistStructure | null | undefined,
  form: unknown,
  { sections, metadata }: KeyedChart
): ViewerEntry[] {
  const kept = formOf(form)
  if (!structure || !kept) return []
  const chart = new Map(kept.sections.flatMap(each => each.chart).map(part => [part.id, part]))
  const bound = new Map(kept.sections.flatMap(each => each.sheet).map(part => [part.id, part.part]))
  const steps = structure.steps.map(id => bound.get(id) ?? id)
  const runs = runsFor(steps, form)
  if (runs.reduce((sum, { times }) => sum + times, 0) !== steps.length) return []
  let current = metadata.key
  return runs.map(({ section, times }) => {
    const part = chart.get(section.id)
    const index = part ? placeOf(part, sections) : null
    const key = index === null ? current : (sections[index]?.key ?? metadata.key)
    const step = stepBetween(current, key)
    current = key
    return {
      code: codeOf(section),
      name: section.name,
      times,
      index,
      ...(step && key ? { change: { key, up: step > 0 } } : {}),
    }
  })
}
