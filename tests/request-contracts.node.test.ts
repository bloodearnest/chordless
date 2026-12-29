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
import fc from 'fast-check'
import { z } from 'zod'
import { internalRoutes } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 150),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261229),
}

/**
 * The routes that still read their body by hand (`lint/no-hand-read-body.grit` lists the files): what they publish is not what they check.
 * Take one out as it is moved to `readBody`; never add one.
 */
const BY_HAND = new Set([
  'createSetlistShare',
  'endSession',
  'ensureLibraryPads',
  'ensureTeamPads',
  'googleSignIn',
  'linkGoogleAccount',
  'markSongImport',
  'previewEmailLink',
  'printSetlistPdf',
  'publishLibraryPads',
  'publishTeamPads',
  'putLibrarySong',
  'putTeamSong',
  'redeemEmailLink',
  'renameAccount',
  'renewSessionCookie',
  'restoreLibrarySong',
  'restoreTeamSong',
  'setLibrarySongState',
  'setTeamSongState',
  'startEmailSignIn',
  'upgradeSession',
  'verifyEmailCode',
  'writeBackgroundPersonalSetlists',
  'writeBackgroundTeamSetlists',
  'writeOverlays',
  'writePersonalSetlists',
  'writeTeamSetlists',
])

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
/** What a field may well be, so that a body with several of them is often right */
const LIKELY: Record<string, unknown> = {
  name: ' St Mary ',
  country: 'GB',
  city: 'York',
  role: 'writer',
  email: 'ann@example.com',
  teams: ['sunday'],
  code: 'ABCD2345',
  licences: { a: 1 },
  enabled: true,
}
const bodies = (schema: z.ZodObject) =>
  fc.record(
    Object.fromEntries(
      [...Object.keys(schema.shape), 'other'].map(name => [
        name,
        name in LIKELY
          ? fc.oneof(
              { weight: 4, arbitrary: fc.constant(LIKELY[name]) },
              { arbitrary: anything, weight: 1 }
            )
          : anything,
      ])
    ),
    { requiredKeys: [] }
  )

const PLACES: Record<string, string> = { churchId: 'church', teamId: 'sunday', memberId: 'member' }

async function admin() {
  const { db, sql } = d1Db()
  const now = '2026-12-29T00:00:00.000Z'
  sql.exec(`INSERT INTO accounts (account_id, created_at) VALUES ('admin', '${now}'), ('member', '${now}');
    INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at)
      VALUES ('church', 'Church', 'GB', 'York', '{}', '${now}', '${now}');
    INSERT INTO libraries (library_id, church_id, created_at) VALUES ('library', 'church', '${now}');
    INSERT INTO church_members (church_id, account_id, role, joined_at)
      VALUES ('church', 'admin', 'admin', '${now}'), ('church', 'member', 'reader', '${now}');
    INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id)
      VALUES ('sunday', 'Sunday', 'admin', 'admin@example.com', '${now}', '${now}', 'church')`)
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
  } satisfies Env
  const token = await signAccessToken(
    { accountId: 'admin', sessionId: 's', email: 'admin@example.com' },
    env
  )
  return (route: RouteConfig, body: unknown) =>
    handleRequest(
      new Request(
        `https://chordless.test${route.path.replace(/\{(\w+)\}/g, (_, name) => PLACES[name] ?? 'none')}`,
        {
          method: route.method.toUpperCase(),
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      ),
      env,
      { waitUntil: () => undefined }
    )
}

describe('what a route’s contract refuses, it refuses, and nothing else', () => {
  for (const route of internalRoutes) {
    const schema = bodyOf(route)
    const name = String(route.operationId)
    if (!schema || BY_HAND.has(name)) continue
    test(name, async () => {
      const send = await admin()
      const seen = { taken: 0, refused: 0 }
      await fc.assert(
        fc.asyncProperty(bodies(schema), async body => {
          const read = schema.safeParse(body)
          const response = await send(route, body)
          assert.ok(response.status < 500, `${response.status} for ${JSON.stringify(body)}`)
          assert.equal(
            response.status === 400,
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

  test('of those that do not yet, each is still there', () => {
    const names = new Set(internalRoutes.map(route => route.operationId))
    for (const name of BY_HAND) assert.ok(names.has(name), name)
  })
})
