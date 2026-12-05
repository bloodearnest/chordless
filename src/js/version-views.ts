/**
 * What a version of a song offers, and where it came from (`docs/DERIVED_CHARTS.md`, "What users see"): the views it can be played as (the
 * ChordPro always; the bar grid and the notation where it has a lead sheet, and not in the sections that differ from it), and a badge that
 * says it is SongSelect's, SongSelect's and in agreement with its lead sheet, or made from SongSelect's. Pure: the list says it.
 */
import type { SongRecord } from './data-types.ts'
import { LEAD_SHEET_SOURCE } from './derived-rows.ts'
import { SONGSELECT, songSource } from './song-source.ts'

/** What of the lead sheet's views a version has */
export interface VersionViews {
  /** Whether it has a lead sheet at all (the bar grid and the notation need one) */
  sheet: boolean
  /** Where it has one but not all of it: the sections that differ from it, and whether it is in another key than the lead sheet */
  limited: { otherKey: boolean; sections: string[] } | null
}

/** What a version offers, given whether this device has a lead sheet for it */
export function viewsOf(song: SongRecord, hasScore: boolean): VersionViews {
  if (!hasScore) return { sheet: false, limited: null }
  const detection = song.detection
  const otherKey = detection?.key === false
  const sections = (Array.isArray(detection?.sections) ? (detection.sections as unknown[]) : [])
    .map(section => section as { label?: unknown; differences?: unknown })
    .filter(section => typeof section.differences === 'number' && section.differences > 0)
    .map(section => String(section.label ?? ''))
  return { sheet: true, limited: otherKey || sections.length ? { otherKey, sections } : null }
}

/** Where a version comes from, as the list says it */
export type Badge = 'songselect' | 'matches' | 'based-on'

const isSongSelect = (song: SongRecord) => {
  const origin = songSource(song.importSource)
  return origin === SONGSELECT || origin === LEAD_SHEET_SOURCE
}

/**
 * The badge of a version: SongSelect's own, SongSelect's own and in agreement with its lead sheet (it has one, and the detector found
 * no difference), or a variant of something that is SongSelect's; none for any other. `all` are the song's versions, to follow a variant to
 * what it was made from.
 */
export function badgeOf(song: SongRecord, hasScore: boolean, all: SongRecord[]): Badge | null {
  if (isSongSelect(song)) {
    const views = viewsOf(song, hasScore)
    return songSource(song.importSource) === SONGSELECT &&
      song.detection &&
      views.sheet &&
      !views.limited
      ? 'matches'
      : 'songselect'
  }
  const byUuid = new Map(all.map(each => [each.uuid, each]))
  const seen = new Set<string>()
  for (let from = song.variantOf; from && !seen.has(from); ) {
    seen.add(from)
    const parent = byUuid.get(from)
    if (!parent) return null
    if (isSongSelect(parent)) return 'based-on'
    from = parent.variantOf
  }
  return null
}
