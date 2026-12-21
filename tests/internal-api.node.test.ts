/** Generate requests from the published shapes. The expected effects come from the
 * account rules and the independent sync model, never from the handler under test. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { z } from 'zod'
import spec from '../docs/openapi.json' with { type: 'json' }
import { internalRoutes } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import { personalChanges } from '../worker/src/personal-contract.ts'
import { handleRequest } from '../worker/src/router.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'
import { FakeServer } from './space-server-fake.ts'

// Only the shapes used in the two JSON request bodies. Fail on a new shape so it
// gets a generator, instead of silently leaving the new field out of every example.
type Schema = {
  type?: string | string[]
  properties?: Record<string, Schema | undefined>
  required?: string[]
  items?: Schema
  maxItems?: number
  anyOf?: Schema[]
  enum?: string[]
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

const rename = spec.paths['/api/account'].put
const write = spec.paths['/api/account/setlists/batch'].post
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
    if (body !== undefined) {
      const input = route.request?.body?.content?.['application/json']
      assert.ok(input && 'schema' in input && input.schema instanceof z.ZodType)
      input.schema.parse(body)
    }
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
    const status = response.status
    const declared = route.responses[status]
    assert.ok(
      declared && !('$ref' in declared),
      `${operationId} returned undeclared HTTP ${status}`
    )
    assert.equal(status, expected, operationId)
    if (!declared.content) {
      assert.equal(response.body, null)
      return { data: {}, headers: response.headers }
    }
    const output = declared.content['application/json']
    assert.ok(output && 'schema' in output && output.schema instanceof z.ZodType)
    assert.match(response.headers.get('Content-Type') ?? '', /^application\/json\b/)
    const data = (await response.json()) as Record<string, unknown>
    output.schema.parse(data)
    return { data, headers: response.headers }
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
          JWE_ENCRYPTION_KEY: 'test',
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
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 100),
    }
  )
})
