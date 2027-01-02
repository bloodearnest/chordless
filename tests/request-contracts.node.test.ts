/**
 * What a route's contract refuses, the Worker refuses, and nothing else (docs/API.md, "What a request may say"). Each route that takes JSON is sent
 * bodies of every kind, by an admin of a church: it answers 400 when the schema it publishes does not take the body, and never when it does. A new
 * route is in it by itself.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=5000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/request-contracts.node.test.ts
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { RouteConfig } from '@hono/zod-openapi'
import * as fc from 'fast-check'
import { z } from 'zod'
import { PAD_FILE_KEYS } from '../src/js/media/pad-keys.ts'
import { internalRoutes } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import type { GoogleApi } from '../worker/src/google-auth.ts'
import { setlistBatch } from '../worker/src/personal-contract.ts'
import { handleRequest } from '../worker/src/router.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 150),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261229),
}

/** Read more loosely than is published, by decision */
const READ_AS: Record<string, z.ZodObject> = {
  // (each change of a batch has an answer of its own, so one that is not well formed does not stop the others)
  writePersonalSetlists: setlistBatch,
  writeTeamSetlists: setlistBatch,
  writeBackgroundPersonalSetlists: setlistBatch,
  writeBackgroundTeamSetlists: setlistBatch,
}
/** What a route refuses for a reason that is not in what was sent, by what it says then */
const NOT_THE_BODY: Record<string, string> = {
  publishLibraryPads: 'A pad file has not finished uploading',
  publishTeamPads: 'A pad file has not finished uploading',
}
/** An option that is not known is taken for the default, by decision: a setlist is printed all the same (print-pdf.ts, `printPayload`) */
const DEFAULTS = new Set(['printSetlistPdf'])
/** A route that refuses everyone, whatever they send: it is for a page from before sessions (session.ts, `handleSessionUpgrade`) */
const REFUSES_ALL = new Set(['upgradeSession'])
/** Text that a person typed: a code that is not six digits is a wrong one to them (email-login.ts, `handleEmailVerify`) */
const TYPED = new Set(['verifyEmailCode'])

const bodyOf = ({ request }: RouteConfig): z.ZodObject | undefined => {
  const content = request?.body?.content?.['application/json']
  return content && 'schema' in content && content.schema instanceof z.ZodObject
    ? content.schema
    : undefined
}

/** Words that mean something to one route or another, and text that is nearly right */
const text = fc.oneof(
  fc.constantFrom(
    ...[
      'GB',
      'gb',
      'ZZ',
      ' GB ',
      'a@b.co',
      ' A@B.CO ',
      'a@b',
      '#aAbBcC',
      '#abc',
      'admin',
      'reader',
      'Admin',
      'sunday',
    ],
    ...[
      '',
      ' ',
      '\t',
      'a\tb',
      'a\n',
      '\u0085',
      'x'.repeat(200),
      'x'.repeat(201),
      ' '.repeat(201),
      '😀'.repeat(150),
    ],
    ...['01KDM5M3C4YV7Q8R9S0T1V2W3X', 'ABCD2345']
  ),
  fc.string({ unit: 'binary', maxLength: 6 })
)
const anything = fc.oneof(
  { weight: 6, arbitrary: text },
  fc.constantFrom<unknown>(
    null,
    true,
    0,
    1,
    [],
    {},
    ['admin'],
    ['sunday', 'sunday'],
    [''],
    Array(51).fill('sunday'),
    { a: 1 },
    { a: 'x'.repeat(65536) }
  ),
  fc.array(text, { maxLength: 3 })
)
const SONG = {
  songId: 'title-song',
  title: 'Song',
  ccli: null,
  key: 'D',
  licence: null,
  isDefault: true,
  variantOf: null,
  variantLabel: 'Original',
  form: { sections: [] },
  newer: 1,
}
const BUNDLE = { format: 1, chordpro: '{title: Song}', musicxml: null, newer: 1 }

