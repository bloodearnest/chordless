/**
 * The in-memory song library the device's song sync model runs against (`library-server-fake.ts`) is checked here
 * against the Worker's own handler (`worker/src/library-songs.ts`), over the real migrations on SQLite and an in-memory
 * bucket, for a person's own library. The same random changes (a write from a version that is none, current, stale or
 * ahead; a deletion or a restore; reads of the index and of a song's bundle) go to both, and every answer must be the
 * same. Where they differ, the fake is wrong.
 *
 * Seeded; `CHORDLESS_FUZZ_RUNS` and `CHORDLESS_FUZZ_SEED` look further.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { internalRoutes } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { checkAnswer, checkInput } from './api-contract.ts'
import { d1Db } from './d1-db.ts'
import { libraryRequest } from './library-request.ts'
import { FakeLibrary } from './library-server-fake.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 200),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261208),
}
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
const ROOT = '/api/libraries/personal-admin/songs'
const CREATORS = '/api/libraries/personal-admin/song-creators'

/** The Worker, as a person with a library of their own meets it */
async function realLibrary() {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('admin', now)
  sql
    .prepare('INSERT INTO libraries (library_id, account_id, created_at) VALUES (?, ?, ?)')
    .run('personal-admin', 'admin', now)
  const objects = new Map<string, string>()
  const object = (value: string) => ({
    text: async () => value,
    arrayBuffer: async () => new TextEncoder().encode(value).buffer,
    body: new Blob([value]).stream(),
  })
  const env = {
    DB: db,
    SONG_BUCKET: {
      async list() {
        return { objects: [] }
      },
      async delete() {},
      async get(objectKey: string) {
        const value = objects.get(objectKey)
        return value === undefined ? null : object(value)
      },
      async put(objectKey: string, value: string) {
        objects.set(objectKey, value)
      },
    },
    SESSION_SIGNING_KEY: key(),
    JWE_ENCRYPTION_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
  } satisfies Env
  const token = await signAccessToken(
    { accountId: 'admin', sessionId: 's', email: 'admin@example.com' },
    env
  )
  return async (method: string, path: string, ifNoneMatch: string | null, body?: unknown) => {
    const template = path
      .replace(ROOT, '/api/libraries/{scopeId}/songs')
      .replace(CREATORS, '/api/libraries/{scopeId}/song-creators')
      .replace(/\/songs\/[^/]+/, '/songs/{songId}')
    const route = internalRoutes.find(r => r.path === template && r.method === method.toLowerCase())
    assert.ok(route, `${method} ${template}`)
    checkInput(route, body)
    const response = await libraryRequest(
      new Request(`https://example.test${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    assert.equal(response.headers.get('Vary'), 'Authorization')
    const { data } = await checkAnswer(route, response)
    return {
      status: response.status,
      etag: response.headers.get('ETag') ?? undefined,
      body: response.status === 304 ? undefined : data,
    }
  }
}

// ---- what is sent ----

const UUIDS = ['s1', 's2']
const word = fc.constantFrom('x', 'y', 'z')
const metaArb = fc.record({
  songId: fc.constantFrom('title-a', 'title-b'),
  title: fc.constantFrom('Song A', 'Song B'),
  ccli: fc.constantFrom(null, '1', '2'),
  key: fc.constantFrom(null, 'G', 'D'),
  licence: fc.constantFrom(null, 'CCLI'),
  isDefault: fc.boolean(),
  variantOf: fc.constantFrom(null, 's1'),
  variantLabel: fc.constantFrom('', 'live'),
  // (a song's form: sent or not, cleared or set; one not sent is kept as it is)
  form: fc.constantFrom(null, { v: 1, sections: [] }, { v: 1, sections: [{ id: 'a' }] }),
}, { requiredKeys: ['songId', 'title', 'ccli', 'key', 'licence', 'isDefault', 'variantOf', 'variantLabel'] }) // biome-ignore format: one line
const bundleArb = fc.record({
  format: fc.constant(1 as const),
  chordpro: word.map(w => `{title: Song}\n${w}`),
  musicxml: fc.constantFrom(null, '<score-partwise/>'),
})
const baseArb = fc.constantFrom('none', 'current', 'stale', 'ahead', 'first')
const opArb = fc.oneof(
  fc.record({ do: fc.constant('put' as const), id: fc.constantFrom(...UUIDS), base: baseArb, meta: metaArb, bundle: bundleArb, deleted: fc.boolean() }), // biome-ignore format: one line
  fc.record({ do: fc.constant('again' as const), id: fc.constantFrom(...UUIDS), base: baseArb }), // biome-ignore format: one line
  fc.record({ do: fc.constant('patch' as const), id: fc.constantFrom(...UUIDS), base: baseArb, deleted: fc.boolean() }), // biome-ignore format: one line
  fc.record({ do: fc.constant('bundle' as const), id: fc.constantFrom(...UUIDS) }),
  fc.record({ do: fc.constant('index' as const), cached: fc.boolean() })
)

/** An answer without when it was written, and without the ETag (which has it in) */
const plain = (answer: { status: number; body?: unknown }) =>
  JSON.parse(JSON.stringify({ status: answer.status, body: answer.body }, (name, value) => (name === 'modifiedAt' ? undefined : name === 'deletedAt' || name === 'at' ? 'set' : value))) // biome-ignore format: one line

test('the fake song library answers every change and read as the Worker does', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(opArb, { maxLength: 14 }), async ops => {
      const real = await realLibrary()
      const fake = new FakeLibrary()
      let etags: { real?: string; fake?: string } = {}
      for (const op of ops) {
        // (the version a change names is worked out from what the fake holds; if the two ever differ the answers say so)
        const held = fake.songs.get((op as { id?: string }).id ?? '')
        const version = (base: string) =>
          base === 'none' ? null : base === 'current' ? (held?.version ?? 1) : base === 'stale' ? Math.max(1, (held?.version ?? 2) - 1) : base === 'ahead' ? (held?.version ?? 0) + 1 : 1 // biome-ignore format: one line
        let method = 'GET'
        let path = ROOT
        let body: unknown
        let ifNoneMatch: [string | null, string | null] = [null, null]
        if (op.do === 'put') {
          method = 'PUT'
          path = `${ROOT}/${op.id}`
          body = { baseVersion: version(op.base), song: op.meta, bundle: op.bundle, ...(op.deleted ? { deleted: true } : {}) } // biome-ignore format: one line
        } else if (op.do === 'again' && held) {
          // (the song as the server holds it, sent again)
          method = 'PUT'
          path = `${ROOT}/${op.id}`
          const { songId, title, ccli, key, licence, isDefault, variantOf, variantLabel } = held as unknown as Record<string, unknown> // biome-ignore format: one line
          body = { baseVersion: version(op.base), song: { songId, title, ccli, key, licence, isDefault, variantOf, variantLabel }, bundle: (held as unknown as { bundle: unknown }).bundle } // biome-ignore format: one line
        } else if (op.do === 'again') {
          path = `${ROOT}/${op.id}/bundle`
        } else if (op.do === 'patch') {
          method = 'PATCH'
          path = `${ROOT}/${op.id}`
          // (a deletion names a version: none would be refused, as invalid)
          body = { deleted: op.deleted, baseVersion: version(op.base) ?? 1 }
        } else if (op.do === 'bundle') path = `${ROOT}/${op.id}/bundle`
        else if (op.cached) ifNoneMatch = [etags.real ?? null, etags.fake ?? null]
        const [fromReal, fromFake] = [
          await real(method, path, ifNoneMatch[0], body),
          await fake.handle(
            method,
            path,
            ifNoneMatch[1],
            body === undefined ? undefined : structuredClone(body)
          ),
        ]
        assert.deepEqual(
          plain(fromReal),
          plain(fromFake),
          `${method} ${path} ${JSON.stringify(body)}`
        )
        if (op.do === 'index' && fromReal.status === 200)
          etags = { real: fromReal.etag, fake: fromFake.etag }
        // what each holds, after every change
        const [index1, index2] = [
          await real('GET', ROOT, null),
          await fake.handle('GET', ROOT, null),
        ]
        assert.deepEqual(plain(index1), plain(index2))
        const [creators1, creators2] = [
          await real('GET', CREATORS, null),
          await fake.handle('GET', CREATORS, null),
        ]
        assert.deepEqual(plain(creators1), plain(creators2))
      }
    }),
    params
  )
})
