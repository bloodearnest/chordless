/**
 * Moving a device from one local IndexedDB database per space to one per library (docs/DEVICE_LIBRARIES.md, "Moving each
 * device"): the Personal space becomes `personal`, and a church's teams, each a copy of the church's library, become one
 * `church-<id>`, with each setlist marked with its team.
 *
 * It only copies. Each new database is made whole, checked against what it was made from, and only then recorded in the
 * registry (`libraries-db.ts`); the old databases are left as they are, so a move that fails or is cut off loses nothing and
 * starts again from the beginning. What the server said of a library (its etag, whether it was synced yet) is not carried
 * over: the new database has no word from the server, so the library is recorded as waiting on a sync (`syncAfter`), and its
 * first sync reads everything again. The edits still waiting to be sent are carried over, so that read does not undo them.
 */
import type { Person, Setlist, SongRecord, Space, SpaceOutboxRecord } from './data-types.ts'
import { ChordlessDB } from './db.ts'
import type { LibraryRecord, LibraryRegistry, TeamRecord } from './libraries-db.ts'
import { requestResult, transactionDone } from './utils/idb.ts'

/** The name of the Personal library's local IndexedDB database */
export const PERSONAL_LIBRARY = 'personal'

/** The name of a church's library's local IndexedDB database */
export const churchLibraryName = (churchId: string): string => `church-${churchId}`

/** What a move did, for the caller to tell of (and for tests) */
export interface MoveReport {
  /** The libraries made now */
  moved: string[]
  /** The libraries that were already made, and left as they are */
  already: string[]
  /** Spaces that are in neither library (a second Personal space) */
  skipped: { space: string; why: string }[]
  /** Waiting edits dropped because another copy of the same record had a newer one */
  droppedEdits: number
  /** Songs that were in more than one team's local IndexedDB database, and which copy was kept */
  duplicateSongs: number
}

type Row = Record<string, unknown>

const libraryStores = [
  'songs',
  'chordpro',
  'setlists',
  'setlist_local',
  'scores',
  'people',
  'song_index',
  'pad_sets',
  'space_outbox',
]

/** The people and setlists and so on of one old local IndexedDB database, read whole */
interface Source {
  space: Space
  teamId?: string
  songs: SongRecord[]
  chordpro: Row[]
  setlists: Setlist[]
  setlistLocal: Row[]
  scores: Row[]
  people: Person[]
  songIndex: Row[]
  padSets: Row[]
  outbox: SpaceOutboxRecord[]
}

async function readSource(space: Space): Promise<Source> {
  const db = new ChordlessDB(space.id)
  await db.init()
  try {
    const idb = db.db as IDBDatabase
    // Read linked records together so a concurrent write cannot split the copy across revisions.
    const tx = idb.transaction(libraryStores, 'readonly')
    const all = <T>(store: string) => requestResult<T[]>(tx.objectStore(store).getAll())
    const [songs, chordpro, setlists, setlistLocal, scores, people, songIndex, padSets, outbox] =
      await Promise.all([
        all<SongRecord>('songs'),
        all<Row>('chordpro'),
        all<Setlist>('setlists'),
        all<Row>('setlist_local'),
        all<Row>('scores'),
        all<Person>('people'),
        all<Row>('song_index'),
        all<Row>('pad_sets'),
        all<SpaceOutboxRecord>('space_outbox'),
      ])
    return {
      space,
      teamId: space.team?.id,
      songs,
      chordpro,
      setlists,
      setlistLocal,
      scores,
      people,
      songIndex,
      padSets,
      outbox,
    }
  } finally {
    db.db?.close()
  }
}

/** What goes in a new library's local IndexedDB database, from the sources (one for the Personal space, a church's teams') */
interface Merged {
  songs: SongRecord[]
  chordpro: Row[]
  setlists: Setlist[]
  setlistLocal: Row[]
  scores: Row[]
  people: Person[]
  songIndex: Row[]
  padSets: Row[]
  outbox: SpaceOutboxRecord[]
  droppedEdits: number
  duplicateSongs: number
}

const newer = (a: { modifiedDate: string }, b: { modifiedDate: string }) =>
  a.modifiedDate >= b.modifiedDate

/** One record for each key: the newest of those with it, the first if they are as new */
function byKey<T extends { modifiedDate: string }>(records: T[], key: (record: T) => string): T[] {
  const kept = new Map<string, T>()
  for (const record of records) {
    const was = kept.get(key(record))
    if (!was || !newer(was, record)) kept.set(key(record), record)
  }
  return [...kept.values()]
}

