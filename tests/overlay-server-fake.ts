/**
 * A small in-memory stand-in for the server's overlays of one account (`worker/src/overlays.ts`), for tests of the device's
 * overlay sync (`overlay-sync-model.test.ts`): the document with its version, a write that names the version it was made from
 * (a stale one is a 409 that answers with the current document), and what the account cannot reach (a setlist or a song the
 * server does not hold) left out of what is kept and what is read. It is checked against the Worker's own handler by
 * `overlay-server-contract.node.test.ts`, over the real migrations, so that what a test of the device proves is about the server.
 *
 * Left out: the checks of the document's shape and size (the device makes only documents the Worker accepts, which the contract
 * test checks), and who is signed in.
 */
import {
  PERSONAL_PREFERENCE_KEYS,
  RETIRED_PREFERENCE_KEYS,
} from '../src/js/sync/personal-preference-keys.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'

export interface OverlayDocument {
  /** A setting's text, or null where it was deleted */
  settings: Record<string, string | null>
  setlists: Record<string, Record<string, unknown>>
  songs: Record<string, Record<string, unknown>>
}

export interface FakeOverlayAnswer {
  status: number
  etag?: string
  body?: unknown
}

const clone = <T>(value: T): T => structuredClone(value)
const empty = (): OverlayDocument => ({ settings: {}, setlists: {}, songs: {} })

export class FakeOverlays {
  #version = 0
  #body: OverlayDocument = empty()
  /** The setlists and songs the account can reach: what the server holds of them */
  reachableSetlists = new Set<string>()
  reachableSongs = new Set<string>()
  requests = 0

  /** The document as the Worker reads it: without what the account cannot reach */
  #current(): { version: number; body: OverlayDocument } {
    if (this.#version === 0) return { version: 0, body: empty() }
    return { version: this.#version, body: this.#reachable(this.#body) }
  }

  #reachable(from: OverlayDocument): OverlayDocument {
    const only = (items: Record<string, Record<string, unknown>>, keep: Set<string>) =>
      Object.fromEntries(Object.entries(items).filter(([id]) => keep.has(id)))
    return {
      ...from,
      setlists: only(from.setlists, this.reachableSetlists),
      songs: only(from.songs, this.reachableSongs),
    }
  }

  async handle(
    method: string,
    path: string,
    ifNoneMatch: string | null,
    body?: unknown
  ): Promise<FakeOverlayAnswer> {
    this.requests++
    if (path !== '/api/v2/account/overlays') return { status: 404, body: { error: 'Not found' } }
    if (method === 'GET') {
      const data = this.#current()
      const etag = `"${await sha256Hex(JSON.stringify(data))}"`
      return ifNoneMatch === etag ? { status: 304, etag } : { status: 200, etag, body: clone(data) }
    }
    if (method === 'PUT') {
      const sent = body as { baseVersion: number; body: Partial<OverlayDocument> }
      // (what the Worker does not know, a newer app's, is kept as it came: docs/FORWARD_COMPATIBILITY.md)
      const { settings = {}, setlists = {}, songs = {}, ...rest } = sent.body
      // (those that the Worker knows first, as its schema gives them back)
      const names = [...new Set([...PERSONAL_PREFERENCE_KEYS, ...Object.keys(settings)])]
      const kept = Object.fromEntries(
        names
          .filter(key => Object.hasOwn(settings, key) && !RETIRED_PREFERENCE_KEYS.includes(key))
          .map(key => [key, settings[key]])
      )
      const next = this.#reachable(clone({ ...rest, settings: kept, setlists, songs }))
      // (a write from version 0 is a first one: if there is one already, or a write names a version that is not the
      // current one, another device wrote first)
      if (sent.baseVersion === this.#version && (this.#version > 0 || sent.baseVersion === 0)) {
        this.#body = next
        this.#version++
        return { status: 200, body: { version: this.#version } }
      }
      return {
        status: 409,
        body: { error: 'The overlays changed', current: clone(this.#current()) },
      }
    }
    return { status: 404, body: { error: 'Not found' } }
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
