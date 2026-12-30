import type { Setlist, SetlistEntry, SongRecord, Space } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { t } from '../text.ts'

/**
 * The key the library has a song in: its own, else its chart's. It is copied into the entry when a song goes in a setlist, so that a
 * change to it in the library changes no setlist there is (docs/DATA_MODEL.md, "Setlist")
 */
export const libraryKey = (song: Pick<SongRecord, 'key' | 'originalKey'>): string | null =>
  song.key || song.originalKey || null

/** The tempo the library has a song at: its own, else its chart's. Copied into the entry as the key is */
export const libraryTempo = (song: Pick<SongRecord, 'tempo' | 'originalTempo'>): number | null =>
  song.tempo ?? song.originalTempo ?? null

/** What a song is put in a setlist with */
export interface EntrySettings {
  /** The key it was chosen in; null for the library's (`libraryKey`), which is then copied */
  key: string | null
  /** Likewise: none for the library's (`libraryTempo`) */
  tempo?: number | null
  /** Added for the person alone (docs/PERSONAL_LAYER.md): on this device and their others, and nobody else's */
  forMe?: boolean
}

/** Put a song at the end of a setlist (a draft of it: `updateSetlist`) */
export function appendSong(
  setlist: Setlist,
  song: Pick<SongRecord, 'id' | 'uuid' | 'key' | 'originalKey' | 'tempo' | 'originalTempo'>,
  { key, tempo, forMe = false }: EntrySettings
): void {
  const entry: SetlistEntry = {
    order: setlist.songs.length,
    songId: song.id,
    songUuid: song.uuid,
    key: key || libraryKey(song),
    tempo: tempo ?? libraryTempo(song),
    notes: '',
    ...(forMe ? { local: true as const } : {}),
  }
  setlist.songs.push(entry)
}

/** Where a setlist has a song already (any version of it: the first, where it is there more than once), and what to say of it; undefined where it has it not */
export function songAlreadyIn(
  { songs }: Pick<Setlist, 'songs'>,
  { id, title }: { id: string; title: string }
): { index: number; entry: SetlistEntry; message: string } | undefined {
  const index = songs.findIndex(({ songId }) => songId === id)
  const entry = songs[index]
  if (!entry) return undefined
  const place = index + 1
  const message = entry.key
    ? t('song-twice-message-key', { title, place, key: entry.key })
    : t('song-twice-message', { title, place })
  return { index, entry, message }
}

/**
 * Whether a song has not got to its church's library yet (it was imported here, and not sent): an entry for it stays on this device until it
 * has, as nobody else could play it
 */
export async function notInChurchYet(
  space: Pick<Space, 'team'>,
  songUuid: string,
  db: ChordlessDB
): Promise<boolean> {
  return Boolean(space.team?.churchId) && !(await db.getSong(songUuid))?.version
}
