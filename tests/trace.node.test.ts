/**
 * The Worker's own span for a call that carries the page's `traceparent` (worker/src/trace.ts): that
 * it is a child of the page's span, what it records, and when it is not made.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { D1Statement } from '../worker/src/d1.ts'
import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'
import { writeSetlistBatch } from '../worker/src/setlist-batch.ts'
import type { TelemetryDeps } from '../worker/src/telemetry.ts'
import {
  annotateRequest,
  recordError,
  routeOf,
  tracedFetch,
  tracedStub,
  withWorkerSpan,
} from '../worker/src/trace.ts'
import { d1Db } from './d1-db.ts'

const ORIGIN = 'https://chordless.test'
const TRACE = 'a'.repeat(32)
const PARENT = 'b'.repeat(16)
const TRACEPARENT = `00-${TRACE}-${PARENT}-01`

function setup(env: Partial<Env> = {}, assets: () => Response = () => new Response('page')) {
  const sent: Record<string, any>[] = []
  const pending: Promise<unknown>[] = []
  const deps: TelemetryDeps = {
    async fetch(_url, init) {
      sent.push(JSON.parse(String(init.body)))
      return new Response('{}')
    },
  }
  const full = {
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret',
    SESSION_SIGNING_KEY: btoa('s'.repeat(32)),
    ASSETS: { fetch: async () => assets() },
    OTLP_ENDPOINT: 'https://api.eu1.honeycomb.test/v1/traces',
    OTLP_HEADERS: 'x-honeycomb-team=hcaik_test',
    CF_VERSION_METADATA: { id: 'version-1' },
    ...env,
  } satisfies Env
  const ctx = { waitUntil: (promise: Promise<unknown>) => void pending.push(promise) }
  const send = async (path: string, headers: Record<string, string> = {}, cf?: object) => {
    const request = new Request(`${ORIGIN}${path}`, { headers })
    if (cf) Object.defineProperty(request, 'cf', { value: cf })
    const response = await handleRequest(request, full, ctx, undefined, deps)
    await Promise.all(pending)
    return response
  }
  return { send, sent }
}

const theSpan = (batch: Record<string, any>) => batch.resourceSpans[0].scopeSpans[0].spans[0]
const attributes = (span: Record<string, any>) =>
  Object.fromEntries(
    span.attributes.map((a: any) => [
      a.key,
      a.value.stringValue ?? a.value.intValue ?? a.value.doubleValue ?? a.value.boolValue,
    ])
  )

test('a call with the page’s trace context gets a span that is a child of the page’s span', async () => {
  const { send, sent } = setup()
  await send('/api/v2/config', { traceparent: TRACEPARENT })
  assert.equal(sent.length, 1)
  const span = theSpan(sent[0])
  assert.equal(span.traceId, TRACE)
  assert.equal(span.parentSpanId, PARENT)
  assert.match(span.spanId, /^[0-9a-f]{16}$/)
  assert.notEqual(span.spanId, PARENT)
  assert.equal(span.name, 'GET /api/v2/config')
  assert.equal(span.kind, 2)
  assert.equal(span.status.code ?? 0, 0) // OTLP leaves the default (UNSET) out
  assert.ok(BigInt(span.endTimeUnixNano) >= BigInt(span.startTimeUnixNano))
  const resource = sent[0].resourceSpans[0].resource.attributes
  assert.deepEqual(resource[0], { key: 'service.name', value: { stringValue: 'chordless-worker' } })
  assert.deepEqual(resource[1], { key: 'service.version', value: { stringValue: 'version-1' } })
})

test('Hono owns one server span with the matched route and no query or credentials', async () => {
  const { send, sent } = setup()
  const response = await send(`/api/v2/shares/sh_${'a'.repeat(22)}?code=secret`, {
    traceparent: TRACEPARENT,
    authorization: 'Bearer secret',
  })
  assert.equal(response.status, 503)
  assert.equal(sent.length, 1)
  const scopes = sent[0].resourceSpans[0].scopeSpans
  assert.equal(scopes.length, 1)
  assert.equal(scopes[0].scope.name, '@hono/otel')
  assert.equal(scopes[0].spans.length, 1)
  const span = theSpan(sent[0])
  assert.equal(span.name, 'GET /api/v2/shares/:shareId')
  assert.equal(attributes(span)['http.route'], '/api/v2/shares/:shareId')
  assert.equal(attributes(span)['http.response.status_code'], 503)
  assert.equal(attributes(span)['chordless.outcome'], 'error')
  assert.equal(span.status.code, 2)
  assert.doesNotMatch(JSON.stringify(sent), /secret/)
})

test('it records the route, the status, the ray and what the runtime knows of where it came from', async () => {
  const { send, sent } = setup(
    {},
    () => new Response('page', { headers: { 'Content-Length': '4' } })
  )
  await send(
    '/files/3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    {
      traceparent: TRACEPARENT,
      'cf-ray': 'a51c89e75a0635ca-LHR',
      'user-agent': 'Browser/1',
      'Content-Length': '12',
    },
    {
      colo: 'LHR',
      asn: 20712,
      country: 'GB',
      continent: 'EU',
      regionCode: 'ENG',
      city: 'Bracknell',
      timezone: 'Europe/London',
      httpProtocol: 'HTTP/2',
    }
  )
  assert.deepEqual(attributes(theSpan(sent[0])), {
    'http.request.method': 'GET',
    'http.route': '/files/:id',
    'url.full': ORIGIN,
    'url.path': '/files/3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    'url.scheme': 'https',
    'http.request.body.size': 12,
    'http.response.status_code': 200,
    'http.response.body.size': 4,
    'server.address': 'chordless.test',
    'server.port': 443,
    'network.protocol.name': 'http',
    'network.protocol.version': '2',
    'user_agent.original': 'Browser/1',
    'cloudflare.ray_id': 'a51c89e75a0635ca',
    'cloudflare.colo': 'LHR',
    'cloudflare.asn': 20712,
    'geo.country.iso_code': 'GB',
    'geo.continent.code': 'EU',
    'geo.region.iso_code': 'ENG',
    'geo.locality.name': 'Bracknell',
    'chordless.geo.timezone': 'Europe/London',
    'cloudflare.script_version.id': 'version-1',
    // (the app that asked is from before it said what it knows: docs/FORWARD_COMPATIBILITY.md)
    'chordless.data.version': 0,
    'chordless.outcome': 'ok',
  })
})

test('a request that fails is an error on the span, and still fails the same way', async () => {
  const { send, sent } = setup({}, () => {
    throw new Error('boom')
  })
  // (it is thrown on to the runtime, as it was)
  await assert.rejects(send('/somewhere', { traceparent: TRACEPARENT }), /boom/)
  const span = theSpan(sent[0])
  assert.equal(span.status.code, 2)
  assert.equal(attributes(span)['chordless.outcome'], 'error')
})

test('no span without trace context, with an unsampled or broken one, or with nowhere to send it', async () => {
  const { send, sent } = setup()
  await send('/api/v2/config')
  await send('/api/v2/config', { traceparent: `00-${TRACE}-${PARENT}-00` })
  await send('/api/v2/config', { traceparent: 'garbage' })
  await send('/api/v2/config', { traceparent: `ff-${TRACE}-${PARENT}-01` })
  await send('/api/v2/config', { traceparent: `00-${'0'.repeat(32)}-${PARENT}-01` })
  assert.equal(sent.length, 0)

  const dropped = setup({ OTLP_HEADERS: undefined })
  const response = await dropped.send('/api/v2/config', { traceparent: TRACEPARENT })
  assert.equal(response.status, 200)
  assert.equal(dropped.sent.length, 0)
})

test('a sender over the limit gets its answer and no span', async () => {
  const { send, sent } = setup({ TELEMETRY: { limit: async () => ({ success: false }) } })
  const response = await send('/api/v2/config', { traceparent: TRACEPARENT })
  assert.equal(response.status, 200)
  assert.equal(sent.length, 0)
})

test('the route is the path with its ids replaced', () => {
  assert.equal(routeOf('/session/token'), '/session/token')
  assert.equal(
    routeOf('/api/spaces/3f2504e0-4f89-41d3-9a0c-0305e82c3301/files'),
    '/api/spaces/:id/files'
  )
  assert.equal(routeOf('/s/1aeCBhjc6e_wrRmSmlBhPaKDzMvYdZFXA'), '/s/:id')
})

/** Run `run` as a traced request, and what was sent for it: the spans of the one batch, by name */
async function traceCalls(
  run: (env: Env) => Promise<unknown>,
  env: Partial<Env> = {},
  tracestate = ''
) {
  const { sent, ...rest } = setup(env)
  const full = {
    OTLP_ENDPOINT: 'https://api.eu1.honeycomb.test/v1/traces',
    OTLP_HEADERS: 'x-honeycomb-team=hcaik_test',
    ...env,
  } as Env
  const pending: Promise<unknown>[] = []
  const deps: TelemetryDeps = {
    async fetch(_url, init) {
      sent.push(JSON.parse(String(init.body)))
      return new Response('{}')
    },
  }
  const request = new Request(`${ORIGIN}/api/v2/config`, {
    headers: { traceparent: TRACEPARENT, tracestate },
  })
  let thrown: unknown
  try {
    await withWorkerSpan(
      request,
      full,
      { waitUntil: p => void pending.push(p) },
      deps,
      async bindings => {
        await run(bindings)
        return new Response('ok')
      }
    )
  } catch (error) {
    thrown = error
  }
  await Promise.all(pending)
  const spans: Record<string, any>[] = sent.flatMap(batch =>
    batch.resourceSpans[0].scopeSpans.flatMap((scope: any) => scope.spans)
  )
  void rest
  return { spans, batches: sent.length, thrown }
}

