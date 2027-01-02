/** The daily run as one span of its own (worker/src/daily.ts, trace.ts `withJobSpan`): what it records, and that one failing does not stop the other */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runDaily } from '../worker/src/daily.ts'
import type { Env } from '../worker/src/env.ts'
import type { TelemetryDeps } from '../worker/src/telemetry.ts'
import { markFailed, withJobSpan } from '../worker/src/trace.ts'
import { contractRequest } from './contract-request.ts'
import { setup } from './library-activity-setup.ts'

const attributes = (span: Record<string, any>) =>
  Object.fromEntries(
    span.attributes.map((a: any) => [
      a.key,
      a.value.stringValue ?? a.value.intValue ?? a.value.boolValue,
    ])
  )

function traced() {
  const sent: Record<string, any>[] = []
  const deps: TelemetryDeps = {
    async fetch(_url, init) {
      sent.push(JSON.parse(String(init.body)))
      return new Response('{}')
    },
  }
  const spans = () => sent.flatMap(batch => batch.resourceSpans[0].scopeSpans[0].spans)
  const trace = {
    OTLP_ENDPOINT: 'https://api.eu1.honeycomb.test/v1/traces',
    OTLP_HEADERS: 'x-honeycomb-team=hcaik_test',
    CF_VERSION_METADATA: { id: 'version-1' },
  }
  return { deps, spans, trace }
}

test('the daily run is a span of its own, with how many summaries were sent and failed', async () => {
  const { deps, spans, trace } = traced()
  const harness = setup()
  const { env, put, meta, sql, call } = harness
  Object.assign(env, trace)
  const sent: unknown[] = []
  env.EMAIL = {
    async send(message) {
      sent.push(message)
      return { messageId: 'm' }
    },
  }
  sql.exec(
    "INSERT INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at) VALUES ('google', 'g', 'admin', 'admin@example.com', 'x', 'x')"
  )
  sql.exec("INSERT INTO account_emails VALUES ('admin@example.com', 'admin', 'x')")
  await put('writer', 's1', null, meta, 'one')
  await call(contractRequest, 'admin', 'PUT', '/api/v2/churches/church/activity/digest', {
    enabled: true,
  })
  await put('writer', 's1', 1, meta, 'two')
  await runDaily(env as Env, deps)
  assert.equal(sent.length, 1)
  const [span] = spans()
  assert.equal(span.name, 'chordless.worker.daily')
  assert.equal(span.kind, 1)
  assert.equal(span.parentSpanId, undefined)
  assert.equal(span.status.code ?? 0, 0) // OTLP leaves the default (UNSET) out
  assert.deepEqual(attributes(span), {
    'chordless.job': 'daily',
    'cloudflare.script_version.id': 'version-1',
    'chordless.shares.removed': 0,
    'chordless.invites.blanked': 0,
    'chordless.imports.expired': 0,
    'chordless.imports.orphans': 0,
    'chordless.digest.sent': 1,
    'chordless.digest.failed': 0,
  })
})

test('a failing half is on the span as an error, the other half still runs, and the run fails', async () => {
  const { deps, spans, trace } = traced()
  const { env, sql } = setup()
  Object.assign(env, trace)
  // (the shares cleanup fails; no summaries are due)
  sql.exec('DROP TABLE shares')
  await assert.rejects(runDaily(env as Env, deps))
  const [span] = spans()
  assert.deepEqual(span.status, { code: 2 })
  assert.ok(span.events.some((event: any) => event.name === 'exception'))
  assert.equal(attributes(span)['chordless.digest.sent'], 0)
})

test('the sweep of songs waiting to be imported failing does not stop the summaries, and fails the run', async () => {
  const { deps, spans, trace } = traced()
  const { env, sql } = setup()
  Object.assign(env, trace)
  sql.exec('DROP TABLE account_song_imports')
  await assert.rejects(runDaily(env as Env, deps), /account_song_imports/)
  const [span] = spans()
  assert.deepEqual(span.status, { code: 2 })
  assert.equal(attributes(span)['chordless.shares.removed'], 0)
  assert.equal(attributes(span)['chordless.digest.sent'], 0)
})

test('the summaries failing as a whole is on the span too', async () => {
  const { deps, spans, trace } = traced()
  const { env } = setup()
  Object.assign(env, trace)
  const real = env.DB
  env.DB = {
    prepare: (text: string) => {
      if (text.includes('FROM church_members m JOIN churches')) throw new Error('D1 is down')
      return (real as NonNullable<typeof real>).prepare(text)
    },
    batch: statements => (real as NonNullable<typeof real>).batch(statements),
  }
  await assert.rejects(runDaily(env as Env, deps), /D1 is down/)
  const [span] = spans()
  assert.deepEqual(span.status, { code: 2 })
  assert.equal(attributes(span)['chordless.shares.removed'], 0)
})

test('with no place to send a trace, the work is done and nothing is traced', async () => {
  const { deps, spans } = traced()
  const { env } = setup()
  await runDaily(env as Env, deps)
  assert.equal(spans().length, 0)
  assert.equal(await withJobSpan(env as Env, deps, 'x', async () => 7), 7)
  // (and no database: only the summaries are tried, and there are none)
  await runDaily({ ...env, DB: undefined } as Env, deps)
})

test('a job that throws something that is not an Error is recorded as one, and sent before it is thrown again', async () => {
  const { deps, spans, trace } = traced()
  const { env } = setup()
  Object.assign(env, trace)
  await assert.rejects(
    withJobSpan(env as Env, deps, 'odd', async () => {
      throw 'plain words'
    }),
    error => error === 'plain words'
  )
  const [span] = spans()
  assert.equal(span.name, 'chordless.worker.odd')
  assert.deepEqual(span.status, { code: 2 })
  assert.equal(attributes(span.events[0])['exception.message'], 'plain words')
})

test('the old invitations’ addresses failing to be taken out is on the span, and the summaries are still made', async () => {
  const { deps, spans, trace } = traced()
  const { env } = setup()
  Object.assign(env, trace)
  const real = env.DB
  env.DB = {
    prepare: (text: string) => {
      if (text.includes('json_remove')) throw new Error('D1 is down')
      return (real as NonNullable<typeof real>).prepare(text)
    },
    batch: statements => (real as NonNullable<typeof real>).batch(statements),
  }
  await assert.rejects(runDaily(env as Env, deps), /D1 is down/)
  const [span] = spans()
  assert.deepEqual(span.status, { code: 2 })
  // (the summaries were still tried: the count is there)
  assert.equal(attributes(span)['chordless.digest.sent'], 0)
})

test('a job marked failed without throwing is sent as an error, and goes on; outside a job, marking does nothing', async () => {
  const { deps, spans, trace } = traced()
  const { env } = setup()
  Object.assign(env, trace)
  markFailed('outside')
  assert.equal(
    await withJobSpan(env as Env, deps, 'email', async () => {
      markFailed('reply-refused')
      return 'taken'
    }),
    'taken'
  )
  const [span] = spans()
  assert.equal(span.name, 'chordless.worker.email')
  assert.equal(span.status.code, 2)
  assert.equal(attributes(span)['error.type'], 'reply-refused')
})
