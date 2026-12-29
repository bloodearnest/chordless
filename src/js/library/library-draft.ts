/**
 * Saving several records of a library as one: all of them, or none (docs/IMPORT_WIZARD.md, "Saved whole"). What saves a song reads and
 * writes a draft of the library, and may take its time: IndexedDB ends a transaction that waits for anything but itself, so there cannot be one
 * open all that while. The draft remembers what was written, and reads as if it had been. At the end it is all written in one transaction.
 */
import type { ChordProRecord, ScoreRecord, Setlist, SongInput, SongRecord } from '../data-types.ts'
import { ChordlessDB, type LibraryChanges, NO_CHANGE } from '../db.ts'

/** How many times it is all done again because the library was changed meanwhile (by a sync, or another window) */
const TRIES = 3

/** The records of one kind: as they were when first read, and those that are to be written (null for one that goes) */
class Kept<T> {
  readonly before = new Map<string, T | undefined>()
  readonly now = new Map<string, T | null>()

  #seen(id: string, record: T | undefined): void {
    if (!this.before.has(id)) this.before.set(id, structuredClone(record))
  }

  async one(id: string, read: () => Promise<T | undefined>): Promise<T | undefined> {
    const written = this.now.get(id)
    // (a copy, as a database gives: whoever reads it may change it)
    if (written !== undefined) return structuredClone(written) ?? undefined
    const record = await read()
    this.#seen(id, record)
    return record
  }

  /** The records a database gave, as the draft has them: in the order of their ids, as the database's are */
  many(records: T[], idOf: (record: T) => string, isOne: (record: T) => boolean): T[] {
    for (const record of records) this.#seen(idOf(record), record)
    const written = [...this.now.values()].filter(record => record !== null && isOne(record as T))
    return [
      ...records.filter(record => !this.now.has(idOf(record))),
      ...(structuredClone(written) as T[]),
    ].sort((a, b) => (idOf(a) < idOf(b) ? -1 : 1))
  }

  async write(id: string, record: T | null, read: () => Promise<T | undefined>): Promise<void> {
    if (!this.before.has(id)) this.#seen(id, await read())
    this.now.set(id, structuredClone(record))
  }
}

/** The database a draft reads. A write that the draft does not know of is refused, and so cannot get into the library by itself */
const onlyRead = (db: IDBDatabase) =>
  ({
    transaction: (stores: string[], mode: IDBTransactionMode) => {
      if (mode !== 'readonly') throw new Error('A draft of a library cannot make this change')
      return db.transaction(stores, mode)
    },
  }) as unknown as IDBDatabase

class LibraryDraft extends ChordlessDB {
  #songs = new Kept<SongRecord>()
  #charts = new Kept<ChordProRecord>()
  #scores = new Kept<ScoreRecord>()
  #setlists = new Kept<Setlist>()

  constructor(library: ChordlessDB) {
    super(library.spaceId, library.origin, { library: library.dbName, teamId: library.teamId })
    this.db = onlyRead(library.db as IDBDatabase)
  }

  get changes(): LibraryChanges {
    return {
      songs: this.#songs,
      charts: this.#charts,
      scores: this.#scores,
      setlists: this.#setlists,
    }
  }

  // ---- songs ----

  override getSong(uuid: string) {
    return this.#songs.one(uuid, () => super.getSong(uuid))
  }