test('the Hono span and its calls inherit only recognised sync context and a fixed timer weight', async () => {
  const { spans } = await traceCalls(
    async () => {
      await tracedFetch(async () => new Response('ok'))('https://example.test/')
    },
    {},
    'other=a,chordless=tick:incremental'
  )
  assert.equal(spans.length, 2)
  for (const span of spans) {
    const facts = attributes(span)
    assert.equal(facts.SampleRate, 10)
    assert.equal(facts['chordless.sync.trigger'], 'tick')
    assert.equal(facts['chordless.sync.operation'], 'Incremental sync')
  }
  for (const state of ['manual:full', 'tick:full:999', 'secret:full', 'tick:unknown']) {
    const { send, sent } = setup()
    await send('/api/compatibility', { traceparent: TRACEPARENT, tracestate: `chordless=${state}` })
    const facts = attributes(theSpan(sent[0]))
    assert.equal(facts.SampleRate, undefined)
    assert.equal(facts['chordless.sync.trigger'], state === 'manual:full' ? 'manual' : undefined)
    assert.equal(facts['chordless.sync.operation'], state === 'manual:full' ? 'Sync' : undefined)
  }
})

test('mixed setlist writes count outcomes on the server span without recording the changes', async () => {
  const results = [
    { status: 'ok', version: 1 },
    { status: 'conflict', current: 'private content' },
    { status: 'missing' },
    { status: 'invalid', error: 'private error' },
    { status: 'forbidden', error: 'private refusal' },
    { status: 'ok', version: 2 },
  ] as const
  const batch = () =>
    new Request(`${ORIGIN}/api/v2/account/setlists/batch`, {
      method: 'POST',
      body: JSON.stringify({ ops: results.map(() => ({ id: 'private id' })) }),
    })
  const { spans, thrown } = await traceCalls(async env => {
    let index = 0
    const response = await writeSetlistBatch(batch(), env, async () => results[index++])
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { results })
  })
  assert.equal(thrown, undefined)
  assert.equal(spans.length, 1)
  const facts = attributes(spans[0])
  assert.equal(facts['chordless.batch.total'], 6)
  assert.equal(facts['chordless.batch.ok'], 2)
  for (const status of ['conflict', 'missing', 'invalid', 'forbidden'])
    assert.equal(facts[`chordless.batch.${status}`], 1)
  assert.doesNotMatch(JSON.stringify(spans), /private/)
  const partial = await traceCalls(async env => {
    let first = true
    await writeSetlistBatch(batch(), env, async () => {
      if (!first) throw new Error('write failed')
      first = false
      return results[0]
    })
  })
  assert.ok(partial.thrown instanceof Error)
  assert.equal(attributes(partial.spans[0])['chordless.batch.ok'], 1)
  assert.equal(attributes(partial.spans[0])['chordless.batch.total'], 6)
})