function mergeSources(sources: Source[]): Merged {
  const waiting = (source: Source, kind: string, id: string) =>
    source.outbox.some(entry => entry.change.kind === kind && entry.change.id === id)

  // A song in more than one source is one song: the copy with a waiting edit is the one (the newer if more than one has),
  // else the newer copy
  const chosen = new Map<string, { song: SongRecord; from: Source }>()
  let duplicateSongs = 0
  for (const source of sources) {
    for (const song of source.songs) {
      const was = chosen.get(song.uuid)
      if (!was) {
        chosen.set(song.uuid, { song, from: source })
        continue
      }
      duplicateSongs++
      const mine = waiting(source, 'song', song.uuid)
      const theirs = waiting(was.from, 'song', song.uuid)
      if (mine === theirs ? !newer(was.song, song) : mine)
        chosen.set(song.uuid, { song, from: source })
    }
  }
  const songs = [...chosen.values()].map(each => each.song)
  const chart = new Map<string, Row>()
  const score = new Map<string, Row>()
  const index = new Map<string, Row>()
  for (const { song, from } of chosen.values()) {
    const row = from.chordpro.find(each => each.id === song.chordproFileId)
    if (row) chart.set(String(row.id), row)
    const own = from.scores.find(each => each.uuid === song.uuid)
    if (own) score.set(song.uuid, own)
    const entry = from.songIndex.find(each => each.songUuid === song.uuid)
    if (entry) index.set(song.uuid, entry)
  }

  const setlists = byKey(
    sources.flatMap(source =>
      source.setlists.map(setlist =>
        source.teamId ? { ...setlist, teamId: source.teamId } : setlist
      )
    ),
    setlist => setlist.id
  )
  const kept = new Set(setlists.map(setlist => setlist.id))

  // The waiting edits: every one, but one for each record: a song's is the chosen copy's, any other the newest
  let droppedEdits = 0
  const outbox = new Map<string, SpaceOutboxRecord>()
  for (const source of sources) {
    for (const entry of source.outbox) {
      const { kind, id } = entry.change
      if (kind === 'song' && chosen.get(id)?.from !== source) {
        droppedEdits++
        continue
      }
      const edit = source.teamId && kind === 'setlist' ? { ...entry, teamId: source.teamId } : entry
      const was = outbox.get(`${kind}:${id}`)
      if (was) droppedEdits++
      // (entry ids are ulids: the later is the newer)
      if (!was || was.id < edit.id) outbox.set(`${kind}:${id}`, edit)
    }
  }

  const padSets = new Map<string, Row>()
  for (const source of sources)
    for (const set of source.padSets)
      if (!padSets.has(String(set.padSetId))) padSets.set(String(set.padSetId), set)
  const local = new Map<string, Row>()
  for (const source of sources)
    for (const row of source.setlistLocal)
      if (kept.has(String(row.setlistId)) && !local.has(String(row.setlistId)))
        local.set(String(row.setlistId), row)

  return {
    songs,
    chordpro: [...chart.values()],
    setlists,
    setlistLocal: [...local.values()],
    scores: [...score.values()],
    people: byKey(
      sources.flatMap(source => source.people),
      person => person.id
    ),
    songIndex: [...index.values()],
    padSets: [...padSets.values()],
    outbox: [...outbox.values()],
    droppedEdits,
    duplicateSongs,
  }
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    /* v8 ignore next -- a browser does not fail to delete a database, short of its storage being gone */
    request.onerror = () => reject(request.error)
  })
}

/** Make the library's local IndexedDB database (from nothing: one left by a move that was cut off is deleted first) */
async function writeLibrary(name: string, merged: Merged): Promise<void> {
  await deleteDatabase(name)
  const db = new ChordlessDB(name)
  await db.init()
  try {
    const idb = db.db as IDBDatabase
    const tx = idb.transaction(libraryStores, 'readwrite')
    const put = (store: string, rows: unknown[]) => {
      for (const row of rows) tx.objectStore(store).put(row)
    }
    put('songs', merged.songs)
    put('chordpro', merged.chordpro)
    put('setlists', merged.setlists)
    put('setlist_local', merged.setlistLocal)
    put('scores', merged.scores)
    put('people', merged.people)
    put('song_index', merged.songIndex)
    put('pad_sets', merged.padSets)
    put('space_outbox', merged.outbox)
    await transactionDone(tx)
  } finally {
    db.db?.close()
  }
}

