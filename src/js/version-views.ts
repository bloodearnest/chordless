/**
 * What a version of a song offers, and where it came from (`docs/SONG_VERSIONS.md`, "The versions list, and merging"): the views it can be played as (the
 * ChordPro always; the bar grid and the notation where it has a lead sheet: they are drawn from it, whatever the chart says), and a badge that
 * says it is SongSelect's, SongSelect's and in agreement with its lead sheet, or made from SongSelect's. Pure: the list says it.
 */
import type { SongRecord } from './data-types.ts'
import { isSongSelects, LEAD_SHEET_SOURCE, SONGSELECT, songSource } from './song-source.ts'
import type { ReportedAs } from './song-versions.ts'
import { t } from './text.ts'
import { getWeeksAgo, toLocalDateString } from './utils/date-utils.ts'

/** What a version offers, given whether this device has a lead sheet for it: the bar grid and the notation need one */
export function viewsOf(hasScore: boolean): { sheet: boolean } {
  return { sheet: hasScore }
}

/** Whether what the detector found is a difference: another key, or a section that differs (read carefully: a result of another shape is none) */
export function differs(detection: NonNullable<SongRecord['detection']>): boolean {
  const sections = Array.isArray(detection.sections) ? (detection.sections as unknown[]) : []
  return (
    detection.key === false ||
    sections.some(section => {
      const found = section as { differences?: unknown } | null
      return typeof found?.differences === 'number' && found.differences > 0
    })
  )
}

/** When a version was last used in a setlist, or is next to be, or that it is in none; nothing where that was not looked at */
export function describeUse(lastUsed: string | null | undefined, now = new Date()): string {
  if (lastUsed === undefined) return ''
  if (lastUsed === null) return t('version-not-used')
  const when = getWeeksAgo(lastUsed, now)
  return lastUsed > toLocalDateString(now)
    ? t('version-next-used', { when })
    : t('version-last-used', { when })
}

/** Where a version comes from, as the list says it */
export type Badge = 'songselect' | 'matches' | 'based-on'

/**
 * The badge of a version: SongSelect's own, SongSelect's own and in agreement with its lead sheet (it has one, and the detector found
 * no difference), or a variant of something that is SongSelect's; none for any other. `all` are the song's versions, to follow a variant to
 * what it was made from.
 */
export function badgeOf(song: SongRecord, hasScore: boolean, all: SongRecord[]): Badge | null {
  if (isSongSelects(song)) {
    return songSource(song.importSource) === SONGSELECT &&
      song.detection &&
      hasScore &&
      !differs(song.detection)
      ? 'matches'
      : 'songselect'
  }
  const byUuid = new Map(all.map(each => [each.uuid, each]))
  const seen = new Set<string>()
  for (let from = song.variantOf; from && !seen.has(from); ) {
    seen.add(from)
    const parent = byUuid.get(from)
    if (!parent) return null
    if (isSongSelects(parent)) return 'based-on'
    from = parent.variantOf
  }
  return null
}

/** A CCLI number that a chart can be reported as, as a list has it */
export const describeNumber = ({ ccliNumber, arranger }: ReportedAs): string =>
  arranger
    ? t('versions-report-arranged', { number: ccliNumber, name: arranger })
    : t('versions-report-number', { number: ccliNumber })

type Named = Pick<SongRecord, 'variantLabel' | 'importSource'>

/**
 * What a version is called in the list. A version the person has not named is "Original", which says nothing: a SongSelect one is "SongSelect"
 * unless the song has another made from its lead sheet, and then "SongSelect ChordPro". A name the person gave is kept.
 */
export function nameOf(song: Named, all: Named[]): string {
  if (song.variantLabel && song.variantLabel !== 'Original') return song.variantLabel
  if (songSource(song.importSource) !== SONGSELECT) return t('versions-original')
  return all.some(each => songSource(each.importSource) === LEAD_SHEET_SOURCE)
    ? t('variant-songselect-chordpro')
    : t('variant-songselect')
}