test('a share lookup records its D1 call on the matched Hono span even on a miss', async () => {
  const { db } = d1Db()
  const { send, sent } = setup({
    DB: db,
    SONG_BUCKET: {
      get: async () => null,
      put: async () => undefined,
      list: async () => ({ objects: [] }),
      delete: async () => undefined,
    },
  })
  const response = await send(`/api/v2/shares/sh_${'a'.repeat(22)}`, { traceparent: TRACEPARENT })
  assert.equal(response.status, 404)
  const span = theSpan(sent[0])
  assert.equal(span.name, 'GET /api/v2/shares/:shareId')
  assert.equal(attributes(span)['chordless.d1.queries'], 1)
  assert.equal(attributes(span)['chordless.d1.rows_read'], undefined)
  assert.equal(attributes(span)['chordless.r2.gets'], undefined)
})

test('D1 calls share one request span and batches receive the original statements', async () => {
  const result = { results: [], meta: { changes: 1, rows_read: 3, rows_written: 1 } }
  const bound: D1Statement = {
    bind: () => bound,
    run: async () => result,
    all: async () => result,
    first: async () => null,
  }
  const raw = {
    ...bound,
    first: async () => {
      throw new Error('unavailable')
    },
  }
  const { spans, thrown } = await traceCalls(
    async ({ DB }) => {
      assert.ok(DB)
      const prepared = DB.prepare('private sql')
      const query = prepared.bind('private input')
      assert.equal(await query.first(), null)
      assert.equal(await query.all(), result)
      assert.equal(await query.run(), result)
      await DB.batch([prepared, query, raw])
      await assert.rejects(prepared.first(), /unavailable/)
    },
    {
      DB: {
        prepare: () => raw,
        async batch(statements) {
          assert.equal(statements[0], raw)
          assert.equal(statements[1], bound)
          assert.equal(statements[2], raw)
          return [result, result, { results: [], meta: { changes: 0 } }]
        },
      },
    }
  )
  assert.equal(thrown, undefined)
  assert.equal(spans.length, 1)
  const facts = attributes(spans[0])
  assert.equal(facts['chordless.d1.queries'], 7)
  assert.equal(facts['chordless.d1.rows_read'], 12)
  assert.equal(facts['chordless.d1.rows_written'], 4)
  assert.ok(facts['chordless.d1.duration_ms'] >= 0)
  assert.doesNotMatch(JSON.stringify(spans), /private/)
})

