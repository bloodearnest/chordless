/**
 * Keeping the anchors of a song's cues up to date as its chart is edited (docs/CUES.md):
 * those found somewhere other than where they are stored, or stored without a snapshot, get an anchor
 * rebuilt from the chart as it is. Pure: the page decides which kind to heal and when, and saves.
 */
import type { ChartCue, ChartSection, CueAnchor } from '../data-types.ts'
import { placeCues } from './anchor.ts'
import type { CueSources } from './store.ts'
import { isCue } from './validate.ts'

/** The sources with the anchors of `which` rebuilt where they differ, or null if none does (the arrays are then the same ones) */
export function healSources(
  sections: ChartSection[],
  sources: CueSources,
  which: (keyof CueSources)[]
): CueSources | null {
  let healed: CueSources | null = null
  for (const field of which) {
    // (one that cannot be read has no place, and stays as it is)
    const anchors = new Map<ChartCue, CueAnchor>()
    const readable = sources[field].filter(each => isCue(each))
    for (const { cue, healed: anchor } of placeCues(sections, readable))
      if (anchor) anchors.set(cue, anchor)
    if (!anchors.size) continue
    const rebuilt = sources[field].map((cue: ChartCue) => {
      const anchor = anchors.get(cue)
      return anchor ? { ...cue, anchor } : cue
    })
    healed = { ...(healed ?? sources), [field]: rebuilt } as CueSources
  }
  return healed
}
