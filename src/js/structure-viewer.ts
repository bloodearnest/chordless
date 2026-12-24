/**
 * What the structure viewer shows (docs/RECONCILE.md, "The structure viewer"): the order a song's sections are sung in, beside the song,
 * which then has each section once, where it is first sung. Pure, and with none of the code that draws a song in a structure
 * (`structure-drawing.ts`, loaded only for the songs that have one).
 */
import { copyOfStructure, type SetlistStructure } from './setlist-structure.ts'
import { codeOf, runsFor, songStructures } from './song-structures.ts'
import type { Drawing, DrawnStep } from './structure-drawing.ts'

/** A section in the order it is sung */
export interface ViewerEntry {
  /** Its short code ("V1") and its name ("Verse 1") */
  code: string
  name: string
  /** How many times in a row it is sung here */
  times: number
  /** The section drawn for it, by its index in the drawing's sections */
  index: number
}

/**
 * The structure a song is shown in where the leader has set none: the library's default, its lead sheet's or one a person edited. None
 * where there is only the one suggested from the chart, which is a guess
 */
export function libraryStructure(form: unknown): SetlistStructure | undefined {
  const name = songStructures(form)?.structures.find(each => each.isDefault)?.name
  return name && name !== 'chart' ? copyOfStructure(form, name) : undefined
}

/**
 * An order with each section once, where it is first sung. It has its times after its title only if it is sung as many every time: where
 * they differ, only the viewer can say
 */
export function drawnOnce(order: DrawnStep[]): DrawnStep[] {
  const once = new Map<number, number>()
  for (const { index, times } of order) {
    once.set(index, (once.get(index) ?? times) === times ? times : 1)
  }
  return [...once].map(([index, times]) => ({ index, times }))
}

/** The order a song that is drawn in a structure is sung in, with the section drawn for each */
export function viewerEntries(drawing: Drawing, form: unknown): ViewerEntry[] {
  return runsFor(drawing.steps, form).map(({ section, times }) => ({
    code: codeOf(section),
    name: section.name,
    times,
    index: drawing.places.get(section.id) as number,
  }))
}
