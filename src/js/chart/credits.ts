/**
 * Who made a song, as its chart says (docs/SONG_VERSIONS.md, "What is a variant's own"). SongSelect says it in one or more `{artist:}` lines, and who arranged it
 * among them ("Arranged by William Henry Monk"): that is of the arrangement, and tells two of a hymn apart, so it is kept from the writers.
 */
import type { ChartMetadata } from '../data-types.ts'

const ARRANGED = /^(?:arranged by|arrangement by|arr\.? by|arr\.)\s*:?\s+(.+)$/i
/** A new credit begins in the same line: "Words by A, Arranged by B" */
const NEXT = /\s*[,;|]\s*(?=(?:arranged by|arrangement by|arr\.? by|arr\.)\s)/i
/** A note in place of a name: "(Note: the composer has confirmed that …)" */
const NOTE = /^\(.*\)$/

const added = (names: string | undefined, more: string) =>
  !names || names === more ? more : `${names}, ${more}`

/**
 * Add a line of a chart that says who made it (`{artist: …}`, `{arranger: …}`) to what the lines before it said. Any other directive is said once: the last one
 * is what counts. Whether it was a credit
 */
export function addCredit(metadata: ChartMetadata, name: string, value: string): boolean {
  if (name === 'arranger') {
    metadata.arranger = added(metadata.arranger, value)
    return true
  }
  if (name !== 'artist') return false
  for (const credit of value.split(NEXT)) {
    const arranger = ARRANGED.exec(credit)?.[1]
    if (arranger) metadata.arranger = added(metadata.arranger, arranger)
    else if (!credit) metadata.artist ??= ''
    else if (!(NOTE.test(credit) && metadata.artist))
      metadata.artist = added(metadata.artist, credit)
  }
  return true
}

/** Who wrote a song and who arranged it, from a record that keeps them as one (`SongRecord.author`), as it did before they were read apart */
export function creditsOf(
  author: string | null | undefined
): Pick<ChartMetadata, 'artist' | 'arranger'> {
  const metadata: ChartMetadata = {}
  if (author) addCredit(metadata, 'artist', author)
  return metadata
}

/** What a chart says of itself that tells it from another of the same song: its own CCLI number, and who arranged it */
export function ownOf(chordpro: string): { ccli: string | null; arranger: string | null } {
  const metadata: ChartMetadata = {}
  for (const [, name = '', value = ''] of chordpro.matchAll(
    /^\s*\{\s*(artist|arranger|ccli)\s*:\s*([^}]*?)\s*\}/gim
  ))
    if (!addCredit(metadata, name.toLowerCase(), value)) metadata.ccli = value
  const said =
    /^CCLI Song #\s*(\d+)/im.exec(chordpro)?.[1] ?? /^\d+$/.exec(metadata.ccli ?? '')?.[0]
  return { ccli: said ?? null, arranger: metadata.arranger ?? null }
}

/**
 * Format artist names from a delimited string
 * Cleans up common prefixes like "Words by", "Music by", etc.
 *
 * @param artistString - Artist string (may contain multiple artists)
 * @returns Array of cleaned artist names
 */
export function formatArtistNames(artistString: string | null | undefined): string[] {
  if (!artistString) return []

  // Split by comma, semicolon, or pipe
  const artists = artistString.split(/[,;|]/).map(a => a.trim())

  // Clean up each artist name by removing "Words by", "Music by", "Music:", etc.
  const cleanedArtists = artists
    .map(artist => {
      return artist
        .replace(/^Words\s+by\s+/i, '')
        .replace(/^Music\s+by\s+/i, '')
        .replace(/^Music:\s*/i, '')
        .trim()
    })
    .filter(a => a.length > 0) // Remove empty strings

  return cleanedArtists
}
