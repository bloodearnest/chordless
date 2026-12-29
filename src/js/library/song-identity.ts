/** Which song a chart is of: its CCLI number or its title, the songs of the library that it may be, and moving a song to another identity */

import { ChordProParser } from '../chart/parser.ts'
import type { ChartMetadata, SongRecord } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { ulid } from '../ulid.ts'
import { defaultDB } from './song-read.ts'
import { normalizeTitle } from './song-title.ts'

/**
 * The library's songs that a chart may be of, the likeliest first, each as its default version: the one with its CCLI number, or else those of its title. Of
 * several of one title (docs/SONG_VERSIONS.md, "Two songs of one title"), one with another CCLI number comes after one with none
 */
export async function findSongsLike(
  ccliNumber: string | null | undefined,
  title: string | null | undefined,
  db: ChordlessDB
): Promise<SongRecord[]> {
  const byNumber = ccliNumber ? await db.findSongByCCLI(ccliNumber) : []
  if (byNumber.length) return [byNumber.find(song => song.isDefault) ?? byNumber[0]]
  const found = new Map<string, SongRecord>()
  for (const song of title ? await db.findSongByNormalizedTitle(normalizeTitle(title)) : [])
    if (song.isDefault || !found.has(song.id)) found.set(song.id, song)
  // (a song whose default has another title is found by a version that is not its default)
  const after = (song: SongRecord) =>
    Number(!song.isDefault) * 2 + Number(otherNumber(song.ccliNumber, ccliNumber))
  return [...found.values()].sort((a, b) => after(a) - after(b))
}

/**
 * Find existing song by CCLI number or title
 *
 * @param ccliNumber - CCLI number
 * @param title - Song title
 * @param db - Optional database instance
 * @returns Existing song or null
 */
export async function findExistingSong(
  ccliNumber: string | null | undefined,
  title: string | null | undefined,
  db: ChordlessDB | null = null
): Promise<SongRecord | null> {
  const [song] = await findSongsLike(ccliNumber, title, db ?? (await defaultDB()))
  return song ?? null
}

/** Who a chart is: the CCLI number and title that identify its song, and the song's id */
export interface ChartIdentity {
  ccliNumber: string | null
  title: string
  titleNormalized: string
  id: string
}

/**
 * The identity of a chart's song. The chart's own CCLI number and title win; `fallback` is what
 * to use for those it lacks, and `fallback.id` an id the song already has. The id is the CCLI
 * number's, else the title's, else (no title at all) a new one: untitled songs are not one song.
 */
export function chartIdentity(
  metadata: ChartMetadata,
  fallback: { ccliNumber?: string | null; title?: string | null; id?: string | null } = {}
): ChartIdentity {
  const ccliNumber = metadata.ccliSongNumber || metadata.ccli || fallback.ccliNumber || null
  const named = metadata.title || fallback.title
  const title = named || 'Untitled'
  const titleNormalized = normalizeTitle(title)
  const derivedId = ccliNumber
    ? `ccli-${ccliNumber}`
    : named
      ? `title-${titleNormalized}`
      : `song-${ulid()}`
  return { ccliNumber, title, titleNormalized, id: fallback.id || derivedId }
}

/**
 * Make every variant of a song (and the setlist entries that name it) the song a chart is of:
 * its id, CCLI number and title. An official chart of a hand-made song is the same song under
 * the CCLI number, and its variants have to follow.
 */
export async function moveToIdentity(
  db: ChordlessDB,
  oldId: string,
  identity: ChartIdentity,
  now: string
): Promise<void> {
  if (oldId === identity.id) return
  for (const variant of await db.getSongVariants(oldId)) {
    await db.saveSong({
      ...variant,
      id: identity.id,
      // (a number of its own is the chart's, and stays: only one that has none takes the song's)
      ccliNumber: variant.ccliNumber ?? identity.ccliNumber,
      title: identity.title,
      titleNormalized: identity.titleNormalized,
      metadataChangedAt: now,
    })
  }
  for (const setlist of await db.getAllSetlists()) {
    if (!setlist.songs.some(entry => entry.songId === oldId)) continue
    await db.saveSetlist({
      ...setlist,
      songs: setlist.songs.map(entry =>
        entry.songId === oldId ? { ...entry, songId: identity.id } : entry
      ),
      modifiedDate: now,
    })
  }
}

/** Whether two songs have CCLI numbers that are not the same: two of a hymn, by other people */
export const otherNumber = (a: string | null | undefined, b: string | null | undefined): boolean =>
  Boolean(a && b && a !== b)

/**
 * The identity of the song an incoming chart is of, when the library already has it: the chart's
 * own CCLI number and title, else the library song's (a hand-made chart added to an official
 * song is still that song). One with another CCLI number than the song's is a variant of it with a number
 * of its own: the song stays what it is.
 */
export function identityOver(existing: SongRecord, chordproContent: string): ChartIdentity {
  const identity = chartIdentity(new ChordProParser().parse(chordproContent).metadata, {
    ccliNumber: existing.ccliNumber,
    title: existing.title,
  })
  return otherNumber(existing.ccliNumber, identity.ccliNumber)
    ? { ...identity, id: existing.id }
    : identity
}