test('R2 totals use object sizes without consuming a stream or exporting keys', async () => {
  const object = {
    size: 17,
    text: async () => 'private content',
    arrayBuffer: async () => new ArrayBuffer(17),
    get body(): ReadableStream<Uint8Array> {
      throw new Error('read the stream')
    },
  }
  const { spans, thrown } = await traceCalls(
    async ({ SONG_BUCKET: bucket }) => {
      assert.ok(bucket)
      const [hit, miss] = await Promise.all([bucket.get('private key'), bucket.get('missing')])
      assert.equal(hit, object)
      assert.equal(miss, null)
      await bucket.put('private key', 'private bytes')
      await bucket.put('unknown', 'private bytes')
      await bucket.list({ prefix: 'private prefix' })
      await bucket.delete(['private key', 'missing'])
    },
    {
      SONG_BUCKET: {
        get: async key => (key === 'missing' ? null : object),
        put: async key => (key === 'unknown' ? undefined : { size: 13 }),
        list: async () => ({ objects: [] }),
        delete: async () => undefined,
      },
    }
  )
  assert.equal(thrown, undefined)
  assert.equal(spans.length, 1)
  const facts = attributes(spans[0])
  assert.equal(facts['chordless.r2.gets'], 2)
  assert.equal(facts['chordless.r2.puts'], 2)
  assert.equal(facts['chordless.r2.lists'], 1)
  assert.equal(facts['chordless.r2.deletes'], 1)
  assert.equal(facts['chordless.r2.bytes_read'], 17)
  assert.equal(facts['chordless.r2.bytes_written'], 13)
  assert.ok(facts['chordless.r2.duration_ms'] >= 0)
  assert.doesNotMatch(JSON.stringify(spans), /private/)
})

