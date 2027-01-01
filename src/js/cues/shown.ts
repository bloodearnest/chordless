/**
 * Cues as they are drawn on a chart (docs/CUES.md): each on the section, or the line or bar
 * of one, that it belongs to.
 */
import type { ChartSection, ShownCue } from '../data-types.ts'
import { type PlacedCue, placeCues } from './anchor.ts'
import { allCues, type CueSources } from './store.ts'

/** Which cues to draw: both kinds, unless a caller says otherwise */
export interface CueVisibility {
  shared: boolean
  mine: boolean
}

/** A cue on a line of a section, or on a bar of its part of the lead sheet (`CueAnchor`) */
export interface LineCue {
  line: number
  cue: ShownCue
}
export interface BarCue {
  bar: number
  cue: ShownCue
}

export interface SectionCues {
  /** On the section's title */
  title: ShownCue[]
  /** On its lines, and on its bars: each is drawn on the other where that is what is shown (`views.ts`) */
  lines: LineCue[]
  bars: BarCue[]
}

export interface ChartCues {
  sections: SectionCues[]
  /** For the song as a whole, and those whose place on the chart is gone (the latter marked) */
  song: (ShownCue & { orphan?: boolean })[]
}

/** The cues of every kind for a song, placed on its sections */
export function cuesBySection(
  sections: ChartSection[],
  sources: CueSources,
  visible: CueVisibility = { shared: true, mine: true }
): ChartCues {
  const kept = allCues(sources).filter(({ kind }) =>
    kind === 'shared' ? visible.shared : visible.mine
  )
  const shownBy = new Map<string, ShownCue>()
  const texts = kept.flatMap(({ cue, kind }) => {
    // (a drawing is not drawn yet)
    if (cue.body.kind !== 'text') return []
    shownBy.set(cue.id, {
      id: cue.id,
      text: cue.body.text,
      shared: kind === 'shared',
    })
    return [cue]
  })
  const result: ChartCues = {
    sections: sections.map(() => ({ title: [], lines: [], bars: [] })),
    song: [],
  }
  const place = (placed: PlacedCue) => {
    const cue = shownBy.get(placed.cue.id) as ShownCue
    const { placement } = placed
    if (placement.place === 'song') result.song.push(cue)
    else if (placement.place === 'orphan') result.song.push({ ...cue, orphan: true })
    else if (placement.place === 'section') result.sections[placement.section]?.title.push(cue)
    else if (placement.place === 'bar')
      result.sections[placement.section]?.bars.push({ bar: placement.bar, cue })
    else result.sections[placement.section]?.lines.push({ line: placement.line, cue })
  }
  for (const placed of placeCues(sections, texts)) place(placed)
  return result
}
