/**
 * The in-memory overlays server the device's overlay sync model runs against (`overlay-server-fake.ts`) is checked here
 * against the Worker's own handler (`worker/src/overlays.ts`), over the real migrations on SQLite. The same random reads and
 * writes (from a version that is none, current, stale or ahead; with setlists and songs the account can reach, and some it
 * cannot; settings, and a retired one) go to both, and every answer, ETags included, must be the same.
 *
 * Seeded; `CHORDLESS_FUZZ_RUNS` and `CHORDLESS_FUZZ_SEED` look further.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import {
  PERSONAL_PREFERENCE_KEYS,
  RETIRED_PREFERENCE_KEYS,
} from '../src/js/personal-preference-keys.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { modelRequest } from './contract-request.ts'
import { D1_LIMITS, d1Db } from './d1-db.ts'
import { FakeOverlays } from './overlay-server-fake.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 200),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261209),
}
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
const PATH = '/api/account/overlays'

/** What the account can reach: these are on the server; the others are not */
const REACHABLE_SETLISTS = ['L1', 'L2']
const REACHABLE_SONGS = ['s1', 's2']
const SETLISTS = [...REACHABLE_SETLISTS, 'L9']
const SONGS = [...REACHABLE_SONGS, 's9']

async function realServer() {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('me', now)
  for (const id of REACHABLE_SETLISTS)
    sql
      .prepare(
        "INSERT INTO setlists (setlist_id, account_id, date, time, type, name, created_at, modified_at) VALUES (?, 'me', '2026-12-07', '', '', 'S', ?, ?)"
      )
      .run(id, now, now)
  sql
    .prepare("INSERT INTO libraries (library_id, account_id, created_at) VALUES ('lib', 'me', ?)")
    .run(now)
  for (const uuid of REACHABLE_SONGS)
    sql
      .prepare(
        "INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES ('lib', ?, ?, 'S', 1, ?)"
      )
      .run(uuid, uuid, now)
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    JWE_ENCRYPTION_KEY: key(),
    ASSETS: { fetch: async () => new Response() },
  } satisfies Env
  const token = await signAccessToken(
    { accountId: 'me', sessionId: 's', email: 'me@example.com' },
    env
  )
  return async (method: string, ifNoneMatch: string | null, body?: unknown) => {
    const response = await modelRequest(
      new Request(`https://example.test${PATH}`, {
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
    const text = response.status === 304 ? '' : await response.text()
    return {
      status: response.status,
      etag: response.headers.get('ETag') ?? undefined,
      body: text ? JSON.parse(text) : undefined,
    }
  }
}

test('overlay size checks count stored UTF-8 bytes and preserve the previous version on refusal', async () => {
  const send = await realServer()
  const write = (baseVersion: number, songs: Record<string, unknown>) =>
    send('PUT', null, { baseVersion, body: { songs } })
  const large = { text: '海'.repeat(700_000) }
  const refused = async (version: number, text: string) => {
    const result = await write(version, { s1: { text } })
    assert.equal(result.status, 400)
    assert.deepEqual(result.body, { error: 'The overlays are too large' })
  }
  await refused(0, large.text)
  // The list used to check reachability is itself a bound D1 value.
  const ids = Object.fromEntries(Array.from({ length: 3600 }, (_, i) => ['海'.repeat(190) + i, {}]))
  assert.equal((await write(0, ids)).status, 400)
  // The unreachable song is removed before measuring what must fit on the row.
  assert.equal((await write(0, { s9: large, s1: { k: 'x' } })).status, 200)
  const saved = await send('GET', null)
  assert.deepEqual(saved.body.body.songs, { s1: { k: 'x' } })
  await refused(1, large.text)
  // The JSON alone fits, but the other columns push the row over the limit.
  const empty = JSON.stringify({ settings: {}, setlists: {}, songs: { s1: { text: '' } } })
  await refused(1, '海'.repeat(Math.floor((D1_LIMITS.length - empty.length) / 3)))
  assert.deepEqual(await send('GET', null), saved)
  // A document larger than 1 MiB in UTF-8 still fits both limits.
  assert.equal((await write(1, { s1: { text: '海'.repeat(500_000) } })).status, 200)
})

// ---- what is sent ----

const word = fc.constantFrom('x', 'y', 'z')
const settings = [
  'use-nashville',
  ...PERSONAL_PREFERENCE_KEYS.slice(0, 3),
  ...RETIRED_PREFERENCE_KEYS.slice(0, 1),
]
const documentArb = fc.record({
  settings: fc.dictionary(fc.constantFrom(...new Set(settings)), fc.constantFrom('0', '1', 'x', null), { maxKeys: 3 }),
  setlists: fc.dictionary(
    fc.constantFrom(...SETLISTS),
    fc.record({ state: fc.record({ note: word }), local: fc.array(fc.record({ songId: word }), { maxLength: 2 }) }, { requiredKeys: [] }),
    { maxKeys: 3 }
  ),
  songs: fc.dictionary(fc.constantFrom(...SONGS), fc.oneof(fc.record({ k: word }), fc.constant({})), { maxKeys: 3 }),
}) // biome-ignore format: one line
const baseArb = fc.constantFrom('zero', 'current', 'stale', 'ahead')
const opArb = fc.oneof(
  fc.record({ do: fc.constant('put' as const), base: baseArb, doc: documentArb }),
  fc.record({ do: fc.constant('get' as const), cached: fc.boolean() })
)

const plain = (answer: { status: number; body?: unknown }) =>
  JSON.parse(JSON.stringify({ status: answer.status, body: answer.body }))

test('the fake overlays server answers every read and write as the Worker does', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(opArb, { maxLength: 14 }), async ops => {
      const real = await realServer()
      const fake = new FakeOverlays()
      fake.reachableSetlists = new Set(REACHABLE_SETLISTS)
      fake.reachableSongs = new Set(REACHABLE_SONGS)
      let version = 0
      let etags: { real: string | null; fake: string | null } = { real: null, fake: null }
      for (const op of ops) {
        let method = 'GET'
        let body: unknown
        let ifNoneMatch: [string | null, string | null] = [null, null]
        if (op.do === 'put') {
          method = 'PUT'
          const base =
            op.base === 'zero'
              ? 0
              : op.base === 'current'
                ? version
                : op.base === 'stale'
                  ? Math.max(0, version - 1)
                  : version + 1
          body = { baseVersion: base, body: op.doc }
        } else if (op.cached) ifNoneMatch = [etags.real, etags.fake]
        const [fromReal, fromFake] = [
          await real(method, ifNoneMatch[0], body),
          await fake.handle(
            method,
            PATH,
            ifNoneMatch[1],
            body === undefined ? undefined : structuredClone(body)
          ),
        ]
        assert.deepEqual(plain(fromReal), plain(fromFake), `${method} ${JSON.stringify(body)}`)
        assert.equal(fromReal.etag, fromFake.etag, 'the ETag')
        if (op.do === 'put' && fromReal.status === 200)
          version = (fromReal.body as { version: number }).version
        const [read1, read2] = [await real('GET', null), await fake.handle('GET', PATH, null)]
        assert.deepEqual(plain(read1), plain(read2))
        assert.equal(read1.etag, read2.etag)
        if (op.do === 'get' || op.do === 'put')
          etags = { real: read1.etag ?? null, fake: read2.etag ?? null }
      }
    }),
    params
  )
})
