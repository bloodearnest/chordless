/**
 * What a printed setlist has on each page (docs/PRINTING.md): which parts of a song are printed and
 * how, the line under the title, and the notice at the foot. Pure: the page that is printed is
 * `<setlist-print>`, and what it is given is made by print-controller.ts.
 */
import { creditsOf } from '../chart/credits.ts'
import type { ChartMetadata, HideMode, SectionState } from '../data-types.ts'
import { t } from '../text.ts'

/**
 * What is printed of the setlist:
 * - `everything`: every part of every song, whatever is hidden or collapsed on screen
 * - `as-set`: each part as the person has it on screen (hidden parts left out, chords or lyrics only as set)
 */
export type PrintMode = 'everything' | 'as-set'

/** How the page is laid out: its orientation, and how many columns a chart is set in (a lead sheet is one, an engraved image) */
export interface PrintLayout {
  landscape: boolean
  columns: 1 | 2
}

/** Portrait, and two columns: a song is half as long, and the words are still the size of a hymn book's */
export const DEFAULT_PRINT_LAYOUT: PrintLayout = { landscape: false, columns: 2 }

/**
 * The layouts there are, in the order they are offered: portrait in one column or two, and landscape in two. Landscape in one is not
 * one: a line the width of a wide page is too long to read at a glance, and a music stand is where landscape is for.
 */
export const PRINT_LAYOUTS: readonly PrintLayout[] = [
  { landscape: false, columns: 1 },
  { landscape: false, columns: 2 },
  { landscape: true, columns: 2 },
]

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

/**
 * The states of a song's parts when everything is printed: all shown, open, in the one hide mode. `chordsOnly` says of each part whether
 * its words are not the song's (`ChartSection.chordsOnly`): only its chords are printed, or where chords are not, only its name
 */
export function everythingStates(content: PrintContent, chordsOnly: boolean[]): SectionState[] {
  return chordsOnly.map(only => {
    if (only && content === 'lyrics')
      return { hideMode: 'collapse', isCollapsed: true, isHidden: false }
    return { hideMode: only ? 'lyrics' : HIDE_MODE[content], isCollapsed: false, isHidden: false }
  })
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
  const credits = metadata.artist || metadata.arranger ? metadata : creditsOf(author)
  const { artist, arranger } = credits
  const writers = String(metadata.author || artist || '').trim()
  return [writers, arranger && t('print-arranger', { name: arranger })].filter(Boolean).join(', ')
}

const SONG_LINE = /^CCLI\s+Song\s*#/i
const LICENCE_LINE = /licen[cs]e\s*(#|no|number)/i

const joined = (...parts: string[]) => parts.filter(Boolean).join(' | ')

/** A line as it is compared: lower case, with "and", "&" and spaces between words and commas taken out */
const plain = (line: string) =>
  line
    .toLowerCase()
    .replace(/\band\b|&|,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * The notice at the foot of a song's page, as SongSelect's own charts have it, but in less room: the copyright, and
 * "CCLI Song #" with the church's "CCLI License #" on one line. A chart that came from SongSelect has its own (the
 * trailer: its lines are kept as they are, with the licence added if the trailer has none); a chart typed by hand gets
 * one made of what is known. Two things are left out, as the page already says them: the writers' line, only when it is
 * the writers already printed under the title (`author`), and the licence's own line, which is joined to the song's.
 * Nothing at all for a song with nothing to say, so a page never claims what the chart does not.
 */
export function printNotice(
  song: { metadata: ChartMetadata; ccliNumber?: string | null },
  licence: string,
  author = ''
): string[] {
  const { metadata } = song
  const trailer = (metadata.ccliTrailer ?? '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
  const licenceLine = licence ? t('print-ccli-licence', { number: licence }) : ''
  if (trailer.length) {
    const hasLicence = trailer.some(line => LICENCE_LINE.test(line))
    const lines = hasLicence || !licenceLine ? trailer : [...trailer, licenceLine]
    return compact(lines, author)
  }
  const number = metadata.ccli || metadata.ccliSongNumber || song.ccliNumber || ''
  return [
    metadata.copyright?.trim() ?? '',
    number ? joined(t('print-ccli-song', { number }), licenceLine) : '',
  ].filter(Boolean)
}

/** A trailer's lines with the writers' line out (if it says what the title's does) and the licence on the song's line */
function compact(lines: string[], author: string): string[] {
  const writers = plain(author)
  const rest = lines.filter(line => !writers || plain(line) !== writers)
  const song = rest.findIndex(line => SONG_LINE.test(line))
  const licence = rest.findIndex(line => LICENCE_LINE.test(line) && !SONG_LINE.test(line))
  if (song < 0 || licence < 0) return rest
  const merged = [...rest]
  merged[song] = joined(merged[song], merged[licence])
  merged.splice(licence, 1)
  return merged
}
