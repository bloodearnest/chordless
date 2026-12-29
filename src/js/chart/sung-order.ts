/**
 * The sections of a song in the order a leader set for a setlist (docs/RECONCILE.md, "Drawn as the leader has it"): each once, where it is
 * first sung, and those that are not sung. Only for a structure the leader **edited**: a copy of the library's as it is may leave out a
 * section by mistake (`missing-section`), and hides nothing. Pure.
 */
import type { ChartSection } from '../data-types.ts'
import type { SetlistStructure } from './setlist-structure.ts'
import { formOf, partsOf } from './song-structures.ts'
import { placeOf } from './structure-viewer.ts'

/** The sections of a chart, by their index in it */
export interface SungOrder {
  /** Those that are sung, each once, in the order they are first sung */
  sung: number[]
  /** Those that are not, in the order the chart writes them */
  notSung: number[]
}

/**
 * The order a song is drawn in, or null for as its chart is written: no structure, one the leader has not edited, or one that does not
 * fit the chart (changed since, or a step its form has not), as a section that is sung must never go missing. A step only the lead sheet
 * has (a turnaround) has nothing in the chart to draw, and is passed over
 */
export function sungOrder(
  structure: SetlistStructure | null | undefined,
  form: unknown,
  sections: ChartSection[]
): SungOrder | null {
  const kept = formOf(form)
  if (!structure?.edited || !kept) return null
  const parts = kept.sections.flatMap(section => section.chart)
  const written = parts.flatMap(part => part.at)
  if (parts.some(part => placeOf(part, sections) === null)) return null
  if (sections.some((_, index) => !written.includes(index))) return null
  const { byId } = partsOf(kept)
  if (structure.steps.some(id => !byId.has(id))) return null
  const bound = new Map(kept.sections.flatMap(each => each.sheet).map(part => [part.id, part.part]))
  const steps = structure.steps.map(id => bound.get(id) ?? id)
  const sung = [...new Set(steps.flatMap(id => parts.find(part => part.id === id)?.at ?? []))]
  if (!sung.length) return null
  return { sung, notSung: sections.map((_, index) => index).filter(index => !sung.includes(index)) }
}

/** The order a song of a setlist is drawn in (`sungOrder`) */
export function sungOrderOf(song: {
  parsed: { sections: ChartSection[] }
  form?: unknown
  _setlistEntry: { structure?: SetlistStructure }
}): SungOrder | null {
  return sungOrder(song._setlistEntry.structure, song.form, song.parsed.sections)
}
