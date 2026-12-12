/**
 * What a printed setlist has on each page (docs/PRINTING.md): which parts of a song are printed and
 * how, the line under the title, and the notice at the foot. Pure: the page that is printed is
 * `<setlist-print>`, and what it is given is made by print-controller.ts.
 */
import type { ChartMetadata, HideMode, SectionState } from '../data-types.ts'
import { t } from '../text.ts'

/**
 * What is printed of the setlist:
 * - `everything`: every part of every song, whatever is hidden or collapsed on screen
 * - `as-set`: each part as the person has it on screen (hidden parts left out, chords or lyrics only as set)
 */
export type PrintMode = 'everything' | 'as-set'

/** What of a song is printed in `everything` mode: its words and chords, one of them, or its lead sheet */
export type PrintContent = 'both' | 'lyrics' | 'chords' | 'sheet'

export const PRINT_CONTENTS: readonly PrintContent[] = ['both', 'lyrics', 'chords', 'sheet']

/** What every song is printed as unless it is chosen otherwise */
export const DEFAULT_PRINT_CONTENT: PrintContent = 'both'

/** The hide mode for what is printed ('lyrics' hides the chords, 'chords' the lyrics) */
const HIDE_MODE: Record<PrintContent, HideMode> = {
  both: 'none',
  lyrics: 'chords',
  chords: 'lyrics',
  sheet: 'none',
}

/** The states of a song's `count` parts when everything is printed: all shown, open, in the one hide mode */
export function everythingStates(content: PrintContent, count: number): SectionState[] {
  return Array.from({ length: count }, () => ({
    hideMode: HIDE_MODE[content],
    isCollapsed: false,
    isHidden: false,
  }))
}

/**
 * Whether a song is printed as its lead sheet. In `everything` mode that is the person's choice for the song (and only a song that
 * has a sheet can be); `as-set` prints the sheet of a song that is shown as one.
 */
export function printsSheet(
  mode: PrintMode,
  content: PrintContent,
  song: { hasSheet: boolean; shownAsSheet: boolean }
): boolean {
  if (!song.hasSheet) return false
  return mode === 'everything' ? content === 'sheet' : song.shownAsSheet
}

/** A key, tempo, time and capo as the line under the title says them: "Key - G | Tempo - 72 | Time - 4/4" */
export function printMeta(song: {
  key?: string | null
  tempo?: number | string | null
  time?: string | null
  capo?: number
}): string {
  const parts: string[] = []
  const key = String(song.key ?? '').trim()
  if (key) parts.push(t('print-key', { key }))
  const tempo = String(song.tempo ?? '').trim()
  if (tempo) parts.push(t('print-tempo', { tempo }))
  const time = String(song.time ?? '').trim()
  if (time) parts.push(t('print-time', { time }))
  if (song.capo) parts.push(t('print-capo', { capo: song.capo }))
  return parts.join(' | ')
}

/** Who wrote a song, as the chart or the library says */
export function printAuthor(metadata: ChartMetadata, author: string | null | undefined): string {
  return String(metadata.author || author || metadata.artist || '').trim()
}

/**
 * The notice at the foot of a song's page, as SongSelect's own charts have it: the copyright, "CCLI Song #", and
 * the church's "CCLI License #". A chart that came from SongSelect has its own (the trailer: its lines are kept as they
 * are, with the licence added if the trailer has none); a chart typed by hand gets one made of what is known.
 * Nothing at all for a song with nothing to say, so a page never claims what the chart does not.
 */
export function printNotice(
  song: { metadata: ChartMetadata; ccliNumber?: string | null },
  licence: string
): string[] {
  const { metadata } = song
  const trailer = (metadata.ccliTrailer ?? '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
  const licenceLine = licence ? t('print-ccli-licence', { number: licence }) : ''
  if (trailer.length) {
    const hasLicence = trailer.some(line => /licen[cs]e\s*(#|no|number)/i.test(line))
    return hasLicence || !licenceLine ? trailer : [...trailer, licenceLine]
  }
  const number = metadata.ccli || metadata.ccliSongNumber || song.ccliNumber || ''
  return [
    metadata.copyright?.trim() ?? '',
    number ? t('print-ccli-song', { number }) : '',
    number ? licenceLine : '',
  ].filter(Boolean)
}
