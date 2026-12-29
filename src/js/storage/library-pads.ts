/**
 * A library's pad sets, through the Worker (worker/src/library-pads.ts): a moved Personal space's, kept in R2 rather
 * than in a Drive folder (docs/CENTRAL_STORAGE.md). The same shapes as a team space's (`team-storage.ts`),
 * under the library's own path. A set's ref is its id, the same on every device.
 */

import { callWorker, TeamError, type WorkerConnection } from '../account/worker-call.ts'
import { PAD_FILE_KEYS } from '../media/pad-keys.ts'
import { FILE_LIMITS } from '../utils/fetch-in-time.ts'
import type { PadFileEntry, PadSetEntry, PadStorage } from './types.ts'

export class LibraryPads implements PadStorage {
  #connection: WorkerConnection
  #base: string

  /** A library's, by its id; or a church team's, by the team (its church's library: the Worker finds it) */
  constructor(connection: WorkerConnection, of: { library: string } | { team: string }) {
    this.#connection = connection
    this.#base =
      'library' in of
        ? `/api/libraries/${encodeURIComponent(of.library)}/pads`
        : `/api/teams/${encodeURIComponent(of.team)}/library/pads`
  }

  listSets(): Promise<PadSetEntry[]> {
    return this.#json({ path: this.#base })
  }

  async replaceSet(
    name: string,
    files: Map<string, Uint8Array<ArrayBuffer>>,
    progress?: (done: number, total: number) => void
  ): Promise<string> {
    const existing = (await this.listSets()).find(set => set.name === name)
    const hashes: string[] = []
    progress?.(0, PAD_FILE_KEYS.length)
    for (const key of PAD_FILE_KEYS) {
      const data = files.get(key)
      if (!data) throw new Error(`Missing pad file: ${key}`)
      const { hash } = await this.#json<{ hash: string }>({
        method: 'POST',
        path: `${this.#base}/stage`,
        body: new Blob([data], { type: 'audio/mpeg' }),
      })
      hashes.push(hash)
      progress?.(hashes.length, PAD_FILE_KEYS.length)
    }
    const { ref } = await this.#json<{ ref: string }>({
      method: 'POST',
      path: `${this.#base}/publish`,
      body: { name, files: hashes, expected: existing?.modified ?? null },
    })
    return ref
  }

  async ensureSet(name: string): Promise<string> {
    const { ref } = await this.#json<{ ref: string }>({
      method: 'POST',
      path: this.#base,
      body: { name },
    })
    return ref
  }

  async listFiles(setRef: string): Promise<PadFileEntry[]> {
    try {
      return await this.#json({ path: `${this.#base}/${encodeURIComponent(setRef)}/files` })
    } catch (error) {
      // (a set that is not there has no files)
      if (error instanceof TeamError && error.status === 404) return []
      throw error
    }
  }

  async addFile(setRef: string, padKey: string, audio: Blob): Promise<void> {
    await callWorker(
      {
        method: 'PUT',
        path: `${this.#base}/${encodeURIComponent(setRef)}/files/${encodeURIComponent(padKey)}`,
        body: new Blob([audio], { type: 'audio/mpeg' }),
      },
      this.#connection
    )
  }

  async trashFiles(setRef: string): Promise<void> {
    await callWorker(
      { method: 'POST', path: `${this.#base}/${encodeURIComponent(setRef)}/trash` },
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
    return callWorker(
      { path: `${this.#base}/files/${encodeURIComponent(fileRef)}`, limits: FILE_LIMITS },
      this.#connection
    )
  }

  async #json<T>(call: Parameters<typeof callWorker>[0]): Promise<T> {
    return (await callWorker(call, this.#connection)).json() as Promise<T>
  }
}
