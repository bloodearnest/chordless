/**
 * Song User Preferences Module
 *
 * Manages per-user, per-song preferences, kept on the device (and synced as the person's own:
 * overlay-sync.ts). These are personal defaults for section visibility and the media player
 * (double click, pad set).
 *
 * Not the capo: a capo is chosen for a song in a setlist (setlist/local-state.ts), and the next
 * time the song is played it may need none. A capo kept here before is no longer read, and goes
 * when the song's preferences are next saved or synced (`withoutCapo`).
 *
 * Storage: localStorage per space
 * Key format: 'song-prefs-${spaceId}'
 *
 * Structure:
 * {
 *   "song-id-1": {
 *     sectionDefaults: {
 *       "0": { hideMode: 'none', isCollapsed: false, isHidden: false },
 *       "1": { hideMode: 'chords', isCollapsed: false, isHidden: false }
 *     }
 *   }
 * }
 */

import type { SectionState } from './data-types.ts'
import { reportError } from './telemetry/telemetry.ts'

/** One song's preferences, by the number each section is kept under (`ChartSection.place`) */
export interface SongUserPrefs {
  sectionDefaults?: Record<string, SectionState>
  /** The click twice per beat: true or false is this song's own choice; absent, by its tempo */
  doubleClick?: boolean
  /** The id of the pad set this song uses; absent, the one chosen for the device */
  padSetId?: string
}

/** What the media player takes from a song's preferences */
export type SongMediaPrefs = Pick<SongUserPrefs, 'doubleClick' | 'padSetId'>

/** A song's preferences as stored, without the capo once kept among them (see above) */
export function withoutCapo<T extends object>(prefs: T): Omit<T, 'capo'> {
  const { capo: _, ...rest } = prefs as T & { capo?: unknown }
  return rest
}

/** Each song's preferences as stored, without capos; a song left with none is dropped */
function songsWithoutCapos(all: Record<string, object>): Record<string, SongUserPrefs> {
  const songs: Record<string, SongUserPrefs> = {}
  for (const [songId, prefs] of Object.entries(all)) {
    const kept = withoutCapo(prefs)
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
    return songsWithoutCapos(allPrefs)[songId] ?? null
  } catch (error) {
    console.error('[SongUserPrefs] Error loading preferences:', error)
    return null
  }
}

/**
 * Save user preferences for a specific song
 * @param songId - Deterministic song ID
 * @param spaceId - Space ID
 */
export function saveSongUserPrefs(songId: string, spaceId: string, prefs: SongUserPrefs) {
  if (!songId || !spaceId) {
    console.warn('[SongUserPrefs] Cannot save: missing songId or spaceId')
    return
  }

  try {
    const key = `song-prefs-${spaceId}`
    const allPrefs = JSON.parse(localStorage.getItem(key) || '{}')

    // Merge with existing prefs
    allPrefs[songId] = withoutCapo({
      ...allPrefs[songId],
      ...prefs,
    })

    localStorage.setItem(key, JSON.stringify(allPrefs))
  } catch (error) {
    console.error('[SongUserPrefs] Error saving preferences:', error)
    reportError(error, { 'chordless.error.where': 'song-prefs.save' })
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
  // saveSongUserPrefs merges, so a cleared preference has to go the long way round
  try {
    const key = `song-prefs-${spaceId}`
    const allPrefs = JSON.parse(localStorage.getItem(key) || '{}')
    allPrefs[songId] = prefs
    localStorage.setItem(key, JSON.stringify(allPrefs))
  } catch (error) {
    console.error('[SongUserPrefs] Error saving preferences:', error)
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
    return songsWithoutCapos(JSON.parse(localStorage.getItem(key) || '{}'))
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
