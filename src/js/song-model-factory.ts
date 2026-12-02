import type { LoadedSong, SetlistEntry } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { LibrarySong } from './models/library-song.ts'
import { SetlistSong } from './models/setlist-song.ts'
import type { RuntimeSong } from './setlist/runtime-songs.ts'

/**
 * Factory for creating SongModel instances from runtime song data
 *
 * This provides a bridge between the current runtime song objects
 * and the new SongModel abstraction for persistence.
 */

/** What a song with its own edits stands in for its canonical song: the edited chart */
function editedSongStandIn(runtimeSong: RuntimeSong, setlistEntry: SetlistEntry): LoadedSong {
  return {
    id: setlistEntry.songId,
    uuid: setlistEntry.songUuid,
    title: runtimeSong.title,
    parsed: runtimeSong.parsed,
    originalKey: runtimeSong.originalKey,
  }
}

/**
 * Create a SetlistSong model for a song in a setlist
 *
 * @param runtimeSong - Runtime song object from this.songs[]
 * @param setlistEntry - Entry from setlist.songs[]
 * @param canonicalSong - Full canonical song with parsed content; null if there is none, and the
 *   model then gets one made from the runtime song
 * @param setlistId - Setlist ID
 * @param db - Database instance
 * @param spaceId - Space ID
 */
export function createSetlistSongModel(
  runtimeSong: RuntimeSong,
  setlistEntry: SetlistEntry,
  canonicalSong: LoadedSong | null,
  setlistId: string,
  db: ChordlessDB,
  spaceId: string
): SetlistSong {
  const songIndex = runtimeSong.songIndex

  // Create SetlistSong model
  const model = new SetlistSong(
    setlistEntry,
    canonicalSong ?? editedSongStandIn(runtimeSong, setlistEntry),
    setlistId,
    db,
    spaceId,
    songIndex
  )

  // Sync current runtime state into model (if changed from defaults)
  if (runtimeSong.currentKey && runtimeSong.currentKey !== setlistEntry.key) {
    model.setKey(runtimeSong.currentKey)
  }

  // (the tempo it is played at: metadata.tempo is the one it was last drawn with, which a
  // tempo changed since would put back)
  if (runtimeSong.currentBPM && runtimeSong.currentBPM !== setlistEntry.tempo) {
    model.setTempo(runtimeSong.currentBPM)
  }

  if (runtimeSong.currentCapo !== undefined && runtimeSong.currentCapo !== 0) {
    model.setCapo(runtimeSong.currentCapo)
  }

  return model
}

/**
 * Create a LibrarySong model for a song in library view
 *
 * @param fullSong - Full song object with parsed content
 * @param db - Database instance
 * @param spaceId - Space ID
 */
export function createLibrarySongModel(
  fullSong: LoadedSong,
  db: ChordlessDB,
  spaceId: string
): LibrarySong {
  return new LibrarySong(fullSong, db, spaceId)
}
