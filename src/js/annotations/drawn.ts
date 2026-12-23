/**
 * Annotations on a song drawn from its lead sheet's structure (`structure-drawing.ts`, docs/ANNOTATIONS.md). An annotation is kept
 * against the song's chart, by its section's label and the lyrics around it, so that it is the same one however the song is shown.
 * Here each part of the lead sheet that is a section of the chart stands in that section's place, under the chart's label, to find
 * where an annotation is on it, or to keep one put there. Pure: nothing here reads or writes stored data.
 */
import type { ChartSection } from '../data-types.ts'
import type { Drawing, DrawnPart } from '../structure-drawing.ts'
import { sectionOfAnchor } from './anchor.ts'
import { annotationsBySection, type ChartAnnotations, type SectionAnnotations } from './shown.ts'
import { type AnnotationSources, allAnnotations } from './store.ts'

/** The chart's sections with the drawn parts in their places: the first part drawn of each, or `instead` of that one, another part of it */
function placesOf(
  chart: ChartSection[],
  { parsed, sheet }: Drawing,
  instead?: DrawnPart
): ChartSection[] {
  const absorbed = new Set(sheet?.absorbed.map(([index]) => index))
  const extras = new Set(
    sheet?.parts.filter(p => p.home !== null && p.home !== p.index).map(p => p.index)
  )
  return parsed.sections.map((section, index) => {
    const own = chart[index]
    // (one that goes on from another is in that one now; a second part of a section is asked about in that section's place)
    if (absorbed.has(index) || extras.has(index)) return { ...(own ?? section), lines: [] }
    const drawn =
      instead?.home === index ? (parsed.sections[instead.index] as ChartSection) : section
    return own ? { ...own, lines: drawn.lines } : drawn
  })
}

/** The sections, and which of them, that an annotation put on the drawn section `index` is anchored to */
export function anchorPlace(
  chart: ChartSection[],
  drawing: Drawing | null | undefined,
  index: number
): { sections: ChartSection[]; index: number } {
  if (!drawing?.sheet) return { sections: chart, index }
  const part = drawing.sheet.parts.find(each => each.index === index)
  return {
    sections: placesOf(chart, drawing, part),
    index: part?.home ?? index,
  }
}

/**
 * The annotations of a song by the sections of its drawing: those of a section drawn as two parts are on each. Which section one is of
 * is known, so its line is looked for in the part drawn for that section and nowhere else: on the part's title if the sheet has not that line
 */
export function drawnAnnotations(
  chart: ChartSection[],
  drawing: Drawing | null | undefined,
  sources: AnnotationSources
): ChartAnnotations {
  if (!drawing?.sheet) return annotationsBySection(chart, sources)
  const { parts, absorbed } = drawing.sheet
  // (the chart's own words in its sections, which the annotations of a chart edited since are found by)
  const known = placesOf(chart, drawing).map((section, index) => chart[index] ?? section)
  const goesOn = new Map(absorbed)
  const of = new Map<string, number | null>()
  for (const { annotation } of allAnnotations(sources)) {
    const at = sectionOfAnchor(known, annotation.anchor)
    of.set(annotation.id, at === null ? null : (goesOn.get(at) ?? at))
  }
  const only = (section: number | null): AnnotationSources => ({
    shared: sources.shared.filter(each => of.get(each.id) === section),
    private: sources.private.filter(each => of.get(each.id) === section),
  })
  const result: ChartAnnotations = {
    sections: known.map(() => ({ title: [], lines: [] })),
    song: annotationsBySection(known, only(null)).song,
  }
  for (const part of parts) {
    const place = part.home ?? part.index
    const alone = placesOf(chart, drawing, part).map((section, index) =>
      index === place ? section : { ...section, lines: [] }
    )
    const found = annotationsBySection(alone, only(place))
    result.sections[part.index] = {
      title: [
        ...found.sections.flatMap(section => section.title),
        ...found.song.map(({ orphan: _, ...annotation }) => annotation),
      ],
      lines: (found.sections[place] as SectionAnnotations).lines,
    }
  }
  return result
}
