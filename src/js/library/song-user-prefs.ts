/**
 * What a person has chosen for a song, wherever they play it: how the media player plays it (the click, the pad set). Kept on the
 * device, in localStorage for each space (`song-prefs-<space>`: by song id), and synced as the person's own (overlay-sync.ts).
 *
 * Two things were kept here before. They are no longer read, and go from the device and the account when the song's preferences
 * are next saved or synced (`withoutRetired`):
 * - a capo, until 2026-12: it is chosen for a song in a setlist (setlist/local-state.ts), and the next time may need none;
 * - how its sections are shown, until 2026-12-27: it was saved from the library, where a song is only tried (docs/PERSONAL_LAYER.md),
 *   and every setlist started from it.
 */

import { reportError } from '../telemetry/telemetry.ts'

export interface SongUserPrefs {
  /** The click twice per beat: true or false is this song's own choice; absent, by its tempo */
  doubleClick?: boolean
  /** The id of the pad set this song uses; absent, the one chosen for the device */
  padSetId?: string
}

/** What the media player takes from a song's preferences */
export type SongMediaPrefs = Pick<SongUserPrefs, 'doubleClick' | 'padSetId'>

/** A song's preferences as stored, without what is no longer kept among them (see above) */
export function withoutRetired<T extends object>(prefs: T): Omit<T, 'capo' | 'sectionDefaults'> {
  const {
    capo: _capo,
    sectionDefaults: _sections,
    ...rest
  } = prefs as T & { capo?: unknown; sectionDefaults?: unknown }
  return rest
}

/** Each song's preferences as stored, without what is no longer kept; a song left with none is dropped */
function songsWithoutRetired(all: Record<string, object>): Record<string, SongUserPrefs> {
  const songs: Record<string, SongUserPrefs> = {}
  for (const [songId, prefs] of Object.entries(all)) {
    const kept = withoutRetired(prefs)
    if (Object.keys(kept).length > 0) songs[songId] = kept
  }
  return songs
}

/**
 * Get user preferences for a specific song
 * @param songId - Deterministic song ID (e.g., "ccli-12345" or "title-...")
 * @param spaceId - Space ID
 * @returns Song preferences or null if none exist
 */
export function getSongUserPrefs(songId: string, spaceId: string): SongUserPrefs | null {
  if (!songId || !spaceId) return null

  try {
    const key = `song-prefs-${spaceId}`
    const allPrefs = JSON.parse(localStorage.getItem(key) || '{}')
    return songsWithoutRetired(allPrefs)[songId] ?? null
  } catch (error) {
    console.error('[SongUserPrefs] Error loading preferences:', error)
    return null
  }
}

/**
 * Set or clear one preference of a song. `undefined` clears it (back to the default), and a
 * song left with no preferences is dropped.
 */
export function setSongUserPref<K extends keyof SongUserPrefs>(
  songId: string,
  spaceId: string,
  name: K,
  value: SongUserPrefs[K] | undefined
) {
  if (!songId || !spaceId) return
  const prefs = { ...getSongUserPrefs(songId, spaceId) }
  if (value === undefined) delete prefs[name]
  else prefs[name] = value
  if (Object.keys(prefs).length === 0) {
    clearSongUserPrefs(songId, spaceId)
    return
  }
  try {
    const key = `song-prefs-${spaceId}`
    const allPrefs = JSON.parse(localStorage.getItem(key) || '{}')
    allPrefs[songId] = prefs
    localStorage.setItem(key, JSON.stringify(allPrefs))
  } catch (error) {
    console.error('[SongUserPrefs] Error saving preferences:', error)
    reportError(error, { 'chordless.error.where': 'song-prefs.save' })
  }
}

/**
 * Clear user preferences for a specific song
 * @param songId - Deterministic song ID
 * @param spaceId - Space ID
 */
export function clearSongUserPrefs(songId: string, spaceId: string) {
  if (!songId || !spaceId) return

  try {
    const key = `song-prefs-${spaceId}`
    const allPrefs = JSON.parse(localStorage.getItem(key) || '{}')
    delete allPrefs[songId]
    localStorage.setItem(key, JSON.stringify(allPrefs))
  } catch (error) {
    console.error('[SongUserPrefs] Error clearing preferences:', error)
    reportError(error, { 'chordless.error.where': 'song-prefs.clear' })
  }
}

/**
 * Get all song preferences for the space (for debugging/export)
 * @param spaceId - Space ID
 * @returns All preferences, by song ID
 */
export function getAllSongUserPrefs(spaceId: string): Record<string, SongUserPrefs> {
  if (!spaceId) return {}

  try {
    const key = `song-prefs-${spaceId}`
    return songsWithoutRetired(JSON.parse(localStorage.getItem(key) || '{}'))
  } catch (error) {
    console.error('[SongUserPrefs] Error loading all preferences:', error)
    reportError(error, { 'chordless.error.where': 'song-prefs.load' })
    return {}
  }
}

/**
 * Clear all song preferences for the space
 * @param spaceId - Space ID
 */
export function clearAllSongUserPrefs(spaceId: string) {
  if (!spaceId) return

  try {
    const key = `song-prefs-${spaceId}`
    localStorage.removeItem(key)
  } catch (error) {
    console.error('[SongUserPrefs] Error clearing all preferences:', error)
  }
}
