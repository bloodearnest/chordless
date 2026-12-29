/**
 * A library's pad sets, through the Worker (worker/src/library-pads.ts): a moved Personal space's, kept in R2 rather
 * than in a Drive folder (docs/CENTRAL_STORAGE.md). The same shapes as a team space's (`team-storage.ts`),
 * under the library's own path. A set's ref is its id, the same on every device.
 */

import { callApi, requestApi } from '../account/call-api.ts'
import { TeamError, type WorkerConnection } from '../account/worker-call.ts'
import { type LibraryRoot, libraryRoot } from '../library/library-root.ts'
import { PAD_FILE_KEYS } from '../media/pad-keys.ts'
import { FILE_LIMITS } from '../utils/fetch-in-time.ts'
import type { PadFileEntry, PadSetEntry, PadStorage } from './types.ts'

export class LibraryPads implements PadStorage {
  #connection: WorkerConnection
  #root: LibraryRoot

  /** A library's, by its id; or a church team's, by the team (its church's library: the Worker finds it) */
  constructor(connection: WorkerConnection, of: { library: string } | { team: string }) {
    this.#connection = connection
    this.#root = 'library' in of ? libraryRoot.personal(of.library) : libraryRoot.team(of.team)
  }

  listSets(): Promise<PadSetEntry[]> {
    const { at, scopeId } = this.#root
    return callApi(`GET ${at}/pads`, { params: { scopeId } }, this.#connection)
  }

  async replaceSet(
    name: string,
    files: Map<string, Uint8Array<ArrayBuffer>>,
    progress?: (done: number, total: number) => void
  ): Promise<string> {
    const { at, scopeId } = this.#root
    const existing = (await this.listSets()).find(set => set.name === name)
    const hashes: string[] = []
    progress?.(0, PAD_FILE_KEYS.length)
    for (const key of PAD_FILE_KEYS) {
      const data = files.get(key)
      if (!data) throw new Error(`Missing pad file: ${key}`)
      const { hash } = await callApi(
        `POST ${at}/pads/stage`,
        { params: { scopeId }, body: new Blob([data], { type: 'audio/mpeg' }) },
        this.#connection
      )
      hashes.push(hash)
      progress?.(hashes.length, PAD_FILE_KEYS.length)
    }
    const { ref } = await callApi(
      `POST ${at}/pads/publish`,
      {
        params: { scopeId },
        body: { name, files: hashes, expected: existing?.modified ?? null },
      },
      this.#connection
    )
    return ref
  }

  async ensureSet(name: string): Promise<string> {
    const { at, scopeId } = this.#root
    const given = { params: { scopeId }, body: { name } }
    const { ref } = await callApi(`POST ${at}/pads`, given, this.#connection)
    return ref
  }

  async listFiles(setRef: string): Promise<PadFileEntry[]> {
    const { at, scopeId } = this.#root
    const given = { params: { scopeId, setRef } }
    try {
      return await callApi(`GET ${at}/pads/{setRef}/files`, given, this.#connection)
    } catch (error) {
      // (a set that is not there has no files)
      if (error instanceof TeamError && error.status === 404) return []
      throw error
    }
  }

  async addFile(setRef: string, padKey: string, audio: Blob): Promise<void> {
    const { at, scopeId } = this.#root
    await callApi(
      `PUT ${at}/pads/{setRef}/files/{key}`,
      {
        params: { scopeId, setRef, key: padKey },
        body: new Blob([audio], { type: 'audio/mpeg' }),
      },
      this.#connection
    )
  }

  async trashFiles(setRef: string): Promise<void> {
    const { at, scopeId } = this.#root
    await callApi(
      `POST ${at}/pads/{setRef}/trash`,
      { params: { scopeId, setRef } },
      this.#connection
    )
  }

  async read(fileRef: string): Promise<ArrayBuffer> {
    return (await this.#file(fileRef)).arrayBuffer()
  }

  async readStream(fileRef: string): Promise<ReadableStream<Uint8Array>> {
    // (an answer with audio always has a body)
    return (await this.#file(fileRef)).body as ReadableStream<Uint8Array>
  }

  #file(fileRef: string): Promise<Response> {
    const { at, scopeId } = this.#root
    return requestApi(
      `GET ${at}/pads/files/{ref}`,
      { params: { scopeId, ref: fileRef }, limits: FILE_LIMITS },
      this.#connection
    )
  }
}
