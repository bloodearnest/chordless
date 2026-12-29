import { withNumericSongTempos, withNumericTempos } from './chart/tempo.ts'
import { announceDataChange, type DataKind, type DataOrigin } from './data-changes.ts'
import type {
  ChordProRecord,
  Person,
  ScoreRecord,
  Setlist,
  SetlistLocalState,
  SongIndexRecord,
  SongInput,
  SongRecord,
  SpaceOutboxRecord,
} from './data-types.ts'
import { upgradeSchema } from './db-schema.ts'
import { fillEntryMetadata, writeSongIndex } from './db-song-index.ts'
import {
  DatabaseNewerError,
  DatabaseTooOldError,
  tellDatabaseIsNewer,
  tellDatabaseIsTooOld,
  tellDatabaseWasUpgraded,
} from './db-version.ts'
import { DB_VERSION, OLDEST_UPGRADABLE } from './release-versions.ts'
import { leaderName } from './spaces/leaders.ts'
import { queueSpaceChange, SpaceDataStore } from './sync/space-data-store.ts'
import type { SpaceRecordKind } from './sync/space-data-types.ts'
import { setAmbient } from './telemetry/context.ts'
import { recordSpan } from './telemetry/telemetry.ts'
import { t } from './text.ts'
import { ulid } from './ulid.ts'
import { UserError } from './utils/errors.ts'
import { requestResult, transactionDone } from './utils/idb.ts'
import { ensurePersistentStorage } from './utils/persistence.ts'
import { cloneForStorage } from './utils/storable.ts'

// IndexedDB wrapper for database operations
// Manages space-specific data: songs, chordpro content, setlists, and local state
//
// NOTE: This now stores ALL space data in one database per space.
// Space metadata is stored separately in the 'spaces' database.

/** A time a song was played in a setlist (see getSongUsageFromSetlists) */
export interface SongUsage {
  /** The song, and the version of it that the entry names */
  songId: string
  songUuid: string
  setlistId: string
  setlistDate: string
  setlistName: string
  leader: string
  type: string
  playedInKey: string | null
  order: number
}

/** Records of one kind to be written: as they were when they were read, and as they are to be (null for one that goes) */
interface Changes<T> {
  before: ReadonlyMap<string, T | undefined>
  now: ReadonlyMap<string, T | null>
}

/** Records of a library to be written together (library-draft.ts) */
export interface LibraryChanges {
  songs: Changes<SongRecord>
  charts: Changes<ChordProRecord>
  scores: Changes<ScoreRecord>
  setlists: Changes<Setlist>
}

/** What the function given to updateSetlist or updateSong returns to leave the record as it is */
export const NO_CHANGE = Symbol('no change')

/** A setlist taken out by `removeSetlist`, as it was, with this device's state for it */
export interface RemovedSetlist {
  setlist: Setlist
  local: SetlistLocalState
}

/**
 * A handle on a library's local IndexedDB database rather than a space's own (docs/DEVICE_LIBRARIES.md): the database of
 * `library`, and for a team of a church only that team's setlists (`teamId`: its setlists are read and written with it, and
 * the songs and people are the library's, shared by every team's handle).
 */
export interface LibraryScope {
  library?: string
  teamId?: string
}

function defaultLocalState(setlistId: string): SetlistLocalState {
  return {
    setlistId,
    padsEnabled: false,
    padSound: null,
    clickEnabled: false,
    sectionVisibility: {},
    lastUsedDate: new Date().toISOString(),
  }
}

export class ChordlessDB {
  dbName: string
  spaceId: string
  db: IDBDatabase | null
  /** Who is writing through this handle: a sync's writes are what came from storage, not changes to send */
  readonly origin: DataOrigin
  /** The team whose setlists this handle sees, in a church's library (none: every setlist of the database) */
  readonly teamId: string | undefined
  /**
   * A church team's: its people are the church's administration, changed on Chordless first (the church console) and
   * only ever read here, from what a sync brings. Set by openSpace.
   */
  churchAdmin = false

  constructor(spaceId: string, origin: DataOrigin = 'local', scope: LibraryScope = {}) {
    if (!spaceId) {
      throw new Error('spaceId is required for ChordlessDB')
    }

    // Database name is just the space ID (or the library's name)
    // This allows renaming spaces without database migration
    this.dbName = scope.library ?? spaceId
    this.spaceId = spaceId
    this.origin = origin
    this.teamId = scope.teamId
    this.db = null
  }

