/**
 * Annotations as they are drawn on a chart (docs/ANNOTATIONS.md): each on the section, or the line or bar
 * of one, that it belongs to.
 */
import type { ChartSection, ShownAnnotation } from '../data-types.ts'
import { type PlacedAnnotation, placeAnnotations } from './anchor.ts'
import { type AnnotationSources, allAnnotations } from './store.ts'

/** Which annotations to draw: both kinds, unless a caller says otherwise */
export interface AnnotationVisibility {
  shared: boolean
  mine: boolean
}

/** An annotation on a line of a section, or on a bar of its part of the lead sheet (`AnnotationAnchor`) */
export interface LineAnnotation {
  line: number
  annotation: ShownAnnotation
}
export interface BarAnnotation {
  bar: number
  annotation: ShownAnnotation
}

export interface SectionAnnotations {
  /** On the section's title */
  title: ShownAnnotation[]
  /** On its lines, and on its bars: each is drawn on the other where that is what is shown (`views.ts`) */
  lines: LineAnnotation[]
  bars: BarAnnotation[]
}

export interface ChartAnnotations {
  sections: SectionAnnotations[]
  /** For the song as a whole, and those whose place on the chart is gone (the latter marked) */
  song: (ShownAnnotation & { orphan?: boolean })[]
}

/** The annotations of every kind for a song, placed on its sections */
export function annotationsBySection(
  sections: ChartSection[],
  sources: AnnotationSources,
  visible: AnnotationVisibility = { shared: true, mine: true }
): ChartAnnotations {
  const kept = allAnnotations(sources).filter(({ kind }) =>
    kind === 'shared' ? visible.shared : visible.mine
  )
  const shownBy = new Map<string, ShownAnnotation>()
  const texts = kept.flatMap(({ annotation, kind }) => {
    // (a drawing is not drawn yet)
    if (annotation.body.kind !== 'text') return []
    shownBy.set(annotation.id, {
      id: annotation.id,
      text: annotation.body.text,
      shared: kind === 'shared',
    })
    return [annotation]
  })
  const result: ChartAnnotations = {
    sections: sections.map(() => ({ title: [], lines: [], bars: [] })),
    song: [],
  }
  const place = (placed: PlacedAnnotation) => {
    const annotation = shownBy.get(placed.annotation.id) as ShownAnnotation
    const { placement } = placed
    if (placement.place === 'song') result.song.push(annotation)
    else if (placement.place === 'orphan') result.song.push({ ...annotation, orphan: true })
    else if (placement.place === 'section')
      result.sections[placement.section]?.title.push(annotation)
    else if (placement.place === 'bar')
      result.sections[placement.section]?.bars.push({ bar: placement.bar, annotation })
    else result.sections[placement.section]?.lines.push({ line: placement.line, annotation })
  }
  for (const placed of placeAnnotations(sections, texts)) place(placed)
  return result
}
