/**
 * What this device knows of its libraries and teams: the `chordless` local IndexedDB database
 * (docs/DEVICE_LIBRARIES.md). It replaces the `spaces` database, which listed a record for each Personal space and each
 * team, with one record for each library the device holds (`personal`, or `church-<id>`) and one for each team of a church.
 * The libraries' own data is in local IndexedDB databases of their own, named for the library.
 */
import { requestResult, transactionDone } from './utils/idb.ts'

const DB_NAME = 'chordless'
const DB_VERSION = 1

/** A library on this device: the person's own, or a church's */
export interface LibraryRecord {
  /** `personal`, or `church-<church id>`: also the name of the local IndexedDB database that holds it */
  id: string
  kind: 'personal' | 'church'
  churchId?: string
  /** The server's id of the library; none for a Personal Space that has never been signed in */
  libraryId?: string
  name: string
  /** The local IndexedDB databases it was made from (the old spaces), until a later version deletes them */
  movedFrom: string[]
  /** When it was made from them (ISO time) */
  movedAt: string
  /**
   * Whether the library is to be synced with the server before it is trusted (a move leaves it with no word from the server):
   * `pending` until a sync of the library completes. Anything that changes the local IndexedDB database in a way that
   * needs the server's word can set it (docs/DEVICE_LIBRARIES.md, "Moving each device")
   */
  syncAfter: 'pending' | 'done'
}

/** A team of a church, as this device knows it */
export interface TeamRecord {
  id: string
  churchId: string
  name: string
  /** What this person is in the team */
  role?: string
  archivedAt?: string
}

export class LibraryRegistry {
  db: IDBDatabase | null = null
  #name: string

  /** (Tests give names of their own, so they do not touch the registry of the page they run in) */
  constructor(name = DB_NAME) {
    this.#name = name
  }

  async init(): Promise<void> {
    if (this.db) return
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.#name, DB_VERSION)
      /* v8 ignore next 7 -- a browser does not fail to open a database, short of its storage being gone */
      request.onerror = () =>
        reject(
          new Error(
            `Failed to open the libraries database: ${request.error?.message || 'Unknown error'}`
          )
        )
      request.onsuccess = () => resolve(request.result)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('libraries', { keyPath: 'id' })
        request.result
          .createObjectStore('teams', { keyPath: 'id' })
          .createIndex('churchId', 'churchId')
      }
    })
    // Another window on a newer build wants to upgrade: let go, or its open waits for ever
    this.db.onversionchange = () => {
      this.db?.close()
      this.db = null
    }
  }

  #store(name: 'libraries' | 'teams', mode: IDBTransactionMode) {
    if (!this.db) throw new Error('LibraryRegistry is not initialised')
    return this.db.transaction([name], mode)
  }

  async getLibrary(id: string): Promise<LibraryRecord | undefined> {
    return requestResult(this.#store('libraries', 'readonly').objectStore('libraries').get(id))
  }

  async listLibraries(): Promise<LibraryRecord[]> {
    return requestResult(this.#store('libraries', 'readonly').objectStore('libraries').getAll())
  }

  async putLibrary(library: LibraryRecord): Promise<void> {
    const tx = this.#store('libraries', 'readwrite')
    tx.objectStore('libraries').put(library)
    await transactionDone(tx)
  }

  /** Note that a sync of the library completed: it no longer waits on one */
  async syncDone(id: string): Promise<void> {
    const library = await this.getLibrary(id)
    if (library && library.syncAfter !== 'done')
      await this.putLibrary({ ...library, syncAfter: 'done' })
  }

  async listTeams(churchId?: string): Promise<TeamRecord[]> {
    const store = this.#store('teams', 'readonly').objectStore('teams')
    return requestResult(churchId ? store.index('churchId').getAll(churchId) : store.getAll())
  }

  async putTeams(teams: TeamRecord[]): Promise<void> {
    const tx = this.#store('teams', 'readwrite')
    for (const team of teams) tx.objectStore('teams').put(team)
    await transactionDone(tx)
  }
}
