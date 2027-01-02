/**
 * The in-memory overlays server the device's overlay sync model runs against (`overlay-server-fake.ts`) is checked here
 * against the Worker's own handler (`worker/src/overlays.ts`), over the real migrations on SQLite. The same random reads and
 * writes (from a version that is none, current, stale or ahead; with setlists and songs the account can reach, and some it
 * cannot; settings, a retired one, and what a newer app has) go to both, and every answer, ETags included, must be the same.
 *
 * Seeded; `CHORDLESS_FUZZ_RUNS` and `CHORDLESS_FUZZ_SEED` look further.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import {
  PERSONAL_PREFERENCE_KEYS,
  RETIRED_PREFERENCE_KEYS,
} from '../src/js/sync/personal-preference-keys.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { modelRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'
import { fillJson } from './json-size.ts'
import { FakeOverlays } from './overlay-server-fake.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 200),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261209),
}
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
const PATH = '/api/v2/account/overlays'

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

test('the submitted overlay body may contain exactly 1 MiB of UTF-8 JSON', async () => {
  const send = await realServer()
  const document = (text: string, id = 's1') => ({ songs: { [id]: { text } } })
  const write = (baseVersion: number, text: string, id?: string) =>
    send('PUT', null, { baseVersion, body: document(text, id) })
  const text = fillJson(1024 * 1024, document)

  const tooLarge = await write(0, `${text}x`)
  assert.equal(tooLarge.status, 400)
  assert.deepEqual(tooLarge.body, { error: 'The overlays are too large' })
  assert.equal((await write(0, text)).status, 200)
  const saved = await send('GET', null)
  assert.equal(saved.body.version, 1)
  assert.equal(saved.body.body.songs.s1.text, text)

  // An unreachable song is filtered only after the submitted document passes validation.
  assert.equal((await write(1, `${text}x`, 's9')).status, 400)
  assert.deepEqual(await send('GET', null), saved)
})

test('a document that is not one is refused, by the name of what is wrong with it', async () => {
  const send = await realServer()
  for (const [body, error] of [
    [undefined, 'The overlays are an object'],
    [{ setlists: 'x' }, 'Not overlays'],
    [{ settings: [] }, 'Not overlays'],
    [{ settings: { pitch: 1 } }, 'Not a setting: pitch'],
    [{ setlists: { 'a b': {} } }, 'Not a setlist overlay: a b'],
    [{ songs: { s1: 'x' } }, 'Not a song overlay: s1'],
  ])
    assert.deepEqual(
      await send('PUT', null, { baseVersion: 0, body }).then(({ status, body }) => ({
        status,
        body,
      })),
      {
        status: 400,
        body: { error },
      }
    )
  // (a retired setting may be anything, and what a newer app keeps is not this Worker's to judge)
  const sent = { settings: { font_ui: 1, newer: 1 }, newerPart: [1] }
  assert.equal((await send('PUT', null, { baseVersion: 0, body: sent })).status, 200)
  const { settings, newerPart } = (await send('GET', null)).body.body
  assert.deepEqual({ settings, newerPart }, { settings: { newer: 1 }, newerPart: [1] })
})

// ---- what is sent ----

const word = fc.constantFrom('x', 'y', 'z')
const settings = [
  'a-newer-setting',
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
  aNewerPart: fc.record({ k: word }),
}, { requiredKeys: ['settings', 'setlists', 'songs'] }) // biome-ignore format: one line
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