  /** Whether a setlist is one this handle sees: all of them, unless it is of a team's */
  #mine(setlist: Setlist | undefined): setlist is Setlist {
    return Boolean(setlist) && (!this.teamId || (setlist as Setlist).teamId === this.teamId)
  }

  /** A write was committed: whoever shows or sends this data is told (data-changes.ts) */
  #changed(kind: DataKind, ids: string[] | null): void {
    announceDataChange({ spaceId: this.spaceId, kind, ids, origin: this.origin })
  }

  /** Everything of each kind was written or cleared */
  #changedAll(): void {
    for (const kind of ['setlist', 'song', 'chart', 'person', 'score'] as const)
      this.#changed(kind, null)
  }

  async #queue(
    tx: IDBTransaction,
    kind: SpaceRecordKind,
    id: string,
    next: unknown
  ): Promise<void> {
    if (this.origin === 'local')
      await queueSpaceChange(
        tx,
        kind,
        id,
        next,
        kind === 'setlist' ? this.teamId : undefined,
        this.spaceId
      )
  }

  /** A transaction on some stores; the database must have been opened with init() */
  #transaction(stores: string[], mode: IDBTransactionMode): IDBTransaction {
    if (!this.db) throw new Error('ChordlessDB is not initialised: call init() first')
    return this.db.transaction(
      mode === 'readwrite' ? [...new Set([...stores, 'space_data', 'space_outbox'])] : stores,
      mode
    )
  }

  /**
   * Open the database, upgrading it. One that is older than `OLDEST_UPGRADABLE` is not upgraded: it is left as it is,
   * untouched, and `DatabaseTooOldError` says so.
   */
  async init(): Promise<void> {
    try {
      await this.#open()
    } catch (error) {
      if (!(error instanceof DatabaseTooOldError)) throw error
      recordSpan('chordless.db.open', {
        'chordless.db.outcome': 'too_old',
        'chordless.db.old_version': error.version,
        'chordless.db.new_version': DB_VERSION,
      })
      void tellDatabaseIsTooOld()
      throw error
    }
  }

  #open(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const started = performance.now()
      /** The version it was upgraded from, if this open upgraded it (not one made new) */
      let upgradedFrom: number | null = null
      /** The version it is at, if it is older than can be upgraded */
      let tooOld: number | null = null
      const report = (outcome: string, extra: Record<string, string | number | boolean> = {}) =>
        recordSpan('chordless.db.open', {
          'chordless.db.outcome': outcome,
          'chordless.db.new_version': DB_VERSION,
          'chordless.db.open_ms': Math.round(performance.now() - started),
          ...(upgradedFrom === null ? {} : { 'chordless.db.old_version': upgradedFrom }),
          ...extra,
        })
      const request = indexedDB.open(this.dbName, DB_VERSION)

      request.onerror = () => {
        if (tooOld !== null) {
          reject(new DatabaseTooOldError(tooOld))
          return
        }
        const error = request.error
        const name = error?.name ?? 'unknown'
        report('failed', {
          'chordless.error': true,
          'chordless.db.error': name,
          'chordless.db.error_message': error?.message ?? '',
        })
        // The database is of a newer version than this code (a build was rolled back, or an older
        // one is being run): it cannot be read, nor downgraded. Say so, and look for a newer build.
        if (name === 'VersionError') {
          void tellDatabaseIsNewer()
          reject(new DatabaseNewerError())
        } else reject(new Error('Failed to open IndexedDB', { cause: error }))
      }

      // Another window on a newer build wants to upgrade: let go, or its open waits for ever
      /* v8 ignore start -- needs a second window on an older build holding the database open */
      request.onblocked = () => {
        report('blocked')
        void import('./toast.ts').then(({ toast }) =>
          toast(t('toast-db-other-windows'), { kind: 'error' })
        )
      }
      /* v8 ignore stop */

      request.onsuccess = () => {
        this.db = request.result
        // Another window upgrades it (a newer build): this one lets go, so that its open is not left
        // waiting, and can no longer use the database, which it says (not when it is being deleted)
        this.db.onversionchange = event => {
          this.db?.close()
          if (event.newVersion !== null) void tellDatabaseWasUpgraded()
        }
        setAmbient({ dbVersion: this.db.version })
        if (upgradedFrom !== null) report('upgraded')
        resolve()
        ensurePersistentStorage(this.spaceId)
      }

      request.onupgradeneeded = event => {
        const oldVersion = event.oldVersion
        // Older than this build upgrades: leave it as it is (aborting the upgrade changes nothing),
        // and let `init()` decide what is to be done (docs/MIGRATIONS.md, "The floor")
        if (oldVersion > 0 && oldVersion < OLDEST_UPGRADABLE) {
          tooOld = oldVersion
          request.transaction?.abort()
          return
        }
        if (oldVersion > 0) upgradedFrom = oldVersion

        upgradeSchema(request.transaction as IDBTransaction, oldVersion)
      }
    })
  }

  // Setlist operations
  /** Save a setlist (its songs' tempos as numbers); resolves with what was stored */
  async saveSetlist(setlist: Setlist): Promise<Setlist> {
    const tx = this.#transaction(['setlists', 'song_index'], 'readwrite')
    return this.#writeSetlist(tx, setlist)
  }

  /** Put a setlist as it is stored: with what it says of its songs, and queued to be sent */
  async #putSetlist(tx: IDBTransaction, setlist: Setlist): Promise<Setlist> {
    const stored = cloneForStorage(withNumericTempos(setlist)) as Setlist
    if (this.teamId) stored.teamId = this.teamId
    await fillEntryMetadata(tx, stored)
    await this.#queue(tx, 'setlist', stored.id, stored)
    tx.objectStore('setlists').put(stored)
    return stored
  }

  /** Insert a setlist only if its id is free in the whole library, including other teams. */
  async addSetlist(setlist: Setlist): Promise<Setlist | undefined> {
    const tx = this.#transaction(['setlists', 'song_index'], 'readwrite')
    const store = tx.objectStore('setlists')
    if ((await requestResult(store.getKey(setlist.id))) !== undefined) return undefined
    return this.#writeSetlist(tx, setlist)
  }

  async #writeSetlist(tx: IDBTransaction, setlist: Setlist): Promise<Setlist> {
    const stored = await this.#putSetlist(tx, setlist)
    const result = await transactionDone(tx, stored)
    this.#changed('setlist', [stored.id])
    return result
  }

  /**
   * Change a setlist as it is stored now: it is read, changed by `change` and written in one
   * transaction, so nothing saved since a page loaded it is undone (a page that saves its own
   * copy of a setlist writes over a link a sync made, or over a pull). `change` is given the
   * stored setlist to change in place, and must not wait; returning NO_CHANGE leaves it as it is.
   * @returns the setlist as stored once changed, or undefined if there is none or `change` returned NO_CHANGE
   */
  async updateSetlist(
    id: string,
    change: (setlist: Setlist) => unknown
  ): Promise<Setlist | undefined> {
    const tx = this.#transaction(['setlists', 'song_index'], 'readwrite')
    const store = tx.objectStore('setlists')
    const current = (await requestResult(store.get(id))) as Setlist | undefined
    if (!this.#mine(current)) return undefined
    const draft = cloneForStorage(current) as Setlist
    if (change(draft) === NO_CHANGE) return undefined
    const stored = cloneForStorage(withNumericTempos(draft)) as Setlist
    if (this.teamId) stored.teamId = this.teamId
    await fillEntryMetadata(tx, stored)
    await this.#queue(tx, 'setlist', stored.id, stored)
    store.put(stored)
    const result = await transactionDone(tx, stored)
    this.#changed('setlist', [id])
    return result
  }

  /**
   * Batch save multiple setlists in one transaction (faster)
   */
  async saveSetlistsBatch(setlists: Setlist[]): Promise<void> {
    if (setlists.length === 0) return

    const tx = this.#transaction(['setlists', 'song_index'], 'readwrite')
    const store = tx.objectStore('setlists')

    // Queue all puts in one transaction
    for (const setlist of setlists) {
      const stored = cloneForStorage(withNumericTempos(setlist)) as Setlist
      if (this.teamId) stored.teamId = this.teamId
      await fillEntryMetadata(tx, stored)
      await this.#queue(tx, 'setlist', stored.id, stored)
      store.put(cloneForStorage(stored))
    }

    await transactionDone(tx)
    this.#changed(
      'setlist',
      setlists.map(setlist => setlist.id)
    )
  }

  /** Refresh the entry labels when opening a setlist, without replacing its performance settings. */
  async refreshSetlistMetadata(id: string): Promise<Setlist | undefined> {
    const tx = this.#transaction(['setlists', 'song_index'], 'readwrite')
    const store = tx.objectStore('setlists')
    const setlist: Setlist | undefined = await requestResult(store.get(id))
    if (!this.#mine(setlist)) return undefined
    const before = JSON.stringify(setlist.songs)
    await fillEntryMetadata(tx, setlist)
    const changed = before !== JSON.stringify(setlist.songs)
    if (changed) {
      await this.#queue(tx, 'setlist', setlist.id, setlist)
      store.put(setlist)
    }
    await transactionDone(tx)
    if (changed) this.#changed('setlist', [id])
    return setlist
  }

  async getSetlist(
    id: string,
    { refreshMetadata = false }: { refreshMetadata?: boolean } = {}
  ): Promise<Setlist | undefined> {
    if (refreshMetadata) return this.refreshSetlistMetadata(id)
    const tx = this.#transaction(['setlists'], 'readonly')
    const store = tx.objectStore('setlists')
    const setlist = (await requestResult(store.get(id))) as Setlist | undefined
    return this.#mine(setlist) ? setlist : undefined
  }

  async getAllSetlists({ acrossLibrary = false } = {}): Promise<Setlist[]> {
    const tx = this.#transaction(['setlists'], 'readonly')
    const store = tx.objectStore('setlists')
    const all = (await requestResult(store.getAll())) as Setlist[]
    return this.teamId && !acrossLibrary ? all.filter(setlist => this.#mine(setlist)) : all
  }

  /** The setlists with a change made here that the server has not taken, by id, as they are in the outbox (setlist-sync.ts) */
  async getUnsentSetlists(): Promise<Map<string, SpaceOutboxRecord>> {
    const tx = this.#transaction(['space_outbox'], 'readonly')
    const entries: SpaceOutboxRecord[] = await requestResult(
      tx.objectStore('space_outbox').getAll()
    )
    return new Map(
      entries
        .filter(({ change }) => change.kind === 'setlist' && change.op === 'put')
        .map(entry => [entry.change.id, entry])
    )
  }

  /** Have a setlist that the server refused sent again by the next sync: that one, and no other that was refused */
  async retrySetlist(id: string): Promise<void> {
    const tx = this.#transaction(['space_outbox'], 'readwrite')
    const store = tx.objectStore('space_outbox')
    const entries: SpaceOutboxRecord[] = await requestResult(
      store.index('record').getAll(['setlist', id])
    )
    for (const { refusal: _refusal, ...entry } of entries) store.put(entry)
    await transactionDone(tx)
  }

  /** Edit references to a library's shared songs, including in other teams' setlists. */
  async updateLibrarySetlists(change: (setlist: Setlist) => boolean): Promise<number> {
    const tx = this.#transaction(['setlists', 'song_index'], 'readwrite')
    const store = tx.objectStore('setlists')
    const rows: Setlist[] = await requestResult(store.getAll())
    const changed: string[] = []
    for (const setlist of rows) {
      if (setlist.deletedAt || setlist.received || !change(setlist)) continue
      await fillEntryMetadata(tx, setlist)
      await queueSpaceChange(
        tx,
        'setlist',
        setlist.id,
        setlist,
        setlist.teamId,
        this.spaceId,
        this.teamId
      )
      store.put(setlist)
      changed.push(setlist.id)
    }
    await transactionDone(tx)
    if (changed.length) this.#changed('setlist', changed)
    return changed.length
  }

  /**
   * Forget this team's setlists in a church's library, as it is taken off this device: its setlists, this device's state of each,
   * the edits of its setlists waiting to be sent, and where its sync stood. The songs and the people are the church's, shared by
   * its other teams, and stay.
   */
  async removeTeamData(): Promise<void> {
    const team = this.teamId
    if (!team) return
    const tx = this.#transaction(
      ['setlists', 'setlist_local', 'space_outbox', 'space_data'],
      'readwrite'
    )
    const setlists = tx.objectStore('setlists')
    for (const setlist of (await requestResult(setlists.getAll())) as Setlist[]) {
      if (setlist.teamId !== team) continue
      setlists.delete(setlist.id)
      tx.objectStore('setlist_local').delete(setlist.id)
    }
    const outbox = tx.objectStore('space_outbox')
    for (const entry of (await requestResult(outbox.getAll())) as { id: string; teamId?: string }[])
      if (entry.teamId === team) outbox.delete(entry.id)
    tx.objectStore('space_data').delete(`team:${team}`)
    await transactionDone(tx)
    this.#changed('setlist', null)
  }

  async deleteSetlist(id: string): Promise<void> {
    const tx = this.#transaction(['setlists'], 'readwrite')
    const store = tx.objectStore('setlists')
    await this.#queue(tx, 'setlist', id, null)
    await store.delete(id)
    await transactionDone(tx)
    this.#changed('setlist', [id])
  }

  // People (docs/IDENTITIES.md)

  async getAllPeople(): Promise<Person[]> {
    const tx = this.#transaction(['people'], 'readonly')
    return requestResult(tx.objectStore('people').getAll())
  }

  async getPerson(id: string): Promise<Person | undefined> {
    const tx = this.#transaction(['people'], 'readonly')
    return requestResult(tx.objectStore('people').get(id))
  }

  /** A church's people are not written on a device, except as a sync brings them */
  #refuseChurchPeople(): void {
    if (this.churchAdmin && this.origin !== 'sync') throw new UserError(t('people-church-online'))
  }

  /** Save people, each as given (a person already stored is replaced) */
  async savePeople(people: Person[]): Promise<void> {
    if (people.length === 0) return
    this.#refuseChurchPeople()
    const tx = this.#transaction(['people'], 'readwrite')
    const store = tx.objectStore('people')
    for (const person of people) {
      const stored = cloneForStorage(person) as Person
      await this.#queue(tx, 'person', stored.id, stored)
      store.put(stored)
    }
    await transactionDone(tx)
    this.#changed(
      'person',
      people.map(person => person.id)
    )
  }

  /**
   * Add people who are not stored yet; one that is, is left as it is (it may have been changed
   * since the caller read the list). Resolves with those added.
   */
  async addPeople(people: Person[]): Promise<Person[]> {
    if (people.length === 0) return []
    this.#refuseChurchPeople()
    const tx = this.#transaction(['people'], 'readwrite')
    const store = tx.objectStore('people')
    const added: Person[] = []
    for (const person of people) {
      if (await requestResult(store.getKey(person.id))) continue
      await this.#queue(tx, 'person', person.id, person)
      store.put(cloneForStorage(person))
      added.push(person)
    }
    await transactionDone(tx)
    if (added.length) {
      this.#changed(
        'person',
        added.map(person => person.id)
      )
    }
    return added
  }

  /**
   * Delete a setlist, with this device's state for it.
   * @returns what was removed, for `restoreSetlist` (undefined if there was no such setlist)
   */
  async removeSetlist(id: string, expected?: Setlist): Promise<RemovedSetlist | undefined> {
    const tx = this.#transaction(['setlists', 'setlist_local'], 'readwrite')
    const setlist = await requestResult<Setlist | undefined>(tx.objectStore('setlists').get(id))
    if (
      !setlist ||
      !this.#mine(setlist) ||
      (expected && JSON.stringify(setlist) !== JSON.stringify(expected))
    )
      return undefined
    const local =
      (await requestResult<SetlistLocalState | undefined>(
        tx.objectStore('setlist_local').get(id)
      )) ?? defaultLocalState(id)
    await this.#queue(tx, 'setlist', id, null)
    tx.objectStore('setlists').delete(id)
    tx.objectStore('setlist_local').delete(id)
    await transactionDone(tx)
    this.#changed('setlist', [id])
    return { setlist, local }
  }

  /** Put back a setlist `removeSetlist` removed, with this device's state for it */
  async restoreSetlist(removed: RemovedSetlist): Promise<void> {
    await this.saveSetlist(removed.setlist)
    await this.saveLocalState(removed.local)
  }

  // Song operations (per-space)
  /** Save a song (its tempos as numbers); resolves with what was stored */
  async saveSong(song: SongInput): Promise<SongRecord> {
    const tx = this.#transaction(['songs', 'song_index', 'chordpro'], 'readwrite')
    const store = tx.objectStore('songs')
    const stored = withNumericSongTempos(song)
    store.put(stored)
    await writeSongIndex(tx, stored)
    const result = await transactionDone(tx, stored)
    this.#changed('song', [stored.uuid])
    return result
  }

  /** Change a song as it is stored now, as updateSetlist does a setlist (keyed by the song's uuid) */
  async updateSong(
    uuid: string,
    change: (song: SongRecord) => unknown
  ): Promise<SongRecord | undefined> {
    const tx = this.#transaction(['songs', 'song_index', 'chordpro'], 'readwrite')
    const store = tx.objectStore('songs')
    const current = (await requestResult(store.get(uuid))) as SongRecord | undefined
    if (!current) return undefined
    const draft = cloneForStorage(current) as SongRecord
    if (change(draft) === NO_CHANGE) return undefined
    const stored = withNumericSongTempos(draft)
    store.put(stored)
    await writeSongIndex(tx, stored)
    const result = await transactionDone(tx, stored)
    this.#changed('song', [uuid])
    return result
  }

  async saveSongsBatch(songs: SongInput[]): Promise<void> {
    if (songs.length === 0) return

    const tx = this.#transaction(['songs', 'song_index', 'chordpro'], 'readwrite')
    const store = tx.objectStore('songs')

    for (const song of songs) {
      const stored = withNumericSongTempos(song)
      store.put(stored)
      await writeSongIndex(tx, stored)
    }

    await transactionDone(tx)
    this.#changed(
      'song',
      songs.map(song => song.uuid)
    )
  }

  /**
   * Write songs, their charts and melodies, and the setlists that play them, in one transaction: all, or none. False, with nothing written,
   * where one of them is not as it was when it was read.
   */
  async saveChanges(changes: LibraryChanges): Promise<boolean> {
    const { songs, charts, scores, setlists } = changes
    const kinds = [
      { store: 'songs', kind: 'song', ...songs },
      { store: 'chordpro', kind: 'chart', ...charts },
      { store: 'scores', kind: 'score', ...scores },
      { store: 'setlists', kind: 'setlist', ...setlists },
    ] as const
    if (kinds.every(({ now }) => now.size === 0)) return true
    const tx = this.#transaction(
      ['songs', 'song_index', 'chordpro', 'scores', 'setlists'],
      'readwrite'
    )
    try {
      for (const { store, before, now } of kinds)
        for (const id of now.keys()) {
          const current = await requestResult(tx.objectStore(store).get(id))
          if (JSON.stringify(current) !== JSON.stringify(before.get(id))) return false
        }
      const put = (store: string, id: string, record: unknown) =>
        record ? tx.objectStore(store).put(record) : tx.objectStore(store).delete(id)
      for (const [id, chart] of charts.now) put('chordpro', id, chart)
      for (const [id, score] of scores.now) put('scores', id, score)
      // (all the songs, and then the setlists, which are told what their songs are called)
      for (const [uuid, song] of songs.now) {
        if (!song) {
          await this.#queue(tx, 'song', uuid, null)
          for (const store of ['songs', 'song_index']) tx.objectStore(store).delete(uuid)
          continue
        }
        const stored = withNumericSongTempos(song)
        tx.objectStore('songs').put(stored)
        await writeSongIndex(tx, stored)
      }
      for (const setlist of setlists.now.values()) await this.#putSetlist(tx, setlist as Setlist)
    } catch (error) {
      // (what was put before it goes too. A request that fails has ended it already)
      try {
        tx.abort()
        /* v8 ignore start -- a request that fails by itself (a disk that is full) cannot be brought about in a test */
      } catch {
        // (it is over)
      }
      /* v8 ignore stop */
      throw error
    }
    await transactionDone(tx)
    for (const { kind, now } of kinds) if (now.size) this.#changed(kind, [...now.keys()])
    return true
  }

  /** Apply one downloaded central song bundle atomically with its metadata and optional MusicXML. */
  async saveLibraryBundle(
    song: SongRecord,
    chart: ChordProRecord,
    score: ScoreRecord | null,
    expected?: { song?: SongRecord; chart?: ChordProRecord; score?: ScoreRecord }
  ): Promise<boolean> {
    if (chart.id !== song.chordproFileId)
      throw new Error('A library chart must use the song’s chordproFileId')
    const tx = this.#transaction(['songs', 'song_index', 'chordpro', 'scores'], 'readwrite')
    const previous = (await requestResult(tx.objectStore('songs').get(song.uuid))) as
      | SongRecord
      | undefined
    if (expected) {
      const currentChart = previous
        ? await requestResult(tx.objectStore('chordpro').get(previous.chordproFileId))
        : undefined
      const currentScore = await requestResult(tx.objectStore('scores').get(song.uuid))
      if (
        JSON.stringify(previous) !== JSON.stringify(expected.song) ||
        JSON.stringify(currentChart) !== JSON.stringify(expected.chart) ||
        JSON.stringify(currentScore) !== JSON.stringify(expected.score)
      )
        return false
    }
    if (previous && previous.chordproFileId !== song.chordproFileId)
      tx.objectStore('chordpro').delete(previous.chordproFileId)
    tx.objectStore('chordpro').put(chart)
    tx.objectStore('songs').put(withNumericSongTempos(song))
    if (score) tx.objectStore('scores').put(score)
    else tx.objectStore('scores').delete(song.uuid)
    await writeSongIndex(tx, song)
    await transactionDone(tx)
    this.#changed('song', [song.uuid])
    this.#changed('chart', [chart.id])
    this.#changed('score', [song.uuid])
    return true
  }

  async getAllSongIndex({
    includeDeleted = false,
  } = {}): Promise<import('./data-types.ts').SongIndexRecord[]> {
    const tx = this.#transaction(['song_index'], 'readonly')
    const songs = await requestResult<SongIndexRecord[]>(tx.objectStore('song_index').getAll())
    return includeDeleted ? songs : songs.filter(song => !song.deletedAt)
  }

  /** Metadata remains readable when the chart is absent. */
  async getSongIndex(uuid: string): Promise<SongIndexRecord | undefined> {
    const tx = this.#transaction(['song_index'], 'readonly')
    return requestResult(tx.objectStore('song_index').get(uuid))
  }

  async getSong(uuid: string): Promise<SongRecord | undefined> {
    const tx = this.#transaction(['songs'], 'readonly')
    const store = tx.objectStore('songs')
    const request = store.get(uuid)
    return requestResult(request)
  }

  async getAllSongs({ includeDeleted = false } = {}): Promise<SongRecord[]> {
    const tx = this.#transaction(['songs'], 'readonly')
    const store = tx.objectStore('songs')
    const request = store.getAll()
    const songs = await requestResult<SongRecord[]>(request)
    return includeDeleted ? songs : songs.filter(song => !song.deletedAt)
  }

  async findSongByCCLI(ccliNumber: string): Promise<SongRecord[]> {
    const tx = this.#transaction(['songs'], 'readonly')
    const store = tx.objectStore('songs')
    const index = store.index('ccliNumber')
    const request = index.getAll(ccliNumber)
    return (await requestResult<SongRecord[]>(request)).filter(song => !song.deletedAt)
  }

  async findSongByNormalizedTitle(titleNormalized: string): Promise<SongRecord[]> {
    const tx = this.#transaction(['songs'], 'readonly')
    const store = tx.objectStore('songs')
    const index = store.index('titleNormalized')
    const request = index.getAll(titleNormalized)
    return (await requestResult<SongRecord[]>(request)).filter(song => !song.deletedAt)
  }

  async getSongVariants(songId: string, { includeDeleted = false } = {}): Promise<SongRecord[]> {
    const tx = this.#transaction(['songs'], 'readonly')
    const store = tx.objectStore('songs')
    const index = store.index('id')
    const request = index.getAll(songId)
    const variants = await requestResult<SongRecord[]>(request)
    return includeDeleted ? variants : variants.filter(song => !song.deletedAt)
  }

  async getDefaultSongVariant(songId: string): Promise<SongRecord | null> {
    const variants = await this.getSongVariants(songId)
    return variants.find(v => v.isDefault) || variants[0] || null
  }

  // ChordPro operations (per-space)
  async saveChordPro(chordpro: ChordProRecord): Promise<void> {
    const tx = this.#transaction(['chordpro'], 'readwrite')
    const store = tx.objectStore('chordpro')
    await store.put(chordpro)
    await transactionDone(tx)
    this.#changed('chart', [chordpro.id])
  }

  async getChordPro(id: string): Promise<ChordProRecord | undefined> {
    const tx = this.#transaction(['chordpro'], 'readonly')
    const store = tx.objectStore('chordpro')
    const request = store.get(id)
    return requestResult(request)
  }

  // Local state operations (per-setlist, per-user)
  async getLocalState(setlistId: string): Promise<SetlistLocalState> {
    const tx = this.#transaction(['setlist_local'], 'readonly')
    const store = tx.objectStore('setlist_local')
    const request = store.get(setlistId)
    return (await requestResult(request)) ?? defaultLocalState(setlistId)
  }

  async saveLocalState(localState: SetlistLocalState): Promise<void> {
    const tx = this.#transaction(['setlist_local'], 'readwrite')
    const store = tx.objectStore('setlist_local')
    await store.put(localState)
    return transactionDone(tx)
  }

  async deleteLocalState(setlistId: string): Promise<void> {
    const tx = this.#transaction(['setlist_local'], 'readwrite')
    const store = tx.objectStore('setlist_local')
    await store.delete(setlistId)
    return transactionDone(tx)
  }

  // Song Usage operations (workspace-specific)
  /** The setlists a song is in, the newest first */
  async getSongUsageFromSetlists(songId: string): Promise<SongUsage[]> {
    return (await this.getAllSongUsage()).get(songId) ?? []
  }

  /** The setlists each song is in, by its id, the newest first: one read of the setlists, for a list of songs */
  async getAllSongUsage(): Promise<Map<string, SongUsage[]>> {
    const tx = this.#transaction(['setlists', 'people'], 'readonly')
    const all: Setlist[] = await requestResult(tx.objectStore('setlists').getAll())
    const setlists = this.teamId ? all.filter(setlist => this.#mine(setlist)) : all
    const people: Person[] = await requestResult(tx.objectStore('people').getAll())
    const usage = new Map<string, SongUsage[]>()
    for (const setlist of setlists) {
      if (!Array.isArray(setlist.songs)) continue

      setlist.songs.forEach((song, index) => {
        if (!song.songId) return
        const appearances = usage.get(song.songId) ?? []
        usage.set(song.songId, appearances)
        appearances.push({
          songId: song.songId,
          songUuid: song.songUuid,
          setlistId: setlist.id,
          setlistDate: setlist.date,
          setlistName: setlist.name,
          leader: leaderName(people, setlist.leaderId, setlist.leaderName),
          type: setlist.type,
          playedInKey: song.key,
          order: index,
        })
      })
    }

    for (const appearances of usage.values())
      appearances.sort((a, b) => (b.setlistDate || '').localeCompare(a.setlistDate || ''))
    return usage
  }

  // Melodies (docs/LEAD_SHEETS.md)

  async getScore(uuid: string): Promise<ScoreRecord | undefined> {
    const tx = this.#transaction(['scores'], 'readonly')
    return requestResult(tx.objectStore('scores').get(uuid))
  }

  /** The songs that have a melody, without reading the melodies */
  async getScoreUuids(): Promise<string[]> {
    const tx = this.#transaction(['scores'], 'readonly')
    return requestResult(tx.objectStore('scores').getAllKeys()) as Promise<string[]>
  }

  async getAllScores(): Promise<ScoreRecord[]> {
    const tx = this.#transaction(['scores'], 'readonly')
    return requestResult(tx.objectStore('scores').getAll())
  }

  async saveScore(record: ScoreRecord): Promise<void> {
    const tx = this.#transaction(['scores'], 'readwrite')
    tx.objectStore('scores').put(record)
    await transactionDone(tx)
    this.#changed('score', [record.uuid])
  }

  /** Delete a melody */
  async deleteScore(uuid: string): Promise<void> {
    if (!(await this.getScore(uuid))) return
    const tx = this.#transaction(['scores'], 'readwrite')
    tx.objectStore('scores').delete(uuid)
    await transactionDone(tx)
    this.#changed('score', [uuid])
  }

  /** Hide or restore a library song. Existing setlists keep its UUID and chart. */
  async setSongDeleted(uuid: string, deleted: boolean): Promise<void> {
    const tx = this.#transaction(['songs', 'song_index', 'chordpro'], 'readwrite')
    const songs = tx.objectStore('songs')
    const song = await requestResult<SongRecord | undefined>(songs.get(uuid))
    if (!song) throw new Error(`Song not found: ${uuid}`)
    if (Boolean(song.deletedAt) === deleted) return
    if (!deleted && song.isDefault) {
      const variants = await requestResult<SongRecord[]>(songs.index('id').getAll(song.id))
      if (
        variants.some(variant => variant.uuid !== uuid && variant.isDefault && !variant.deletedAt)
      )
        song.isDefault = false
    }
    song.deletedAt = deleted ? new Date().toISOString() : null
    song.deletionChange = ulid()
    songs.put(song)
    await writeSongIndex(tx, song)
    await transactionDone(tx)
    this.#changed('song', [uuid])
  }

  /** Delete a song and its chart (and its melody) */
  async deleteSong(uuid: string): Promise<void> {
    const song = await this.getSong(uuid)
    if (!song) return
    const tx = this.#transaction(['songs', 'song_index', 'chordpro'], 'readwrite')
    await this.#queue(tx, 'song', uuid, null)
    tx.objectStore('songs').delete(uuid)
    tx.objectStore('song_index').delete(uuid)
    await transactionDone(tx)
    // The chart goes too, unless another song uses it
    const shared = (await this.getAllSongs({ includeDeleted: true })).some(
      other => other.chordproFileId === song.chordproFileId
    )
    if (song.chordproFileId && !shared) {
      const tx2 = this.#transaction(['chordpro'], 'readwrite')
      tx2.objectStore('chordpro').delete(song.chordproFileId)
      await transactionDone(tx2)
      this.#changed('chart', [song.chordproFileId])
    }
    // Its melody goes with it
    await this.deleteScore(uuid)
    this.#changed('song', [uuid])
  }

  // Clear all data (for re-import)
  async clearAll(): Promise<void> {
    const tx = this.#transaction(
      [
        'setlists',
        'songs',
        'chordpro',
        'setlist_local',
        'pending_deletions',
        'people',
        'scores',
        'song_index',
        'space_outbox',
        'pad_sets',
      ],
      'readwrite'
    )

    const setlistStore = tx.objectStore('setlists')
    const songStore = tx.objectStore('songs')
    const chordproStore = tx.objectStore('chordpro')
    const localStore = tx.objectStore('setlist_local')
    tx.objectStore('pending_deletions').clear()

    await setlistStore.clear()
    await songStore.clear()
    await chordproStore.clear()
    await localStore.clear()
    await tx.objectStore('people').clear()
    await tx.objectStore('scores').clear()
    tx.objectStore('song_index').clear()
    tx.objectStore('space_outbox').clear()
    tx.objectStore('pad_sets').clear()

    await transactionDone(tx)
    this.#changedAll()
  }
}

/** The database of a space (an import may go to any of them) */
export async function openSpace(spaceId: string, origin?: DataOrigin): Promise<ChordlessDB> {
  const { libraryScopeOf } = await import('./spaces/library-scope.ts')
  const db = new ChordlessDB(spaceId, origin, await libraryScopeOf(spaceId))
  await db.init()
  // A Team first opened offline must capture edits before its first server probe too.
  const { getSpaceById } = await import('./spaces/space.ts')
  const team = (await getSpaceById(spaceId))?.team
  db.churchAdmin = Boolean(team?.churchId)
  if (team)
    await new SpaceDataStore(
      db,
      team.churchId ? { readKinds: ['setlist', 'person'], writeKinds: ['setlist'] } : {}
    ).probe({ onlyUnknown: true })
  return db
}
