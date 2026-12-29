/**
 * "Add to setlist" on a song that is open in the library (docs/PERSONAL_LAYER.md, "Looking through the library"): which setlists it can go
 * in, who that would be for, and putting it there as the person has it now.
 */

import type { SectionState, Setlist, SongWithContent, Space } from '../data-types.ts'
import { saveSongSections } from '../setlist/local-state.ts'
import { type ChangeIsFor, changeIsFor } from '../setlist/setlist-control.ts'
import { appendSong, notInChurchYet } from '../setlist/setlist-entry.ts'
import { listAllSetlists, type SpaceSetlist, withSpace } from '../spaces/all-spaces.ts'
import { leaderName } from '../spaces/leaders.ts'
import { databaseNameOf } from '../spaces/library-scope.ts'
import { whoIsHere } from '../spaces/people.ts'
import { isOneOfMine, listSpaces } from '../spaces/space.ts'

/** A song as it was tried in the library */
export interface TriedSong {
  song: SongWithContent
  /** The space it is listed under: its library may be shared by other teams of its church */
  spaceId: string
  key: string | null
  tempo: number | null
  /** How its sections are shown that the person changed, by the number each is kept under (`ChartSection.place`) */
  sections: Record<number, SectionState>
}

/** Where a song of a library can go */
export interface Places {
  /** Every setlist that can have it, the newest first: of the space it is in, or of any of the church's teams that read its library */
  setlists: SpaceSetlist[]
  /** The spaces a new one can be made in */
  makeIn: Space[]
}

export async function placesFor(spaceId: string): Promise<Places> {
  const library = await databaseNameOf(spaceId)
  const spaces: Space[] = []
  for (const space of (await listSpaces()).filter(isOneOfMine))
    if ((await databaseNameOf(space.id)) === library) spaces.push(space)
  const setlists = (await listAllSetlists(spaces)).filter(({ setlist }) => !setlist.deletedAt)
  return {
    setlists: setlists.sort((a, b) => b.setlist.date.localeCompare(a.setlist.date)),
    makeIn: spaces.filter(space => !space.readOnly && space.team?.role !== 'reader'),
  }
}

/** Who adding a song to a setlist is for, as far as can be told without asking, and who leads it, to ask with */
export async function askAbout({
  setlist,
  space,
}: SpaceSetlist): Promise<{ isFor: ChangeIsFor; leader: string }> {
  const [people, me] = await Promise.all([
    withSpace(space.id, db => db.getAllPeople()),
    whoIsHere(space.id),
  ])
  return {
    isFor: changeIsFor(setlist, space, people, me),
    leader: leaderName(people, setlist.leaderId, setlist.leaderName),
  }
}

/**
 * Put it at the end of a setlist: in the key it was tried in, and with its sections as the person has them, which are theirs alone.
 * `isNew`: the setlist was made for it, and is saved first
 * @returns the song's place in the setlist
 */
export async function addTried(
  { song, key, tempo, sections }: TriedSong,
  { setlist: { id }, setlist, space }: SpaceSetlist,
  { forMe = false, isNew = false } = {}
): Promise<number> {
  return withSpace(space.id, async db => {
    // (tried again after a failure, it may be there already)
    if (isNew && !(await db.getSetlist(id))) await db.addSetlist(setlist)
    const alone = forMe || (await notInChurchYet(space, song.uuid, db))
    let had = false
    const saved = await db.updateSetlist(id, (stored: Setlist) => {
      had = stored.songs.some(({ songUuid }) => songUuid === song.uuid)
      appendSong(stored, song, { key, tempo, forMe: alone })
      stored.modifiedDate = new Date().toISOString()
    })
    if (!saved) throw new Error('Setlist not found')
    // (a song that is there twice is shown the same way in both places: one that was there keeps how it is shown, unless it was changed here)
    if (!had || Object.keys(sections).length)
      saveSongSections(id, { songId: song.id, songUuid: song.uuid }, sections, saved.songs)
    return saved.songs.length - 1
  })
}
