/**
 * Setlists that play a version of a song other than the one the library would have them play (docs/SONG_VERSIONS.md, "Moving setlists to another
 * version"): those to come whose version is not the song's default, or was deleted, and what a deleted song can be replaced with.
 */
import type { Setlist, SetlistEntry, SongRecord, Space } from './data-types.ts'
import type { ChordlessDB } from './db.ts'
import { isLeadSheetVersion } from './derived-rows.ts'
import { chosenMeId, getSignedInUser } from './people.ts'
import { controlsSetlist } from './setlist-control.ts'
import { listVersions } from './song-choice.ts'
import { findExistingSong, versionForEntry } from './song-utils.ts'
import { entryPlaying, namesOf } from './song-versions.ts'
import { getSpaceById, listSpaces, syncsBack } from './space.ts'
import { toLocalDateString } from './utils/date-utils.ts'

/** A setlist to come, and the version of the song it plays */
export interface PlaysAnother {
  setlist: Setlist
  version: SongRecord
}

export interface OnAnother {
  /** The versions they can be moved to, the song's default first */
  choices: SongRecord[]
  /** The one to suggest: the default, or what is in place of the deleted one that they all play */
  suggested: SongRecord
  /** Every setlist to come that has the song, the soonest first, with the versions it plays: more than one where it has the song twice */
  playing: { setlist: Setlist; versions: SongRecord[] }[]
  /** What to call each version of the song, those deleted too, by uuid */
  names: Awaited<ReturnType<typeof namesOf>>
}

/** The versions of a song that can be played instead of another, as the list of them has them: the default first */
const choicesOf = (versions: SongRecord[]): SongRecord[] =>
  listVersions(versions.filter(version => !version.deletedAt)).listed

/** Which of these is in place of a version that was deleted: one of the same CCLI number (a hymn has several, by other people), or else the default */
function inPlaceOf(
  gone: Pick<SongRecord, 'ccliNumber'>,
  choices: SongRecord[]
): SongRecord | undefined {
  const same = choices.filter(({ ccliNumber }) => ccliNumber && ccliNumber === gone.ccliNumber)
  return (
    same.find(version => version.isDefault) ??
    same.find(isLeadSheetVersion) ??
    same[0] ??
    choices[0]
  )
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

/** The setlists to come that have the song, where any plays a version other than its default. Null where none does, or there is no version to play */
export async function setlistsOnAnother(
  db: ChordlessDB,
  songId: string
): Promise<OnAnother | null> {
  const versions = await db.getSongVariants(songId, { includeDeleted: true })
  const choices = choicesOf(versions)
  const [byDefault] = choices
  if (!byDefault) return null
  const today = toLocalDateString(new Date())
  const may = await mayChange(db)
  const playing: OnAnother['playing'] = []
  for (const setlist of await db.getAllSetlists({ acrossLibrary: true })) {
    if (setlist.date < today || setlist.deletedAt || setlist.received || !may(setlist)) continue
    const played = setlist.songs
      .filter(entry => entry.songId === songId)
      .flatMap(entry => versionForEntry(entry, versions) ?? [])
    if (played.length) playing.push({ setlist, versions: played })
  }
  const others = playing
    .flatMap(({ versions: played }) => played)
    .filter(({ uuid }) => uuid !== byDefault.uuid)
  if (!others.length) return null
  playing.sort((a, b) => a.setlist.date.localeCompare(b.setlist.date))
  // (one that is still there may be the default of before: it is the default of now that they are to have)
  const places = new Set(
    others.map(version => (version.deletedAt ? inPlaceOf(version, choices) : byDefault))
  )
  const [only] = places
  const suggested = (places.size === 1 && only) || byDefault
  return { choices, suggested, playing, names: await namesOf(db, versions) }
}

/** Of those setlists, the ones that would change if they were moved to a version, with what each plays instead of it: not the default, where it has both */
export function playingAnother({ choices, playing }: OnAnother, to: SongRecord): PlaysAnother[] {
  return playing.flatMap(({ setlist, versions }) => {
    const others = versions.filter(({ uuid }) => uuid !== to.uuid)
    const version = others.find(({ uuid }) => uuid !== choices[0]?.uuid) ?? others[0]
    return version ? [{ setlist, version }] : []
  })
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

/**
 * What the library has in place of a song that was deleted: another version of it, or the same song that came again (by its CCLI number, or
 * its title), and all of that song's versions there are to choose from
 */
export async function replacementFor(
  db: ChordlessDB,
  song: Pick<SongRecord, 'id' | 'ccliNumber'> & { title: string }
): Promise<{ song: SongRecord; choices: SongRecord[] } | null> {
  let versions = await db.getSongVariants(song.id)
  if (!versions.length) {
    const again = await findExistingSong(song.ccliNumber, song.title, db)
    if (again) versions = await db.getSongVariants(again.id)
  }
  const choices = choicesOf(versions)
  const found = inPlaceOf(song, choices)
  return found ? { song: found, choices } : null
}
