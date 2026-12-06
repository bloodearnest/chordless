import type { Env } from '../worker/src/env.ts'
import { handleLibrarySongs } from '../worker/src/library-songs.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
export const FULL_TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/

/** A church library ('lib': a writer, an admin and a reader) and a Personal one ('mine', the writer's), a bucket, and the requests that change songs */
export function setup() {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  for (const account of ['writer', 'reader', 'admin', 'outsider'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(account, now)
  sql
    .prepare(`INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at)
    VALUES ('church', 'Church', 'GB', 'York', '{}', ?, ?)`)
    .run(now, now)
  sql
    .prepare(
      "INSERT INTO libraries (library_id, church_id, created_at) VALUES ('lib', 'church', ?)"
    )
    .run(now)
  sql
    .prepare(
      "INSERT INTO libraries (library_id, account_id, created_at) VALUES ('mine', 'writer', ?)"
    )
    .run(now)
  for (const [account, role] of [
    ['writer', 'writer'],
    ['reader', 'reader'],
    ['admin', 'admin'],
  ])
    sql
      .prepare(
        "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('church', ?, ?, ?)"
      )
      .run(account, role, now)
  const objects = new Map<string, string>()
  const hooks: { onPut?: () => void } = {}
  const env = {
    DB: db,
    SONG_BUCKET: {
      async list() {
        return { objects: [] }
      },
      async delete() {},
      async get(objectKey: string) {
        const value = objects.get(objectKey)
        return value === undefined ? null : { text: async () => value }
      },
      async put(objectKey: string, value: string) {
        objects.set(objectKey, value)
        // (something that happens while the Worker writes: another device saves, a person is removed)
        hooks.onPut?.()
      },
    },
    SESSION_SIGNING_KEY: key(),
    JWE_ENCRYPTION_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
  } as unknown as Env
  const meta = {
    songId: 'ccli-1',
    title: 'A song',
    ccli: '1',
    key: 'G',
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: '',
  }
  const put = async (
    account: string,
    songUuid: string,
    baseVersion: number | null,
    song: Record<string, unknown>,
    text: string,
    extra: Record<string, unknown> = {}
  ) =>
    handleLibrarySongs(
      new Request(`https://example.test/api/libraries/lib/songs/${songUuid}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: account, sessionId: 's', email: `${account}@example.com` }, env)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          baseVersion,
          song,
          bundle: { format: 1, chordpro: text, musicxml: extra.musicxml ?? null },
          ...Object.fromEntries(Object.entries(extra).filter(([name]) => name !== 'musicxml')),
        }),
      }),
      env
    )
  const patch = async (account: string, songUuid: string, deleted: boolean, baseVersion: number) =>
    handleLibrarySongs(
      new Request(`https://example.test/api/libraries/lib/songs/${songUuid}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: account, sessionId: 's', email: `${account}@example.com` }, env)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ deleted, baseVersion }),
      }),
      env
    )
  /** Any request to a handler, as an account: `call(handleLibraryHistory, 'admin', 'GET', '/api/libraries/lib/songs/s1/history')` */
  const call = async (
    handler: (request: Request, env: Env) => Promise<Response>,
    account: string,
    method: string,
    path: string,
    body?: unknown
  ) =>
    handler(
      new Request(`https://example.test${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: account, sessionId: 's', email: `${account}@example.com` }, env)}`,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
  const entries = () =>
    sql
      .prepare(
        'SELECT kind, actor_account_id AS actor, at, song_uuid AS song, version, content_hash AS hash, batch_id AS batch, summary FROM activity ORDER BY activity_id'
      )
      .all() as {
      kind: string
      actor: string | null
      at: string
      song: string
      version: number
      hash: string | null
      batch: string | null
      summary: string
    }[]
  return { sql, objects, hooks, env, meta, put, patch, call, entries }
}