test('a call made while a request is traced is a span below ours, with no query and no body read', async () => {
  let bodyRead = false
  const body = new ReadableStream(
    {
      pull(controller) {
        bodyRead = true
        controller.close()
      },
    },
    { highWaterMark: 0 }
  )
  const { spans, batches } = await traceCalls(async () => {
    const fetcher = tracedFetch(async () => new Response(body, { status: 200 }))
    await fetcher('https://www.googleapis.com/drive/v3/files/abc?access_token=secret', {
      method: 'get',
    })
  })
  assert.equal(batches, 1)
  const [call, handle] = [
    spans.find(s => s.name === 'chordless.worker.fetch'),
    spans.find(s => s.name === 'GET /api/v2/config'),
  ]
  assert.equal(call?.parentSpanId, handle?.spanId)
  assert.equal(call?.traceId, TRACE)
  assert.equal(call?.kind, 3)
  assert.deepEqual(attributes(call as Record<string, any>), {
    'http.request.method': 'GET',
    'url.scheme': 'https',
    'server.address': 'www.googleapis.com',
    'server.port': 443,
    'url.path': '/drive/v3/files/abc',
    'http.response.status_code': 200,
  })
  assert.equal(bodyRead, false)
})

test('a call is an error when it is refused or does not answer, and a 404 is not', async () => {
  const { spans } = await traceCalls(async () => {
    await tracedFetch(async () => new Response('', { status: 404 }))(new URL('https://x.test/a'))
    await tracedFetch(async () => new Response('', { status: 503 }))(
      new Request('https://x.test/b', { method: 'post' })
    )
    await assert.rejects(
      tracedFetch(async () => {
        throw new Error('no route')
      })('https://x.test/c'),
      /no route/
    )
    // (what is thrown need not be an Error)
    await assert.rejects(
      tracedFetch(async () => {
        throw 'refused'
      })('https://x.test/d')
    )
  })
  const calls = spans.filter(s => s.name === 'chordless.worker.fetch')
  assert.deepEqual(
    calls.map(s => s.status.code ?? 0),
    [0, 2, 2, 2]
  )
  assert.equal(attributes(calls[1])['http.request.method'], 'POST')
  assert.deepEqual(
    calls.map(s => attributes(s)['error.type']),
    [undefined, '503', 'Error', '_OTHER']
  )
  assert.equal(calls[2].events[0].name, 'exception')
})

