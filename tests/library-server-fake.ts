/**
 * A small in-memory stand-in for the server's song library (`worker/src/library-songs.ts`), for tests of the
 * device's song sync (`library-song-model.test.ts`): the index with its ETag, a song's bundle, a write that names
 * the version it is based on (a stale one is a 409 that answers with the current song), and a deletion or restore.
 * It is checked against the Worker's own handler by `library-server-contract.node.test.ts`, over the real migrations,
 * so that what a test of the device proves is about the server and not about this fake's author.
 *
 * Left out: who may write (but for one switch: `readOnly`, which answers every write with the 403 a reader gets, in the
 * Worker's words, and which the contract test does not check), the twin of a chart already in a church library
 * (`mergedInto`), and the history, none of which the device's song sync model makes use of.
 */
import { sha256Hex } from '../src/js/utils/bytes.ts'

interface Bundle {
  format: 1
  chordpro: string
  musicxml: string | null
  base?: string
  editedFrom?: string
}

interface Row {
  songUuid: string
  songId: string
  title: string
  ccli: string | null
  key: string | null
  licence: string | null
  isDefault: boolean
  variantOf: string | null
  variantLabel: string
  importSource: string | null
  hasScore: boolean
  generator: number | null
  detection: Record<string, unknown> | null
  form: Record<string, unknown> | null
  contentHash: string
  version: number
  modifiedAt: string
  deletedAt: string | null
  /** When it was first written (by an account with no name) */
  createdAt: string
  bundle: Bundle
}

export interface FakeAnswer {
  status: number
  etag?: string
  body?: unknown
}

/** A song as the server tells it (the order of the fields is the Worker's) */
const told = (row: Row) => ({
  songUuid: row.songUuid,
  songId: row.songId,
  title: row.title,
  ccli: row.ccli,
  key: row.key,
  licence: row.licence,
  isDefault: row.isDefault,
  variantOf: row.variantOf,
  variantLabel: row.variantLabel,
  importSource: row.importSource,
  hasScore: row.hasScore,
  generator: row.generator,
  detection: row.detection,
  form: row.form,
  contentHash: row.contentHash,
  fileRef: null,
  version: row.version,
  modifiedAt: row.modifiedAt,
  ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
})

const PATH =
  /^\/api\/v2\/(libraries|teams)\/([A-Za-z0-9_-]{1,64})\/(?:library\/)?songs(?:\/([A-Za-z0-9_-]{1,64})(?:\/(bundle))?)?$/

const CREATORS = /^\/api\/v2\/(libraries|teams)\/[A-Za-z0-9_-]{1,64}\/(?:library\/)?song-creators$/

export class FakeLibrary {
  songs = new Map<string, Row>()
  /** Every write is refused, as a reader's is (the switch of a test of what a device does then) */
  readOnly = false
  #clock = 0
  /** How many requests were made (a test of what a sync costs may ask) */
  requests = 0

