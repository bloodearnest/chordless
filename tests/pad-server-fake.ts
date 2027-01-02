/**
 * A library's pad sets in memory, answering the page's pad client (`src/js/storage/library-pads.ts`) as the Worker's routes
 * do (`worker/src/library-pads.ts`, `worker/src/team-pads.ts`), for what the app does with a library's pads: list the sets,
 * stage a key's audio, publish a whole set (made, or replaced by an admin, from the version the uploader listed), list a
 * set's files, and read a file. The older routes (a set made empty and filled a key at a time, a set's files put in the bin)
 * are not used with a library and are refused here.
 *
 * Not trusted on its own: `tests/pad-server-contract.node.test.ts` sends the same random calls to it and to the Worker's own
 * handler, and every answer must be the same.
 */

import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import { PAD_FILE_KEYS } from '../src/js/media/pad-keys.ts'

/** Who is calling: the owner of a library is its admin; in a church's, the member's role */
export type PadRole = 'admin' | 'writer' | 'reader'

interface PadSetRecord {
  id: string
  name: string
  modifiedAt: string
  files: Record<string, { hash: string; size: number }>
}

const MAX_SETS = 200
const MAX_SET_NAME = 100

/** Each fake's ids and times are its own, so that what a device kept for one never matches another's */
let instances = 0

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const refuse = (status: number, error: string) => json({ error }, status)

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

export class FakePads {
  /** The published list, as `libraries.pad_sets` holds it */
  sets: PadSetRecord[] = []
  /** Staged audio by its hash, as R2 keeps `pad-audio/<hash>`: kept when nothing refers to it any more */
  blobs = new Map<string, Uint8Array>()
  /** Run once, just before the next publish is applied: another device's, landing in the middle of an upload */
  beforePublish: (() => Promise<void>) | null = null
  readonly #instance = ++instances
  #ids = 0
  #clock: number

  constructor() {
    // (a day apart for each fake: a time one gave is never another's)
    this.#clock = Date.parse('2026-12-01T00:00:00.000Z') + this.#instance * 86_400_000
  }

  /** A connection for the page's client, as someone with this role in the library */
  connection(role: PadRole = 'admin'): WorkerConnection {
    return {
      origin: 'https://example.test',
      fetch: async (input, init) => this.handle(new Request(input, init), role),
    }
  }

  async handle(request: Request, role: PadRole): Promise<Response> {
    const path = new URL(request.url).pathname
    const match = /^\/api\/v2\/libraries\/[^/]+\/(pads(?:\/.*)?)$/.exec(path)
    if (!match) return refuse(404, 'Not found')
    const rest = `/${match[1]}`
    const method = request.method
    const admin = role === 'admin'

    if (rest === '/pads' && method === 'GET')
      return json(
        this.sets
          .map(each => ({ ref: each.id, name: each.name, modified: each.modifiedAt }))
          .sort((a, b) => a.name.localeCompare(b.name))
      )
    if (rest === '/pads/stage' && method === 'POST') {
      const type = request.headers.get('Content-Type')?.split(';')[0]?.trim()
      if (type !== 'audio/mpeg') return refuse(415, 'A pad is an MP3 file (audio/mpeg)')
      const audio = await request.arrayBuffer()
      if (audio.byteLength === 0) return refuse(400, 'That pad file is empty')
      const hash = await sha256(audio)
      this.blobs.set(hash, new Uint8Array(audio))
      return json({ hash })
    }
    if (rest === '/pads/publish' && method === 'POST') return this.#publish(request, admin)

    const file = /^\/pads\/files\/([^/]+)$/.exec(rest)
    if (file && method === 'GET') {
      const ref = decodeURIComponent(file[1] as string)
      const [set, key, named] = ref.split(':')
      const there = this.sets.find(each => each.id === set)
      if (!there || !key || !PAD_FILE_KEYS.some(each => each === key))
        return refuse(404, 'No such file')
      // (a ref with a hash is that audio, of the version listed: one with none is what the set holds now)
      const hash = named === undefined ? there.files[key]?.hash : named
      if (!hash || !this.blobs.has(hash)) return refuse(404, 'No such file')
      return new Response(this.blobs.get(hash) as Uint8Array<ArrayBuffer>, {
        headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
      })
    }

    const files = /^\/pads\/([^/]+)\/files$/.exec(rest)
    if (files && method === 'GET') {
      const there = this.sets.find(each => each.id === decodeURIComponent(files[1] as string))
      if (!there) return refuse(404, 'No such pad set')
      return json(
        Object.entries(there.files).map(([key, entry]) => ({
          ref: `${there.id}:${key}:${entry.hash}`,
          name: `${key}.mp3`,
          padKey: key,
          type: 'audio/mpeg',
          size: entry.size,
        }))
      )
    }
    return refuse(404, 'Not modelled: a library is filled by publishing whole sets')
  }

  async #publish(request: Request, admin: boolean): Promise<Response> {
    const before = this.beforePublish
    this.beforePublish = null
    await before?.()
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > MAX_SET_NAME || /\p{Cc}/u.test(name))
      return refuse(400, 'A pad set’s name is one line of text, up to 100 characters')
    const hashes = body.files
    if (
      !Array.isArray(hashes) ||
      hashes.length !== PAD_FILE_KEYS.length ||
      !hashes.every(hash => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash))
    )
      return refuse(400, 'A complete set of pad files is required')
    const files: PadSetRecord['files'] = {}
    for (const [index, key] of PAD_FILE_KEYS.entries()) {
      const hash = hashes[index] as string
      const blob = this.blobs.get(hash)
      if (!blob) return refuse(400, 'A pad file has not finished uploading')
      files[key] = { hash, size: blob.length }
    }
    const previous = this.sets.find(set => set.name === name)
    if (previous && !admin) return refuse(409, 'Only an admin can replace a pad set')
    if ((previous?.modifiedAt ?? null) !== body.expected)
      return refuse(409, 'This pad set changed during the upload')
    if (!previous && this.sets.length >= MAX_SETS)
      return refuse(400, 'This library has as many pad sets as it may')
    const id = previous?.id ?? `pads-${this.#instance}-${++this.#ids}`
    this.#clock += 1000
    const modifiedAt = new Date(this.#clock).toISOString()
    this.sets = [...this.sets.filter(set => set.id !== id), { id, name, modifiedAt, files }]
    return json({ ref: id })
  }
}