test('a Durable Object’s calls are spans below ours, answered or refused', async () => {
  const stub = {
    label: 'room',
    async info() {
      return 'info'
    },
    sync() {
      return 'now'
    },
    async refuse() {
      throw new Error('closed')
    },
    explode() {
      throw new Error('boom')
    },
  }
  const { spans } = await traceCalls(async () => {
    const room = tracedStub(stub, 'TeamSpace')
    assert.equal(room.label, 'room')
    assert.equal(await room.info(), 'info')
    assert.equal(room.sync(), 'now')
    await assert.rejects(room.refuse(), /closed/)
    assert.throws(() => room.explode(), /boom/)
    // (awaiting the stub itself is not a call)
    assert.equal(await (async () => room)(), room)
  })
  const calls = spans.filter(s => s.name === 'chordless.worker.do')
  assert.deepEqual(
    calls.map(s => attributes(s)['rpc.method']),
    ['info', 'sync', 'refuse', 'explode']
  )
  assert.equal(attributes(calls[0])['chordless.do.class'], 'TeamSpace')
  assert.deepEqual(
    calls.map(s => s.status.code ?? 0),
    [0, 0, 2, 2]
  )
})

test('no call is a span outside a traced request, and at most fifty are inside one', async () => {
  assert.equal(
    await tracedFetch(async () => new Response('plain'))('https://x.test/').then(r => r.text()),
    'plain'
  )
  assert.equal(tracedStub({ ping: () => 'pong' }, 'Room').ping(), 'pong')

  const { spans } = await traceCalls(async () => {
    const fetcher = tracedFetch(async () => new Response(''))
    for (let i = 0; i < 60; i++) await fetcher('https://x.test/')
  })
  assert.equal(spans.filter(s => s.name === 'chordless.worker.fetch').length, 50)
})

test('the calls of two requests at once are each below their own', async () => {
  const { spans } = await traceCalls(async () => {
    const fetcher = tracedFetch(async () => {
      await new Promise(resolve => setTimeout(resolve, 5))
      return new Response('')
    })
    await Promise.all([fetcher('https://x.test/1'), fetcher('https://x.test/2')])
  })
  const handle = spans.find(s => s.name === 'GET /api/v2/config')
  const calls = spans.filter(s => s.name === 'chordless.worker.fetch')
  assert.equal(calls.length, 2)
  for (const call of calls) assert.equal(call.parentSpanId, handle?.spanId)
})

test('the sizes of what is sent and what comes back are kept when they are known', async () => {
  const { spans } = await traceCalls(async () => {
    const answer = () => new Response('x'.repeat(7), { headers: { 'Content-Length': '7' } })
    const fetcher = tracedFetch(async () => answer())
    await fetcher('http://x.test:8080/a', { method: 'POST', body: 'héllo' })
    await fetcher('https://x.test/b', { method: 'PUT', body: new Uint8Array(3) })
    await fetcher('https://x.test/c', { method: 'PUT', body: new ArrayBuffer(5) })
    await fetcher('https://x.test/d', { method: 'PUT', body: new Blob(['abcd']) })
    await fetcher('https://x.test/e', { headers: { 'Content-Length': '9' } })
    await fetcher(new Request('https://x.test/f', { headers: { 'Content-Length': '11' } }))
    // (a stream, or a header that is no number, has no size: nothing is read to find out)
    await fetcher('https://x.test/g', { method: 'POST', body: new URLSearchParams({ a: '1' }) })
    await tracedFetch(async () => new Response('', { headers: { 'Content-Length': 'many' } }))(
      'https://x.test/h'
    )
  })
  const calls = spans.filter(s => s.name === 'chordless.worker.fetch')
  assert.deepEqual(
    calls.map(s => attributes(s)['http.request.body.size']),
    [6, 3, 5, 4, 9, 11, undefined, undefined]
  )
  assert.deepEqual(
    calls.map(s => attributes(s)['http.response.body.size']),
    [7, 7, 7, 7, 7, 7, 7, undefined]
  )
  assert.equal(attributes(calls[0])['server.port'], 8080)
  assert.equal(attributes(calls[0])['url.scheme'], 'http')
})

