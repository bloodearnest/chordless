/**
 * Setlists that play a version of a song other than the one the library would have them play (docs/SONG_VERSIONS.md, "Moving setlists to another
 * version"): those to come whose version is not the song's default, or was deleted, and what a deleted song can be replaced with.
 */
import type { Setlist, SetlistEntry, SongRecord, Space } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { chosenMeId, getSignedInUser } from './people.ts'
import { controlsSetlist } from './setlist-control.ts'
import { findExistingSong, versionForEntry } from './song-utils.ts'
import { entryPlaying } from './song-versions.ts'
import { getSpaceById, listSpaces, syncsBack } from './space.ts'
import { toLocalDateString } from './utils/date-utils.ts'

/** A setlist to come, and the version of the song it plays */
export interface PlaysAnother {
  setlist: Setlist
  version: SongRecord
}

export interface OnAnother {
  /** The song's default, for them to play */
  to: SongRecord
  setlists: PlaysAnother[]
}

const isDefault = (versions: SongRecord[]): SongRecord | undefined => {
  const kept = versions.filter(version => !version.deletedAt)
  return kept.find(version => version.isDefault) ?? kept[0]
}

/** Whether the person may change a setlist of a library for everyone: another team's is that team's space's to say */
async function mayChange(db: ChordlessDB): Promise<(setlist: Setlist) => boolean> {
  const own = await getSpaceById(db.spaceId)
  const teams = new Map<string, Space>()
  if (own?.team?.churchId)
    for (const space of await listSpaces()) if (space.team) teams.set(space.team.id, space)
  const people = await db.getAllPeople()
  /* v8 ignore next 4 -- signed in or not is one expression: the rule's own tests cover both (setlist-control) */
  const me = {
    email: (await getSignedInUser())?.email ?? null,
    chosenPersonId: chosenMeId(db.spaceId),
  }
  return setlist => {
    const space = (setlist.teamId && teams.get(setlist.teamId)) || own
    return Boolean(space && syncsBack(space)) && controlsSetlist(setlist, space, people, me)
  }
}

/** The setlists to come that play a version of the song other than its default, the soonest first. Null where there are none, or no version to play */
export async function setlistsOnAnother(
  db: ChordlessDB,
  songId: string
): Promise<OnAnother | null> {
  const versions = await db.getSongVariants(songId, { includeDeleted: true })
  const to = isDefault(versions)
  if (!to) return null
  const today = toLocalDateString(new Date())
  const may = await mayChange(db)
  const setlists: PlaysAnother[] = []
  for (const setlist of await db.getAllSetlists({ acrossLibrary: true })) {
    if (setlist.date < today || setlist.deletedAt || setlist.received || !may(setlist)) continue
    const version = setlist.songs
      .filter(entry => entry.songId === songId)
      .map(entry => versionForEntry(entry, versions))
      .find(playing => playing && playing.uuid !== to.uuid)
    if (version) setlists.push({ setlist, version })
  }
  setlists.sort((a, b) => a.setlist.date.localeCompare(b.setlist.date))
  return setlists.length ? { to, setlists } : null
}

/**
 * Have setlists play a version of the song they have, in the key and tempo each showed. A structure is taken off, as it names sections of the
 * version it was set on. Gives what puts them back as they were, but for those changed again since.
 */
export async function playInstead(
  db: ChordlessDB,
  to: SongRecord,
  setlistIds: string[]
): Promise<() => Promise<void>> {
  const versions = await db.getSongVariants(to.id, { includeDeleted: true })
  const changed = new Map<string, { was: SetlistEntry; now: SetlistEntry }[]>()
  await db.updateLibrarySetlists(setlist => {
    if (!setlistIds.includes(setlist.id)) return false
    const entries: { was: SetlistEntry; now: SetlistEntry }[] = []
    setlist.songs = setlist.songs.map(entry => {
      const playing = entry.songId === to.id ? versionForEntry(entry, versions) : undefined
      if (!playing || playing.uuid === to.uuid) return entry
      const { structure: _structure, ...now } = entryPlaying(entry, playing, to)
      entries.push({ was: entry, now })
      return now
    })
    if (!entries.length) return false
    setlist.modifiedDate = new Date().toISOString()
    changed.set(setlist.id, structuredClone(entries))
    return true
  })
  return async () => {
    await db.updateLibrarySetlists(setlist => {
      let put = 0
      setlist.songs = setlist.songs.map(entry => {
        const moved = changed
          .get(setlist.id)
          ?.find(
            ({ now }) =>
              now.songUuid === entry.songUuid && now.key === entry.key && now.tempo === entry.tempo
          )
        if (!moved || entry.structure) return entry
        put++
        const { songUuid, key, tempo, structure } = moved.was
        return { ...entry, songUuid, key, tempo, ...(structure ? { structure } : {}) }
      })
      if (put) setlist.modifiedDate = new Date().toISOString()
      return put > 0
    })
  }
}

/** What the library has in place of a song that was deleted: another version of it, or the same song that came again (by its CCLI number, or its title) */
export async function replacementFor(
  db: ChordlessDB,
  song: Pick<SongRecord, 'id' | 'ccliNumber'> & { title: string }
): Promise<SongRecord | null> {
  const version = isDefault(await db.getSongVariants(song.id))
  return version ?? findExistingSong(song.ccliNumber, song.title, db)
}
