/** Which version of a song a setlist's entry plays, and so when each was last played (docs/SONG_VERSIONS.md) */
import type { SetlistEntry, SongRecord } from '../data-types.ts'
import type { SongUsage } from '../db.ts'
import { toLocalDateString } from '../utils/date-utils.ts'

/**
 * The version of a song that a setlist entry plays: the one it names (`songUuid`), or, when that is
 * not among the song's versions (it is not in this library, or it is another song's now), the
 * song's default. An entry points at one version (docs/SONG_VERSIONS.md): a song's other versions are
 * not what it plays, and a version that was played is not the one that has not been.
 *
 * @param versions All the versions of the entry's song (those with its id)
 */
export function versionForEntry<T extends Pick<SongRecord, 'uuid' | 'isDefault'>>(
  entry: Pick<SetlistEntry, 'songUuid'>,
  versions: T[]
): T | undefined {
  return (
    versions.find(version => version.uuid === entry.songUuid) ??
    versions.find(version => version.isDefault) ??
    versions[0]
  )
}

/** Of the setlists a song is in, those that play this version of it (see versionForEntry) */
export function usageOfVersion(
  uuid: string,
  usage: SongUsage[],
  versions: Pick<SongRecord, 'uuid' | 'isDefault'>[]
): SongUsage[] {
  return usage.filter(entry => versionForEntry(entry, versions)?.uuid === uuid)
}

/** The date of the last of these setlists (newest first) up to today, or else of the next one; null where there is none */
export function lastUsedIn(usage: SongUsage[], now = new Date()): string | null {
  const today = toLocalDateString(now)
  const dates = usage.map(entry => entry.setlistDate).filter(Boolean)
  return dates.find(date => date <= today) ?? dates.at(-1) ?? null
}
