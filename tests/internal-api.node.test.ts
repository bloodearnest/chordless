/** Generate requests from the published shapes. The expected effects come from the
 * account rules and the independent sync model, never from the handler under test. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { Hono } from 'hono'
import { z } from 'zod'
import spec from '../docs/openapi.json' with { type: 'json' }
import { type Api, internalRoutes } from '../worker/src/api.ts'
import { pathRoutes } from '../worker/src/api-paths.ts'
import type { Env } from '../worker/src/env.ts'
import { personalChanges } from '../worker/src/personal-contract.ts'
import { handleRequest } from '../worker/src/router.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { checkAnswer, checkInput } from './api-contract.ts'
import { d1Db } from './d1-db.ts'
import { setup as librarySetup } from './library-activity-setup.ts'
import { libraryRequest } from './library-request.ts'
import { FakeServer } from './space-server-fake.ts'

// Only the schema shapes exercised here. Fail on a new shape so it
// gets a generator, instead of silently leaving the new field out of every example.
type Schema = {
  type?: string | string[]
  properties?: Record<string, Schema | undefined>
  required?: string[]
  items?: Schema
  maxItems?: number
  anyOf?: Schema[]
  enum?: (string | number)[]
  minLength?: number
  maxLength?: number
  pattern?: string
  exclusiveMinimum?: number
}

function examples(schema: Schema | undefined): fc.Arbitrary<unknown> {
  assert.ok(schema)
  if (schema.enum) return fc.constantFrom(...schema.enum)
  if (schema.anyOf) return fc.oneof(...schema.anyOf.map(examples))
  if (Array.isArray(schema.type))
    return fc.oneof(...schema.type.map(type => examples({ ...schema, type })))
  switch (schema.type) {
    case 'null':
      return fc.constant(null)
    case 'integer':
      return fc.integer({ min: (schema.exclusiveMinimum ?? -1) + 1 })
    case 'string':
      if (schema.minLength !== undefined || schema.maxLength !== undefined)
        return fc.string({ minLength: schema.minLength, maxLength: schema.maxLength })
      return schema.pattern
        ? fc.stringMatching(new RegExp(schema.pattern))
        : fc.oneof(fc.string(), fc.string({ minLength: 99, maxLength: 102 }), fc.constant('  '))
    case 'array': {
      assert.ok(schema.items)
      return fc.array(examples(schema.items), { maxLength: schema.maxItems })
    }
    case 'object': {
      const fields = Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, value]) => [key, examples(value)])
      )
      return fc.record(fields, { requiredKeys: schema.required ?? [] })
    }
    default:
      throw new Error(`No request generator for ${JSON.stringify(schema)}`)
  }
}

const params = {
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 100),
}

const rename = spec.paths['/api/v2/account'].put
const write = spec.paths['/api/v2/account/setlists/batch'].post
const now = '2026-12-21T10:00:00.000Z'
const names = examples(rename.requestBody.content['application/json'].schema)
const batches = examples(write.requestBody.content['application/json'].schema).map(value => {
  const { ops } = personalChanges.parse(value)
  // The spec leaves record contents to parseSetlist. Give each put a valid record
  // with the generated id so the model can check actual writes and conflicts.
  return {
    ops: ops.map(op =>
      op.op === 'delete'
        ? op
        : {
            ...op,
            record: {
              setlistId: op.id,
              date: '2026-12-21',
              time: '',
              type: '',
              name: op.id,
              leaderId: null,
              leaderName: null,
              createdBy: null,
              createdAt: now,
              body: {},
              songs: [],
            },
          }
    ),
  }
})

async function client(env: Env) {
  const token = await signAccessToken(
    { accountId: 'me', sessionId: 'session', email: 'me@example.test' },
    env
  )
  return async (operationId: string, expected: number, body?: unknown, etag?: string) => {
    const route = internalRoutes.find(r => r.operationId === operationId)
    assert.ok(route, operationId)
    // (the contract refuses what the route does: request-contracts.node.test.ts)
    if (expected === 400) assert.throws(() => checkInput(route, body))
    else checkInput(route, body)
    const request = new Request(new URL(route.path, 'https://example.test'), {
      method: route.method.toUpperCase(),
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(etag ? { 'If-None-Match': etag } : {}),
      },
      body: JSON.stringify(body),
    })
    const response = await handleRequest(request, env, { waitUntil() {} })
    assert.equal(response.status, expected, operationId)
    return checkAnswer(route, response)
  }
}

// FakeServer uses logical time. Check the wire type first, then compare all other fields.
function withoutClock(value: unknown) {
  return JSON.parse(
    JSON.stringify(value, (key, field) => (key === 'modifiedAt' ? undefined : field))
  )
}

test('OpenAPI examples round trip through the account and personal sync routes', async () => {
  await fc.assert(
    fc.asyncProperty(names, batches, async (renameBody, batch) => {
      const { sql, db } = d1Db()
      try {
        sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('me', now)
        const send = await client({
          DB: db,
          SESSION_SIGNING_KEY: Buffer.alloc(32, 1).toString('base64'),
          GOOGLE_CLIENT_ID: 'test',
          GOOGLE_CLIENT_SECRET: 'test',
          ASSETS: { fetch: async () => assert.fail('Unexpected asset fallback') },
        })
        assert.ok(
          renameBody &&
            typeof renameBody === 'object' &&
            'name' in renameBody &&
            typeof renameBody.name === 'string'
        )
        const name = renameBody.name.trim().split(/\s+/).join(' ')
        const accepted = name.length > 0 && name.length <= 100
        const updated = await send(rename.operationId, accepted ? 200 : 400, renameBody)
        const account = await send('getAccount', 200)
        assert.equal(account.data.name, accepted ? name : null)
        if (accepted) assert.deepEqual(updated.data, account.data)

        const { data: library } = await send('ensurePersonalLibrary', 200)
        const model = new FakeServer()
        // Replay the same batch to exercise stale writes as well as first writes.
        for (let i = 0; i < 2; i++) {
          const { data } = await send(write.operationId, 200, batch)
          const expected = model.write(batch.ops)
          assert.deepEqual(withoutClock(data.results), withoutClock(expected))
          const listed = await send('listPersonalSetlists', 200)
          const stored = [...model.setlists.values()].sort((a, b) =>
            a.setlistId < b.setlistId ? -1 : 1
          )
          assert.deepEqual(withoutClock(listed.data.setlists), withoutClock(stored))
          assert.deepEqual((await send('getPersonalLibrary', 200)).data, {
            ...library,
            songs: 0,
            setlists: stored.length,
          })
          const tag = listed.headers.get('ETag')
          assert.ok(tag)
          const unchanged = await send('listPersonalSetlists', 304, undefined, tag)
          assert.equal(unchanged.headers.get('ETag'), tag)
        }
      } finally {
        sql.close()
      }
    }),
    params
  )
})

const schemas = spec.components.schemas
const songIds = examples(schemas.LibrarySong.properties.songUuid).map(value =>
  z.string().parse(value)
)
const bundles = examples(schemas.SongBundle)
  .map(value => z.record(z.string(), z.unknown()).parse(value))
  // The two edit fields are present together, a rule in parseBundle.
  .filter(bundle => 'base' in bundle === 'editedFrom' in bundle)

test('a team and its church library share the same song, content and version', async () => {
  await fc.assert(
    fc.asyncProperty(songIds, bundles, async (songId, bundle) => {
      const { sql, call, meta } = librarySetup()
      try {
        sql
          .prepare(`INSERT INTO teams (space_id,name,owner_account_id,owner_email,created_at,updated_at,church_id)
      VALUES ('team','Team','admin','admin@example.test',?,?,'church')`)
          .run(now, now)
        async function send(operationId: string, status: number, body?: unknown, entryId = '') {
          const route = internalRoutes.find(r => r.operationId === operationId)
          assert.ok(route, operationId)
          checkInput(route, body)
          const path = route.path
            .replace('{scopeId}', route.path.startsWith('/api/v2/teams/') ? 'team' : 'lib')
            .replace('{songId}', songId)
            .replace('{entryId}', entryId)
          const answer = await call(libraryRequest, 'admin', route.method.toUpperCase(), path, body)
          assert.equal(answer.status, status, operationId)
          return (await checkAnswer(route, answer)).data
        }
        const created = await send('putTeamSong', 201, { baseVersion: null, song: meta, bundle })
        assert.deepEqual(await send('readLibrarySongBundle', 200), { song: created.song, bundle })
        assert.deepEqual(await send('listTeamSongs', 200), { songs: [created.song] })
        const added = await send('listTeamSongCreators', 200)
        z.tuple([z.looseObject({ songUuid: z.literal(songId) })]).parse(added.creators)
        assert.deepEqual(await send('listLibrarySongCreators', 200), added)
        const listed = await send('listTeamSongHistory', 200)
        assert.equal(listed.mayRestore, true)
        const [{ id }] = z
          .array(z.object({ id: z.string() }))
          .length(1)
          .parse(listed.entries)
        assert.deepEqual(await send('readLibrarySongHistory', 200, undefined, id), {
          id,
          chordpro: bundle.chordpro,
        })
        await send('setLibrarySongState', 200, { deleted: true, baseVersion: 1 })
        const restored = await send('setTeamSongState', 200, { deleted: false, baseVersion: 2 })
        assert.deepEqual(await send('readTeamSongBundle', 200), { song: restored.song, bundle })
        assert.deepEqual(await send('listLibrarySongs', 200), { songs: [restored.song] })
        const changed = await send('putLibrarySong', 200, {
          baseVersion: 3,
          song: meta,
          bundle: { ...bundle, chordpro: `${bundle.chordpro} changed` },
        })
        const stale = await send('restoreTeamSong', 409, { baseVersion: 3 }, id)
        assert.deepEqual(stale.current, changed.song)
        const reverted = await send('restoreLibrarySong', 200, { baseVersion: 4 }, id)
        assert.deepEqual(await send('readTeamSongBundle', 200), { song: reverted.song, bundle })
      } finally {
        sql.close()
      }
    }),
    params
  )
})

test('route registration rejects undefined or incompatible parameter patterns', () => {
  const { runtime } = pathRoutes(new Hono<Api>(), [], {
    partial: /[a-z]+/,
    prefix: /^[a-z]+/,
    insensitive: /^[a-z]+$/i,
  })
  assert.throws(() => runtime('/songs/{unknown}'), /Missing pattern for unknown/)
  for (const name of ['partial', 'prefix', 'insensitive'])
    assert.throws(() => runtime(`/songs/{${name}}`), /anchored path pattern without flags/)
})

test('OpenAPI path parameters match the published URL, independent of older aliases', () => {
  for (const [path, operations] of Object.entries(spec.paths)) {
    const expected = [...path.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    for (const operation of Object.values(operations)) {
      const parameters = 'parameters' in operation ? operation.parameters : []
      const actual = parameters
        .filter(parameter => parameter.in === 'path')
        .map(parameter => parameter.name)
        .sort()
      assert.deepEqual(actual, expected, operation.operationId)
    }
  }
})

// Expected responses for the operations that allow a request without a session.
// Send an empty object on POST and use a share ID absent from the fixture.
const publicRequests = new Map([
  ['GET /api/compatibility', 200],
  ['GET /api/v2/shares/{shareId}', 404],
  ['POST /api/v2/church-invites/lookup', 400],
  ['POST /oauth/callback', 400],
  ['POST /session/token', 400],
  ['POST /session/upgrade', 401],
  ['POST /session/email/start', 400],
  ['POST /session/email/verify', 401],
  ['POST /session/email/link', 400],
  ['POST /session/email/link/peek', 400],
])
const cookieRequests = new Map([
  ['POST /session/cookie', 401],
  ['POST /session/logout', 200],
])

function requestPaths(
  template: string,
  parameters: { in: string; name: string; schema: Schema }[]
) {
  // A URL resolves standalone dot segments before the Worker sees the path.
  const fields = Object.fromEntries(
    parameters
      .filter(p => p.in === 'path')
      .map(p => [p.name, examples(p.schema).filter(value => value !== '.' && value !== '..')])
  )
  return fc
    .record(fields)
    .map(values =>
      template.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(String(values[name])))
    )
}

function* publishedOperations() {
  for (const [template, operations] of Object.entries(spec.paths)) {
    for (const [verb, operation] of Object.entries(operations)) {
      const method = verb.toUpperCase()
      const key = `${method} ${template}`
      const route = internalRoutes.find(
        candidate => candidate.path === template && candidate.method === verb
      )
      assert.ok(route, key)
      assert.equal(operation.operationId, route.operationId, key)
      const paths = requestPaths(template, 'parameters' in operation ? operation.parameters : [])
      yield { key, route, method, paths, security: operation.security }
    }
  }
}

test('every OpenAPI operation checks origin and dispatches signed-out requests as documented', async () => {
  const { env, sql } = librarySetup()
  const unexpectedGoogle = async () => assert.fail('A signed-out request reached Google')
  const google = { exchangeCode: unexpectedGoogle, verifyIdToken: unexpectedGoogle }
  try {
    env.ASSETS = {
      fetch: async request =>
        assert.fail(`Unexpected asset fallback: ${request.method} ${request.url}`),
    }
    const seen = new Set<string>()
    for (const { key, route, method, paths, security } of publishedOperations()) {
      seen.add(key)
      const expected = publicRequests.get(key) ?? cookieRequests.get(key) ?? 401
      if (publicRequests.has(key)) assert.deepEqual(security, [], key)
      else if (cookieRequests.has(key)) assert.deepEqual(security, [{ session: [] }, {}], key)
      else assert.deepEqual(security, [{ session: [] }, { bearer: [] }], key)

      // Account linking reads the Google code before checking for an existing session.
      const body =
        key === 'POST /oauth/link' ? { code: 'test', redirect_uri: 'https://example.test' } : {}
      await fc.assert(
        fc.asyncProperty(paths, async path => {
          for (const [origin, status] of [
            ['https://elsewhere.test', 403],
            ['https://example.test', expected],
          ] as const) {
            const request = new Request(`https://example.test${path}`, {
              method,
              headers: { Origin: origin, 'Content-Type': 'application/json' },
              body: method === 'GET' ? undefined : JSON.stringify(body),
            })
            const response = await handleRequest(request, env, { waitUntil() {} }, google)
            assert.equal(response.status, status, `${key} from ${origin}`)
            assert.match(response.headers.get('Cache-Control') ?? '', /\bno-store\b/, key)
            const { data } = await checkAnswer(route, response)
            if (status === 403) {
              assert.equal(data.error, 'Cross-origin requests are not allowed', key)
              assert.equal(request.bodyUsed, false, key)
            }
            if (status === 401 && !publicRequests.has(key) && !cookieRequests.has(key)) {
              assert.equal(data.error, 'Sign in first', key)
              if (key !== 'POST /oauth/link') assert.equal(request.bodyUsed, false, key)
            }
          }
        }),
        {
          seed: params.seed,
          numRuns: route.path.includes('{') ? Number(process.env.CHORDLESS_FUZZ_RUNS ?? 5) : 1,
        }
      )
    }
    for (const key of [...publicRequests.keys(), ...cookieRequests.keys()])
      assert.ok(seen.has(key), key)
  } finally {
    sql.close()
  }
})