test('a request that fails, or ends in a server error, says what kind', async () => {
  const failing = setup({}, () => new Response('', { status: 502 }))
  await failing.send('/somewhere', { traceparent: TRACEPARENT })
  assert.equal(attributes(theSpan(failing.sent[0]))['error.type'], '502')

  const thrown = setup({}, () => {
    throw new TypeError('boom')
  })
  await assert.rejects(thrown.send('/somewhere', { traceparent: TRACEPARENT }))
  assert.equal(attributes(theSpan(thrown.sent[0]))['error.type'], 'TypeError')
})

test('the port is the scheme’s when the address names none', async () => {
  const { spans } = await traceCalls(async () => {
    await tracedFetch(async () => new Response(''))('http://x.test/plain')
  })
  const call = spans.find(s => s.name === 'chordless.worker.fetch')
  assert.equal(attributes(call as Record<string, any>)['server.port'], 80)
})

test('annotating inside a traced request adds to its span, and tracedFetch uses the global fetch by default', async () => {
  const annotated = setup({}, () => {
    annotateRequest({ 'chordless.anything': 'yes' })
    return new Response('page')
  })
  await annotated.send('/somewhere', { traceparent: TRACEPARENT })
  assert.equal(attributes(theSpan(annotated.sent[0]))['chordless.anything'], 'yes')

  const real = globalThis.fetch
  globalThis.fetch = (async () => new Response('ok')) as typeof fetch
  try {
    assert.equal(await (await tracedFetch()('http://x.test/plain')).text(), 'ok')
  } finally {
    globalThis.fetch = real
  }
})

test('annotating outside a traced request does nothing', () => {
  annotateRequest({ 'chordless.anything': 1 })
})

test('an error a handler caught and answered with a 500 is an exception on the span, with its cause', async () => {
  const caught = setup({}, () => {
    throw new Error('D1_ERROR: batch failed', {
      cause: new Error('SQLITE_CONSTRAINT: FOREIGN KEY'),
    })
  })
  const response = await caught.send('/s/abc', { traceparent: TRACEPARENT })
  assert.equal(response.status, 500)
  assert.deepEqual(await response.json(), {
    error: 'Internal server error',
    message: 'Internal server error',
  })
  const span = theSpan(caught.sent[0])
  const [event] = span.events
  assert.equal(event.name, 'exception')
  assert.match(JSON.stringify(event.attributes), /D1_ERROR: batch failed/)
  assert.equal(attributes(span)['chordless.error.cause'], 'SQLITE_CONSTRAINT: FOREIGN KEY')

  const thrown = setup({}, () => {
    throw new Error('boom')
  })
  await assert.rejects(thrown.send('/somewhere', { traceparent: TRACEPARENT }))
  assert.equal(theSpan(thrown.sent[0]).events[0].name, 'exception')
})

test('recordError copes with what is not an Error, a cause that is not one, no cause, and no traced request', async () => {
  recordError(new Error('outside a request'))

  const odd = setup({}, () => {
    recordError('just a string')
    recordError(new Error('has a text cause', { cause: 'plain text' }))
    recordError(new Error('has no cause'))
    return new Response('page')
  })
  await odd.send('/somewhere', { traceparent: TRACEPARENT })
  const span = theSpan(odd.sent[0])
  assert.equal(span.events.length, 3)
  assert.equal(attributes(span)['chordless.error.cause'], 'plain text')

  const thrown = setup({}, () => {
    throw 'a thrown string'
  })
  await assert.rejects(thrown.send('/somewhere', { traceparent: TRACEPARENT }))
  assert.equal(theSpan(thrown.sent[0]).events[0].name, 'exception')
})
