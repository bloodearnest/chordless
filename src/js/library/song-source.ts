/**
 * Where a song came from (`importSource`) is its origin: SongSelect, a file, something typed or
 * pasted. How it reached this device is not an origin, and is never kept as one: Google Drive
 * (a sync), a copy between spaces, an import from a zip file. A song keeps the origin it had,
 * whatever carried it, and where that is not known the origin is empty.
 */

import { t } from '../text.ts'

/** The source of a chart that came from SongSelect, which is the authority on the details of its song */
export const SONGSELECT = 'songselect'

/** The source of the version of a song made from its SongSelect lead sheet (docs/SONG_VERSIONS.md) */
export const LEAD_SHEET_SOURCE = 'songselect-lead-sheet'

/** The source of a variant a person made by editing a chart (docs/CHART_EDITOR.md) */
export const EDITED = 'edited'

/** The source of a variant a person made by editing a lead sheet's version on its sheet, which it still has (docs/CHART_EDITOR.md) */
export const EDITED_SHEET = 'edited-lead-sheet'

/** What a download from a library writes where the library does not say where the song came from */
export const FROM_LIBRARY = 'central-library'

/** Ways a song gets from one place to another, which some code records (or once did) as its source */
const WAYS_OF_ARRIVING = new Set(['drive', 'copy', 'import', FROM_LIBRARY])

/** The origin to keep for a song whose source is recorded as this: empty where it only says how it arrived */
export function songSource(recorded: string | null | undefined): string {
  return recorded && !WAYS_OF_ARRIVING.has(recorded) ? recorded : ''
}

interface Provenance {
  created?: { at: string | null; by: string | null }
  importUser?: string | null
  importDate?: string
  importSource?: string | null
  libraryHash?: string | null
}

/**
 * Who made a song and when: as its library says, or else as the device that imported it noted. Null where neither knows: the
 * `importDate` of a song that was downloaded is when the library's copy last changed, so it is not given as when it was made.
 */
function createdOf(song: Provenance): { at?: string | null; by: string | null } | null {
  if (song.created) return song.created
  if (!song.importUser && (song.libraryHash || !song.importDate)) return null
  return { at: song.importDate, by: song.importUser ?? null }
}

/** Whether a chart was made from a lead sheet that it has: SongSelect's own, or one a person changed */
export function isFromSheet(song: { importSource?: string | null }): boolean {
  const source = songSource(song.importSource)
  return source === LEAD_SHEET_SOURCE || source === EDITED_SHEET
}

/** Whether a chart is SongSelect's own: its ChordPro, or what its lead sheet makes */
export function isSongSelects(song: { importSource?: string | null }): boolean {
  const source = songSource(song.importSource)
  return source === SONGSELECT || source === LEAD_SHEET_SOURCE
}

/**
 * What is known of who made a song and when, to say beside it: "Added by Jo on 3/10/2026, SongSelect". `tagged` is for where a tag says already
 * that it is SongSelect's
 */
export function describeOrigin(song: Provenance, { tagged = false } = {}): string {
  const { at, by: user = null } = createdOf(song) ?? {}
  const date = at ? new Date(at).toLocaleDateString() : ''
  const source = isSongSelects(song) ? (tagged ? '' : 'SongSelect') : songSource(song.importSource)
  return [
    user && date
      ? t('origin-added-by-on', { user, date })
      : user
        ? t('origin-added-by', { user })
        : date
          ? t('origin-added-on', { date })
          : t('origin-unknown'),
    source && !['file', 'paste', 'manual', EDITED, EDITED_SHEET].includes(source) ? source : '',
  ]
    .filter(Boolean)
    .join(', ')
}
