/**
 * An in-memory place for pad sets (src/js/storage/types.ts, `PadStorage`), for the tests of the pad code. It counts the calls made, and can
 * be told to fail the ones a test names; a test that wants a space's pads to be unreachable, or to refuse a write, says so here.
 */
import type { PadSource } from '../src/js/pad-set-service.ts'
import type { PadFileEntry, PadSetEntry, PadStorage } from '../src/js/storage/types.ts'

/** An error with the HTTP-like status a storage gives */
export class StorageError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'StorageError'
    this.status = status
  }
}

export type StorageOp =
  | 'listPadSets'
  | 'ensurePadSet'
  | 'listPadFiles'
  | 'addPadFile'
  | 'trashPadFiles'
  | 'readPadFile'

interface Failure {
  op: StorageOp
  /** Only calls about this ref */
  on?: string
  status: number
  network: boolean
  times: number
  skip: number
}

/** A file of a pad set, as the memory storage keeps it */
export interface MemoryPadFile {
  ref: string
  set: string
  name: string
  padKey: string | null
  type: string
  bytes: Uint8Array
  trashed: boolean
}

/** A pad set, as the memory storage keeps it */
export interface MemoryPadSet {
  ref: string
  /** The root of the space it is kept in, or '' for the account's */
  root: string
  name: string
  modified: string
}

export class MemoryStorage {
  padSets = new Map<string, MemoryPadSet>()
  padFiles = new Map<string, MemoryPadFile>()
  /** A personal space's pads, in the tests */
  pads: PadStorage = new MemoryPads(this, '')
  #spacePads = new Map<string, PadStorage>()
  /** Every call made, for assertions: `op` and the ref it was about */
  calls: { op: StorageOp; on?: string }[] = []
  /** The person can only read: every write is refused (403) */
  readOnly = false
  #failures: Failure[] = []

  padsIn(rootRef: string): PadStorage {
    let pads = this.#spacePads.get(rootRef)
    if (!pads) {
      pads = new MemoryPads(this, rootRef)
      this.#spacePads.set(rootRef, pads)
    }
    return pads
  }

  now(): string {
    return new Date().toISOString()
  }

  /**
   * Make matching calls fail. `network` fails like a dropped connection (no status).
   * `skip` lets that many matching calls succeed first.
   */
  fail(
    op: StorageOp,
    { on, status = 500, network = false, times = 1, skip = 0 }: Partial<Failure> = {}
  ): void {
    this.#failures.push({ op, on, status, network, times, skip })
  }

  /** Count a call, and fail it if a test said to */
  enter(op: StorageOp, on?: string): void {
    this.calls.push({ op, on })
    for (const failure of this.#failures) {
      if (failure.times <= 0 || failure.op !== op) continue
      if (failure.on !== undefined && failure.on !== on) continue
      if (failure.skip > 0) {
        failure.skip--
        continue
      }
      failure.times--
      if (failure.network) throw new TypeError('Failed to fetch (fake network failure)')
      throw new StorageError(`Injected ${failure.status}`, failure.status)
    }
  }

  refuseWrites(): void {
    if (this.readOnly) throw new StorageError('The user does not have write access', 403)
  }
}

class MemoryPads implements PadStorage {
  #storage: MemoryStorage
  #root: string

  constructor(storage: MemoryStorage, root: string) {
    this.#storage = storage
    this.#root = root
  }

  /** The sets kept where this is */
  #sets(): MemoryPadSet[] {
    return [...this.#storage.padSets.values()].filter(set => set.root === this.#root)
  }

  async listSets(): Promise<PadSetEntry[]> {
    this.#storage.enter('listPadSets')
    return this.#sets().map(set => ({
      ref: set.ref,
      name: set.name,
      modified: set.modified,
    }))
  }

  async ensureSet(name: string): Promise<string> {
    this.#storage.enter('ensurePadSet', name)
    this.#storage.refuseWrites()
    let set = this.#sets().find(each => each.name === name)
    if (!set) {
      set = { ref: `padset-${crypto.randomUUID()}`, root: this.#root, name, modified: '' }
      this.#storage.padSets.set(set.ref, set)
    }
    set.modified = this.#storage.now()
    return set.ref
  }

  async listFiles(setRef: string): Promise<PadFileEntry[]> {
    this.#storage.enter('listPadFiles', setRef)
    return [...this.#storage.padFiles.values()]
      .filter(file => file.set === setRef && !file.trashed)
      .map(file => ({
        ref: file.ref,
        name: file.name,
        padKey: file.padKey,
        type: file.type,
        size: file.bytes.length,
      }))
  }

  async addFile(setRef: string, padKey: string, audio: Blob): Promise<void> {
    this.#storage.enter('addPadFile', setRef)
    this.#storage.refuseWrites()
    const file: MemoryPadFile = {
      ref: `padfile-${crypto.randomUUID()}`,
      set: setRef,
      name: `${padKey}.mp3`,
      padKey,
      type: audio.type || 'audio/mpeg',
      bytes: new Uint8Array(await audio.arrayBuffer()),
      trashed: false,
    }
    this.#storage.padFiles.set(file.ref, file)
    const set = this.#storage.padSets.get(setRef)
    if (set) set.modified = this.#storage.now()
  }

  async trashFiles(setRef: string): Promise<void> {
    this.#storage.enter('trashPadFiles', setRef)
    this.#storage.refuseWrites()
    for (const file of this.#storage.padFiles.values()) if (file.set === setRef) file.trashed = true
  }

  async read(fileRef: string): Promise<ArrayBuffer> {
    this.#storage.enter('readPadFile', fileRef)
    const file = this.#storage.padFiles.get(fileRef)
    if (!file || file.trashed) throw new StorageError(`File not found: ${fileRef}`, 404)
    return file.bytes.slice().buffer
  }

  async readStream(fileRef: string): Promise<ReadableStream<Uint8Array>> {
    return new Blob([await this.read(fileRef)]).stream()
  }
}

/** The id of the personal space `padSources` puts a storage's `pads` in */
export const PERSONAL_PADS = 'personal-pads'

/** Where the pad sets are kept in a test: `storage.pads` as a personal space's, and these team spaces' */
export function padSources(
  storage: MemoryStorage,
  teams: { spaceId: string; name: string; storage: PadStorage }[] = []
): PadSource[] {
  return [
    { spaceId: PERSONAL_PADS, name: 'Personal', team: false, storage: storage.pads },
    ...teams.map(team => ({ ...team, team: true })),
  ]
}