  /** One request, as the Worker answers it */
  async handle(
    method: string,
    path: string,
    ifNoneMatch: string | null,
    body?: unknown
  ): Promise<FakeAnswer> {
    this.requests++
    if (method === 'GET' && CREATORS.test(path)) {
      const creators = [...this.songs.values()]
        .filter(row => !row.deletedAt)
        .sort((a, b) => a.songUuid.localeCompare(b.songUuid))
        .map(row => ({ songUuid: row.songUuid, at: row.createdAt, by: null }))
      return { status: 200, body: { creators } }
    }
    const match = PATH.exec(path)
    if (!match) return { status: 404, body: { error: 'Not found' } }
    const [, , , uuid, resource] = match

    if (!uuid && method === 'GET') {
      const rows = [...this.songs.values()].sort(
        (a, b) => a.title.localeCompare(b.title) || a.songUuid.localeCompare(b.songUuid)
      )
      const data = { songs: rows.map(told) }
      const etag = `"${await sha256Hex(JSON.stringify(data))}"`
      return ifNoneMatch === etag ? { status: 304, etag } : { status: 200, etag, body: data }
    }

    if (this.readOnly && (method === 'PUT' || method === 'PATCH'))
      return {
        status: 403,
        body: { error: 'Only a worship leader or admin can change this library' },
      }

    const row = uuid ? this.songs.get(uuid) : undefined

    if (uuid && resource === 'bundle' && method === 'GET') {
      if (!row) return { status: 404, body: { error: 'Song content is not available' } }
      return { status: 200, body: { song: told(row), bundle: row.bundle } }
    }

    if (uuid && !resource && method === 'PATCH') {
      const { deleted, baseVersion } = body as { deleted: boolean; baseVersion: number }
      if (!row) return { status: 404, body: { error: 'No such song' } }
      if (Boolean(row.deletedAt) === deleted) return { status: 200, body: { song: told(row) } }
      if (row.version !== baseVersion)
        return { status: 409, body: { error: 'Song changed elsewhere' } }
      row.deletedAt = deleted ? this.#now() : null
      row.modifiedAt = this.#now()
      row.version++
      return { status: 200, body: { song: told(row) } }
    }

    if (uuid && !resource && method === 'PUT') {
      const put = body as {
        baseVersion: number | null
        song: Record<string, unknown>
        bundle: Bundle
        deleted?: boolean
      }
      const base = put.baseVersion
      if (row && row.version !== base)
        return { status: 409, body: { error: 'Song changed elsewhere', current: told(row) } }
      if (!row && base !== null)
        return { status: 409, body: { error: 'Song no longer exists', current: null } }
      const meta = put.song
      const hash = await sha256Hex(JSON.stringify(put.bundle))
      const importSource =
        meta.importSource === undefined
          ? (row?.importSource ?? null)
          : (meta.importSource as string | null)
      const generator =
        meta.generator === undefined ? (row?.generator ?? null) : (meta.generator as number | null)
      const detection =
        meta.detection === undefined
          ? (row?.detection ?? null)
          : (meta.detection as Record<string, unknown> | null)
      const form =
        meta.form === undefined
          ? (row?.form ?? null)
          : (meta.form as Record<string, unknown> | null)
      const next: Row = {
        songUuid: uuid,
        songId: meta.songId as string,
        title: meta.title as string,
        ccli: (meta.ccli ?? null) as string | null,
        key: (meta.key ?? null) as string | null,
        licence: (meta.licence ?? null) as string | null,
        isDefault: Boolean(meta.isDefault),
        variantOf: (meta.variantOf ?? null) as string | null,
        variantLabel: (meta.variantLabel ?? '') as string,
        importSource,
        hasScore: put.bundle.musicxml !== null,
        generator,
        detection,
        form,
        contentHash: hash,
        version: (row?.version ?? 0) + 1,
        modifiedAt: this.#now(),
        deletedAt: !row && put.deleted === true ? this.#now() : (row?.deletedAt ?? null),
        createdAt: row?.createdAt ?? this.#now(),
        bundle: put.bundle,
      }
      // (the same song again changes nothing, and its version stays)
      if (row && sameSong(row, next)) return { status: 200, body: { song: told(row) } }
      this.songs.set(uuid, next)
      return { status: row ? 200 : 201, body: { song: told(next) } }
    }
    return { status: 404, body: { error: 'Not found' } }
  }

  #now() {
    return `t${++this.#clock}`
  }

  /** A `fetch` for the device's connection to the Worker */
  fetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const headers = new Headers(init?.headers)
    const answer = await this.handle(
      init?.method ?? 'GET',
      url.pathname,
      headers.get('If-None-Match'),
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    )
    return new Response(answer.status === 304 ? null : JSON.stringify(answer.body ?? null), {
      status: answer.status,
      headers: {
        'Content-Type': 'application/json',
        ...(answer.etag ? { ETag: answer.etag } : {}),
      },
    })
  }
}

function sameSong(a: Row, b: Row): boolean {
  const keys = ['songId', 'title', 'ccli', 'key', 'licence', 'isDefault', 'variantOf', 'variantLabel', 'importSource', 'hasScore', 'generator', 'contentHash'] as const // biome-ignore format: one line
  return (
    keys.every(key => a[key] === b[key]) &&
    JSON.stringify(a.detection) === JSON.stringify(b.detection) &&
    JSON.stringify(a.form) === JSON.stringify(b.form)
  )
}