  /** The songs a read gave, as the draft has them */
  #songsOf(read: SongRecord[], includeDeleted: boolean, isOne: (song: SongRecord) => boolean) {
    return this.#songs.many(
      read,
      song => song.uuid,
      song => (includeDeleted || !song.deletedAt) && isOne(song)
    )
  }

  override async getAllSongs({ includeDeleted = false } = {}) {
    return this.#songsOf(await super.getAllSongs({ includeDeleted }), includeDeleted, () => true)
  }

  override async findSongByCCLI(ccli: string) {
    const isOne = (song: SongRecord) => song.ccliNumber === ccli
    return this.#songsOf(await super.findSongByCCLI(ccli), false, isOne)
  }

  override async findSongByNormalizedTitle(title: string) {
    const isOne = (song: SongRecord) => song.titleNormalized === title
    return this.#songsOf(await super.findSongByNormalizedTitle(title), false, isOne)
  }

  override async getSongVariants(songId: string, { includeDeleted = false } = {}) {
    const variants = await super.getSongVariants(songId, { includeDeleted })
    return this.#songsOf(variants, includeDeleted, song => song.id === songId)
  }

  override async saveSong(song: SongInput) {
    const { uuid } = song
    await this.#songs.write(uuid, song as SongRecord, () => super.getSong(uuid))
    return (await this.getSong(uuid)) as SongRecord
  }

  override async updateSong(uuid: string, change: (song: SongRecord) => unknown) {
    const song = await this.getSong(uuid)
    if (!song || change(song) === NO_CHANGE) return undefined
    return this.saveSong(song)
  }

  override async deleteSong(uuid: string) {
    const song = await this.getSong(uuid)
    if (!song) return
    await this.#songs.write(uuid, null, () => super.getSong(uuid))
    // (the chart goes too, unless another song uses it)
    const others = await this.getAllSongs({ includeDeleted: true })
    if (!others.some(other => other.chordproFileId === song.chordproFileId))
      await this.#writeChart(song.chordproFileId, null)
    if (await this.getScore(uuid)) await this.deleteScore(uuid)
  }

  override async saveLibraryBundle(
    song: SongRecord,
    chart: ChordProRecord,
    score: ScoreRecord | null
  ) {
    const previous = await this.getSong(song.uuid)
    if (previous && previous.chordproFileId !== chart.id)
      await this.#writeChart(previous.chordproFileId, null)
    await this.#writeChart(chart.id, chart)
    await this.#writeScore(song.uuid, score)
    await this.saveSong(song)
    return true
  }

  // ---- their charts and melodies ----

  #writeChart(id: string, chart: ChordProRecord | null) {
    return this.#charts.write(id, chart, () => super.getChordPro(id))
  }

  #writeScore(uuid: string, score: ScoreRecord | null) {
    return this.#scores.write(uuid, score, () => super.getScore(uuid))
  }

  override getChordPro(id: string) {
    return this.#charts.one(id, () => super.getChordPro(id))
  }

  override saveChordPro(chart: ChordProRecord) {
    return this.#writeChart(chart.id, chart)
  }

  override getScore(uuid: string) {
    return this.#scores.one(uuid, () => super.getScore(uuid))
  }

  override saveScore(score: ScoreRecord) {
    return this.#writeScore(score.uuid, score)
  }

  override deleteScore(uuid: string) {
    return this.#writeScore(uuid, null)
  }

  // ---- the setlists that play them ----

  override getSetlist(id: string) {
    return this.#setlists.one(id, () => super.getSetlist(id))
  }

  override async getAllSetlists() {
    return this.#setlists.many(
      await super.getAllSetlists(),
      setlist => setlist.id,
      () => true
    )
  }

  override async saveSetlist(setlist: Setlist) {
    await this.#setlists.write(setlist.id, setlist, () => super.getSetlist(setlist.id))
    return setlist
  }

  override async updateSetlist(id: string, change: (setlist: Setlist) => unknown) {
    const setlist = await this.getSetlist(id)
    if (!setlist || change(setlist) === NO_CHANGE) return undefined
    return this.saveSetlist(setlist)
  }
}

/**
 * Do `work` on a draft of a library, and then write what it did as one: the library has all of it, or, if anything fails or the app is
 * closed, none. It is done again from the start if a record it read and changed was changed meanwhile, so it must have no other effects.
 * On a draft it is part of what that is for, and is written with the rest of it.
 */
export async function saveTogether<T>(
  library: ChordlessDB,
  work: (draft: ChordlessDB) => Promise<T>
): Promise<T> {
  if (library instanceof LibraryDraft) return work(library)
  for (let left = TRIES; left > 0; left--) {
    const draft = new LibraryDraft(library)
    const result = await work(draft)
    if (await library.saveChanges(draft.changes)) return result
  }
  throw new Error('The library went on changing while this was being saved')
}