/** What a field may well be, so that a body with several of them is often right */
const LIKELY: Record<string, unknown> = {
  name: ' St Mary ',
  country: 'GB',
  city: 'York',
  role: 'writer',
  colour: '#aAbBcC',
  entry: '01KDM5M3C4YV7Q8R9S0T1V2W3X',
  email: 'ann@example.com',
  teams: ['sunday'],
  code: '123 456',
  licences: { a: 1 },
  enabled: true,
  setlistId: 'setlist',
  address: ' Ann@Example.com ',
  redirect_uri: 'https://chordless.test',
  next: '/songs',
  id: 'a'.repeat(22),
  own: true,
  files: PAD_FILE_KEYS.map(() => 'a'.repeat(64)),
  expected: null,
  ops: [{ kind: 'setlist', op: 'delete', id: 'x' }, 'not a change'],
  baseVersion: 0,
  body: { settings: { pitch: 'Bb', newer: 1 }, setlists: {}, songs: { a: {} }, newer: 1 },
  song: SONG,
  bundle: BUNDLE,
  batch: '01KDM5M3C4YV7Q8R9S0T1V2W3X',
  deleted: false,
  keepAsVariant: { label: ' Ours ' },
}
/** One with a field of it that is something else (but what a newer app keeps, which has a limit of its own with what is there: kept-fields.ts) */
const nearly = (record: Record<string, unknown>, optional: string) =>
  fc
    .tuple(
      fc.constantFrom(...Object.keys(record).filter(name => name !== 'newer'), optional),
      anything
    )
    .map(([name, value]) => ({ ...record, [name]: value }))
const likely = (name: string, route: string): fc.Arbitrary<unknown> => {
  if (name === 'song') return fc.oneof(fc.constant(SONG), nearly(SONG, 'detection'))
  if (name === 'bundle') return fc.oneof(fc.constant(BUNDLE), nearly(BUNDLE, 'base'))
  // (a song is written over a version that there is, or is new)
  if (name === 'baseVersion' && /Song/.test(route)) return fc.constantFrom(1, null)
  return fc.constant(LIKELY[name])
}
const bodies = (schema: z.ZodObject, route: string) =>
  fc.record(
    Object.fromEntries(
      [...Object.keys(schema.shape), 'other'].map(name => [
        name,
        name in LIKELY
          ? fc.oneof(
              { weight: 8, arbitrary: likely(name, route) },
              { arbitrary: anything, weight: 1 }
            )
          : anything,
      ])
    ),
    { requiredKeys: [] }
  )

const PLACES: Record<string, string> = {
  churchId: 'church',
  teamId: 'sunday',
  memberId: 'member',
  importId: '01KDM5M3C4YV7Q8R9S0T1V2W3X',
  songId: 'song',
}
/** A library is a person's own by its id, or a church's by one of its teams */
const placeOf = (path: string, name: string) =>
  name === 'scopeId'
    ? path.startsWith('/api/v2/teams/')
      ? 'sunday'
      : 'own'
    : (PLACES[name] ?? 'none')

const claims = { sub: 'google-admin', email: 'admin@example.com', email_verified: true }
/** Google, which takes any code */
const google = {
  exchangeCode: async () => ({
    access_token: 'a',
    expires_in: 1,
    scope: '',
    id_token: 'i',
    claims,
  }),
} as unknown as GoogleApi