/** Read the new library back, and say what is missing from it that `merged` has (nothing, when it was made whole) */
async function missingFrom(name: string, merged: Merged): Promise<string[]> {
  const db = new ChordlessDB(name)
  await db.init()
  const problems: string[] = []
  try {
    const idb = db.db as IDBDatabase
    const keys = async (store: string) =>
      new Set(
        (
          await requestResult(idb.transaction([store], 'readonly').objectStore(store).getAllKeys())
        ).map(String)
      )
    const check = async (store: string, wanted: string[]) => {
      const have = await keys(store)
      for (const key of wanted) if (!have.has(key)) problems.push(`${store}: ${key}`)
    }
    await check(
      'songs',
      merged.songs.map(song => song.uuid)
    )
    await check(
      'chordpro',
      merged.chordpro.map(row => String(row.id))
    )
    await check(
      'setlists',
      merged.setlists.map(setlist => setlist.id)
    )
    await check(
      'setlist_local',
      merged.setlistLocal.map(row => String(row.setlistId))
    )
    await check(
      'scores',
      merged.scores.map(row => String(row.uuid))
    )
    await check(
      'people',
      merged.people.map(person => person.id)
    )
    await check(
      'song_index',
      merged.songIndex.map(row => String(row.songUuid))
    )
    await check(
      'pad_sets',
      merged.padSets.map(row => String(row.padSetId))
    )
    await check(
      'space_outbox',
      merged.outbox.map(entry => entry.id)
    )
    // (a setlist is there as well as its key: its team, and what it holds)
    const setlists = (await requestResult(
      idb.transaction(['setlists'], 'readonly').objectStore('setlists').getAll()
    )) as Setlist[]
    for (const wanted of merged.setlists) {
      const have = setlists.find(setlist => setlist.id === wanted.id)
      /* v8 ignore next 3 -- see the check in moveToLibraries */
      if (have && JSON.stringify(have) !== JSON.stringify(wanted))
        problems.push(`setlists: ${wanted.id} differs`)
    }
  } finally {
    db.db?.close()
  }
  return problems
}

/* v8 ignore start -- see the check in moveToLibraries */
export class MoveCheckFailed extends Error {
  constructor(library: string, problems: string[]) {
    super(`The ${library} library was not made whole: ${problems.slice(0, 5).join(', ')}`)
    this.name = 'MoveCheckFailed'
  }
}
/* v8 ignore stop */

/** The one Personal space of the device, if more than one: the moved one, else the one called Personal, else the first made */
function chooseOwn(own: Space[]): Space | undefined {
  return (
    own.find(space => space.server) ??
    own.find(space => space.name === 'Personal') ??
    [...own].sort((a, b) => a.createdDate.localeCompare(b.createdDate))[0]
  )
}

/** The teams' records, as the registry keeps them */
const teamRecord = (space: Space): TeamRecord => ({
  id: (space.team as NonNullable<Space['team']>).id,
  churchId: (space.team as NonNullable<Space['team']>).churchId as string,
  name: space.name,
  role: space.team?.role,
})

/**
 * Make the libraries of this device from its spaces. A library already recorded is left as it is. Each new one is made, checked
 * and only then recorded, so a throw leaves the registry as it was (the earlier libraries are kept). Not for the app to call
 * yet: it switches to the libraries when the sync is rebuilt around them (docs/DEVICE_LIBRARIES.md, step 3).
 * @throws MoveCheckFailed if a library read back from its new local IndexedDB database is not what it was made from
 */
export async function moveToLibraries(
  spaces: Space[],
  registry: LibraryRegistry,
  now: () => string = () => new Date().toISOString()
): Promise<MoveReport> {
  const report: MoveReport = {
    moved: [],
    already: [],
    skipped: [],
    droppedEdits: 0,
    duplicateSongs: 0,
  }
  const churches = new Map<string, Space[]>()
  const own: Space[] = []
  for (const space of spaces) {
    if (!space.team) own.push(space)
    else if (space.team.churchId)
      churches.set(space.team.churchId, [...(churches.get(space.team.churchId) ?? []), space])
    else report.skipped.push({ space: space.id, why: 'a team that has not moved into its church' })
  }
  const personal = chooseOwn(own)
  for (const space of own)
    if (space !== personal) report.skipped.push({ space: space.id, why: 'a second Personal space' })

  const libraries: { record: Omit<LibraryRecord, 'movedAt' | 'syncAfter'>; from: Space[] }[] = []
  if (personal)
    libraries.push({
      record: {
        id: PERSONAL_LIBRARY,
        kind: 'personal',
        name: personal.name,
        movedFrom: [personal.id],
        ...(personal.server ? { libraryId: personal.server.libraryId } : {}),
      },
      from: [personal],
    })
  for (const [churchId, teams] of churches)
    libraries.push({
      record: {
        id: churchLibraryName(churchId),
        kind: 'church',
        churchId,
        name: teams[0].name,
        movedFrom: teams.map(team => team.id),
      },
      from: teams,
    })

  for (const { record, from } of libraries) {
    if (await registry.getLibrary(record.id)) {
      report.already.push(record.id)
      continue
    }
    const merged = mergeSources(await Promise.all(from.map(readSource)))
    await writeLibrary(record.id, merged)
    const problems = await missingFrom(record.id, merged)
    /* v8 ignore next 4 -- a copy that does not read back whole needs a browser that lost what it was given */
    if (problems.length) {
      await deleteDatabase(record.id)
      throw new MoveCheckFailed(record.id, problems)
    }
    if (record.kind === 'church') await registry.putTeams(from.map(teamRecord))
    await registry.putLibrary({ ...record, movedAt: now(), syncAfter: 'pending' })
    report.moved.push(record.id)
    report.droppedEdits += merged.droppedEdits
    report.duplicateSongs += merged.duplicateSongs
  }
  return report
}
