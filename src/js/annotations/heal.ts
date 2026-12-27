/**
 * Keeping the anchors of a song's annotations up to date as its chart is edited (docs/ANNOTATIONS.md):
 * those found somewhere other than where they are stored, or stored without a snapshot, get an anchor
 * rebuilt from the chart as it is. Pure: the page decides which kind to heal and when, and saves.
 */
import type { AnnotationAnchor, ChartAnnotation, ChartSection } from '../data-types.ts'
import { placeAnnotations } from './anchor.ts'
import type { AnnotationSources } from './store.ts'
import { isAnnotation } from './validate.ts'

/** The sources with the anchors of `which` rebuilt where they differ, or null if none does (the arrays are then the same ones) */
export function healSources(
  sections: ChartSection[],
  sources: AnnotationSources,
  which: (keyof AnnotationSources)[]
): AnnotationSources | null {
  let healed: AnnotationSources | null = null
  for (const field of which) {
    // (one that cannot be read has no place, and stays as it is)
    const anchors = new Map<ChartAnnotation, AnnotationAnchor>()
    const readable = sources[field].filter(each => isAnnotation(each))
    for (const { annotation, healed: anchor } of placeAnnotations(sections, readable))
      if (anchor) anchors.set(annotation, anchor)
    if (!anchors.size) continue
    const rebuilt = sources[field].map((annotation: ChartAnnotation) => {
      const anchor = anchors.get(annotation)
      return anchor ? { ...annotation, anchor } : annotation
    })
    healed = { ...(healed ?? sources), [field]: rebuilt } as AnnotationSources
  }
  return healed
}