/** An admin of a church, with a song in its library and in their own, and what they send to a route */
async function admin() {
  const kept = new Map<string, string>()
  const { db, sql } = d1Db()
  const now = '2026-12-29T00:00:00.000Z'
  sql.exec(`INSERT INTO accounts (account_id, created_at) VALUES ('admin', '${now}'), ('member', '${now}');
    INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at)
      VALUES ('church', 'Church', 'GB', 'York', '{}', '${now}', '${now}');
    INSERT INTO libraries (library_id, church_id, created_at) VALUES ('library', 'church', '${now}');
    INSERT INTO libraries (library_id, account_id, created_at) VALUES ('own', 'admin', '${now}');
    INSERT INTO church_members (church_id, account_id, role, joined_at)
      VALUES ('church', 'admin', 'admin', '${now}'), ('church', 'member', 'reader', '${now}');
    INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id)
      VALUES ('sunday', 'Sunday', 'admin', 'admin@example.com', '${now}', '${now}', 'church');
    INSERT INTO setlists (setlist_id, account_id, date, time, type, name, created_at, modified_at)
      VALUES ('setlist', 'admin', '2098-12-06', '', '', '', '${now}', '${now}')`)
  const env = {
    DB: db,
    SONG_BUCKET: {
      get: async (key: string) => {
        const text = kept.get(key)
        return text === undefined ? null : ({ text: async () => text } as never)
      },
      put: async (key: string, value: unknown) => void kept.set(key, String(value)) as never,
      list: async () => ({ objects: [], truncated: false }),
      delete: async () => undefined,
    },
    SESSION_SIGNING_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
    EMAIL: { send: async () => undefined } as never,
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    GOOGLE_REDIRECT_URI: 'https://chordless.test',
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
  } satisfies Env
  const token = await signAccessToken(
    { accountId: 'admin', sessionId: 's', email: 'admin@example.com' },
    env
  )
  let entryId = 'none'
  const send = (route: RouteConfig, body: unknown) =>
    handleRequest(
      new Request(
        `https://chordless.test${route.path.replace(/\{(\w+)\}/g, (_, name) => (name === 'entryId' ? entryId : placeOf(route.path, name)))}`,
        {
          method: route.method.toUpperCase(),
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-Chordless-Account': 'admin',
          },
          body: JSON.stringify(body),
        }
      ),
      env,
      { waitUntil: () => undefined },
      google
    )
  return async (route: RouteConfig) => {
    if (route.path.includes('{songId}')) {
      const put = internalRoutes.find(
        each =>
          each.method === 'put' && each.path === route.path.replace(/\{songId\}.*/, '{songId}')
      )
      assert.ok(put)
      const made = await send(put, { baseVersion: null, song: SONG, bundle: BUNDLE })
      assert.equal(made.status, 201, await made.text())
      entryId = (sql.prepare('SELECT activity_id FROM activity').get() as { activity_id: string })
        .activity_id
    }
    return (body: unknown) => send(route, body)
  }
}

describe('what a route’s contract refuses, it refuses, and nothing else', () => {
  for (const route of internalRoutes) {
    const name = String(route.operationId)
    const schema = READ_AS[name] ?? bodyOf(route)
    if (!schema || DEFAULTS.has(name) || REFUSES_ALL.has(name)) continue
    test(name, async () => {
      const send = await (await admin())(route)
      const seen = { taken: 0, refused: 0 }
      await fc.assert(
        fc.asyncProperty(bodies(schema, name), async body => {
          const read = schema.safeParse(body)
          const response = await send(body)
          assert.ok(response.status < 500, `${response.status} for ${JSON.stringify(body)}`)
          const said = (await response
            .clone()
            .json()
            .catch(() => ({}))) as { error?: string; reason?: string }
          const refused = TYPED.has(name)
            ? response.status === 401 && said.reason === 'wrong'
            : response.status === 400 && said.error !== NOT_THE_BODY[name]
          assert.equal(
            refused,
            !read.success,
            `${response.status}: ${await response.clone().text()}`
          )
          seen[read.success ? 'taken' : 'refused']++
        }),
        params
      )
      // (a test that is only ever refused, or never, says nothing)
      assert.ok(seen.taken && seen.refused, JSON.stringify(seen))
    })
  }

  test('of those that are apart, each is still there', () => {
    const names = new Set(internalRoutes.map(route => route.operationId))
    for (const name of [
      ...DEFAULTS,
      ...REFUSES_ALL,
      ...TYPED,
      ...Object.keys({ ...READ_AS, ...NOT_THE_BODY }),
    ])
      assert.ok(names.has(name), name)
  })
})
