import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { internalRoutes, routeApi } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import { type PrintPayload, printPayload, type RenderPdf } from '../worker/src/print-pdf.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { withWorkerSpan } from '../worker/src/trace.ts'
import { checkAnswer, checkInput } from './api-contract.ts'
import { d1Db } from './d1-db.ts'
import { fillJson } from './json-size.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

const song = (title: string, extra: Record<string, unknown> = {}) => ({
  songIndex: 0,
  title,
  parsed: { metadata: { title }, sections: [{ label: 'Verse', lines: [] }] },
  sheet: { melody: 'a lead sheet' },
  cues: { measures: [] },
  ...extra,
})
const body = (set: Record<string, unknown> = {}) => ({
  mode: 'everything',
  blackAndWhite: false,
  setlistName: 'Sunday',
  display: { nashville: false },
  songs: [song('One'), song('Two', { songIndex: 1 })],
  ...set,
})

const path = '/api/print/pdf'

async function printRequest(request: Request, env: Env, renderPdf: RenderPdf) {
  const response = await routeApi(request, { ...env, renderPdf }, path)
  assert.ok(response)
  if (request.method === 'POST') {
    const operation = internalRoutes.find(route => route.method === 'post' && route.path === path)
    assert.ok(operation)
    await checkAnswer(operation, response)
  }
  return response
}

function world(env: Partial<Env> = {}) {
  const { db } = d1Db()
  const full = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    JWE_ENCRYPTION_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
    BROWSER: {},
    ...env,
  } satisfies Env
  const rendered: { origin: string; payload: PrintPayload }[] = []
  const send = async (
    sent: unknown,
    {
      signedIn = true,
      method = 'POST',
      render,
      headers = {},
    }: {
      signedIn?: boolean
      method?: string
      render?: () => Promise<Uint8Array>
      headers?: Record<string, string>
    } = {}
  ) =>
    printRequest(
      new Request('https://chordless.app/api/print/pdf', {
        method,
        headers: {
          ...(signedIn
            ? {
                Authorization: `Bearer ${await signAccessToken({ accountId: 'ann', sessionId: 's', email: 'ann@example.com' }, full)}`,
              }
            : {}),
          ...headers,
        },
        ...(method === 'POST'
          ? { body: typeof sent === 'string' ? sent : JSON.stringify(sent) }
          : {}),
      }),
      full,
      async (_env, origin, payload) => {
        rendered.push({ origin, payload })
        return render ? render() : new TextEncoder().encode('%PDF-1.4 a setlist')
      }
    )
  return { send, rendered }
}

test('a signed-in person gets a PDF of what they sent, drawn at the app’s own address', async () => {
  const { send, rendered } = world()
  const answer = await send(body())
  assert.equal(answer.status, 200)
  assert.equal(answer.headers.get('Content-Type'), 'application/pdf')
  assert.equal(answer.headers.get('Cache-Control'), 'private, no-store')
  assert.equal(await answer.text(), '%PDF-1.4 a setlist')
  assert.equal(rendered.length, 1)
  assert.equal(rendered[0].origin, 'https://chordless.app')
  assert.equal(rendered[0].payload.songs.length, 2)
  assert.equal(rendered[0].payload.setlistName, 'Sunday')
})

test('the Worker draws charts only: a lead sheet, and the notes a chart takes from one, are dropped', async () => {
  const { send, rendered } = world()
  await send(body())
  for (const drawn of rendered[0].payload.songs) {
    assert.equal(drawn.sheet, null)
    assert.equal(drawn.cues, null)
  }
})

test('the bars a part is drawn in are kept, with no lead sheet and no notes from one, and what is not bars is not', async () => {
  const bars = { bars: [{ measure: 0, chords: [] }], matched: 1, total: 1 }
  const cues = {
    melody: { measures: new Array(5000).fill('a whole score') },
    key: 'G',
    measures: [[0, 1], null],
    placements: [bars, null, 'not bars', { bars: 'not a list' }],
  }
  const { send, rendered } = world()
  await send(body({ songs: [song('One', { cues })] }))
  const [drawn] = rendered[0].payload.songs
  assert.deepEqual(drawn.cues, {
    melody: { title: null, notice: [], measures: [] },
    key: 'G',
    measures: [],
    placements: [bars, null, null, null],
  })
  // (and no key of a kind that is not a name, or cues of another shape, is none)
  const odd = world()
  await odd.send(body({ songs: [song('One', { cues: { placements: [], key: 5 } })] }))
  assert.equal((odd.rendered[0].payload.songs[0].cues as { key: string }).key, '')
})

test('it is for signed-in people only, and only POST, and only where there is a browser', async () => {
  assert.equal((await world().send(body(), { signedIn: false })).status, 401)
  assert.equal((await world().send(body(), { method: 'GET' })).status, 405)
  assert.equal((await world({ BROWSER: undefined }).send(body())).status, 503)
  assert.equal((await world({ DB: undefined }).send(body())).status, 503)
})

test('a body that is not a setlist to print is a 400, and nothing is drawn', async () => {
  const { send, rendered } = world()
  for (const bad of [
    'not json',
    '[1]',
    body({ mode: 'sideways' }),
    body({ songs: [] }),
    body({ songs: 'many' }),
    body({ songs: Array.from({ length: 61 }, (_, i) => song(`S${i}`)) }),
    body({ songs: [{ title: 'No chart' }] }),
    body({ songs: [song('Bad', { parsed: { sections: 'none' } })] }),
  ]) {
    assert.equal((await send(bad)).status, 400, JSON.stringify(bad).slice(0, 60))
  }
  assert.equal(rendered.length, 0)
})

test('printing caps the incoming UTF-8 bytes even without an accurate Content-Length', async () => {
  const { send, rendered } = world()
  const job = (text: string) => body({ songs: [song('One', { notes: text })] })
  const json = JSON.stringify(job(fillJson(4_000_000, job)))
  assert.equal((await send(json)).status, 200)
  // Trailing whitespace counts even though parsing JSON would discard it.
  const over = `${json} `
  assert.equal((await send(over)).status, 413)
  assert.equal((await send(over, { headers: { 'Content-Length': '1' } })).status, 413)
  assert.equal(rendered.length, 1)
})

test('the printed name keeps a whole Unicode character at the 200th position', async () => {
  const { send, rendered } = world()
  const name = `${'a'.repeat(199)}🎵`
  assert.equal((await send(body({ setlistName: `${name}x` }))).status, 200)
  assert.equal(rendered[0].payload.setlistName, name)
})

test('too much is refused, and the options are taken as they are, with a name cut to a line', async () => {
  const { send, rendered } = world()
  assert.equal((await send(body({ setlistName: 'x'.repeat(5_000_000) }))).status, 413)
  assert.equal(rendered.length, 0)
  await send(body({ blackAndWhite: 'yes', setlistName: 'y'.repeat(500), display: 'no' }))
  assert.equal(rendered[0].payload.blackAndWhite, false)
  assert.equal(rendered[0].payload.setlistName.length, 200)
  assert.deepEqual(rendered[0].payload.display, {})
  await send(body({ blackAndWhite: true, mode: 'as-set' }))
  assert.equal(rendered[1].payload.blackAndWhite, true)
  assert.equal(rendered[1].payload.mode, 'as-set')
})

test('a limit that says no is a 429, and one that cannot be asked allows it', async () => {
  const asked: string[] = []
  const limited = world({
    PRINT_PDF: {
      async limit({ key }: { key: string }) {
        asked.push(key)
        return { success: false }
      },
    },
  })
  assert.equal((await limited.send(body())).status, 429)
  assert.equal(limited.rendered.length, 0)
  assert.equal(asked.length, 1)
  const broken = world({
    PRINT_PDF: {
      async limit() {
        throw new Error('down')
      },
    },
  })
  assert.equal((await broken.send(body())).status, 200)
})

test('a browser that fails is a 502 the person can try again, not the Worker’s own error', async () => {
  const { send } = world()
  const answer = await send(body(), {
    render: async () => {
      throw new Error('browser fell over')
    },
  })
  assert.equal(answer.status, 502)
  assert.match(((await answer.json()) as { error: string }).error, /try again/)
})

test('printPayload says which song is not a chart', () => {
  assert.throws(
    () => printPayload(body({ songs: [song('Fine'), { title: 'No chart' }] })),
    /Song 2/
  )
})

test('a body that says it is too big is refused before it is read, and a setlist with no name has none', async () => {
  const { send, rendered } = world()
  assert.equal((await send(body(), { headers: { 'Content-Length': '9000000' } })).status, 413)
  assert.equal(rendered.length, 0)
  await send(body({ setlistName: undefined }))
  assert.equal(rendered[0].payload.setlistName, '')
})

test('a browser that fails with something that is not an Error is still a 502', async () => {
  const { send } = world()
  const answer = await send(body(), {
    render: async () => {
      throw 'plain text'
    },
  })
  assert.equal(answer.status, 502)
})

/** The request's span, as the Worker sends it for the PDF route, whatever the stand-in browser does */
async function spanOf(render: RenderPdf) {
  const { db } = d1Db()
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    JWE_ENCRYPTION_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
    BROWSER: {},
    OTLP_ENDPOINT: 'https://api.eu1.honeycomb.test/v1/traces',
    OTLP_HEADERS: 'x-honeycomb-team=hcaik_test',
  } satisfies Env
  const sent: Record<string, any>[] = []
  const pending: Promise<unknown>[] = []
  const json = JSON.stringify(body({ setlistName: '日曜日' }))
  const request = new Request('https://chordless.app/api/print/pdf', {
    method: 'POST',
    headers: {
      traceparent: `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01`,
      Authorization: `Bearer ${await signAccessToken({ accountId: 'ann', sessionId: 's', email: 'ann@example.com' }, env)}`,
    },
    body: json,
  })
  const answer = await withWorkerSpan(
    request,
    env,
    { waitUntil: (promise: Promise<unknown>) => void pending.push(promise) },
    {
      async fetch(_url, init) {
        sent.push(JSON.parse(String(init.body)))
        return new Response('{}')
      },
    },
    () => printRequest(request, env, render)
  )
  await Promise.all(pending)
  const span = sent[0].resourceSpans[0].scopeSpans[0].spans[0]
  const attributes = Object.fromEntries(
    span.attributes.map((a: any) => [
      a.key,
      a.value.stringValue ?? a.value.intValue ?? a.value.doubleValue ?? a.value.boolValue,
    ])
  )
  assert.equal(attributes['chordless.print.bytes'], Buffer.byteLength(json))
  return { answer, span, attributes }
}

test('the span says how long each step of the browser took, and what came of it', async () => {
  const { answer, attributes } = await spanOf(async (_env, _origin, _payload, progress) => {
    for (const phase of ['launch', 'load', 'draw', 'print'] as const) {
      progress.phase(phase)
      await new Promise(done => setTimeout(done, 3))
    }
    return new TextEncoder().encode('%PDF-1.4 a setlist')
  })
  assert.equal(answer.status, 200)
  assert.equal(attributes['chordless.print.songs'], 2)
  assert.equal(attributes['chordless.print.mode'], 'everything')
  assert.equal(attributes['chordless.print.black_and_white'], 0)
  assert.equal(attributes['chordless.print.landscape'], 0)
  assert.equal(attributes['chordless.print.columns'], 1)
  assert.equal(attributes['chordless.print.pdf_bytes'], 18)
  for (const step of ['launch', 'load', 'draw', 'print'])
    assert.ok(Number(attributes[`chordless.print.${step}_ms`]) >= 2, `${step} took time`)
  assert.equal(attributes['chordless.print.failed_in'], undefined)
})

test('a failed PDF’s span says the step it was in, the page’s error, and carries the exception', async () => {
  const { answer, span, attributes } = await spanOf(async (_env, _origin, _payload, progress) => {
    progress.phase('launch')
    progress.phase('load')
    progress.phase('draw')
    progress.pageError('x'.repeat(500))
    progress.pageError('a second error is not kept')
    throw new Error('renderPrint is not a function')
  })
  assert.equal(answer.status, 502)
  assert.equal(attributes['chordless.print.failed_in'], 'draw')
  assert.equal(String(attributes['chordless.print.page_error']).length, 300)
  // (a 5xx is a failed span: the Worker's own span says so)
  assert.equal(attributes['error.type'], '502')
  assert.equal(span.status.code, 2)
  assert.ok(span.events.some((event: any) => event.name === 'exception'))
  assert.equal(attributes['chordless.print.pdf_bytes'], undefined)
})

test('a render that fails before it began says it was at the start', async () => {
  const { attributes } = await spanOf(async () => {
    throw new Error('no browser')
  })
  assert.equal(attributes['chordless.print.failed_in'], 'start')
})

test('the layout is taken as it is: landscape, and one or two columns, and one where it says nothing', async () => {
  const { send, rendered } = world()
  await send(body({ landscape: true, columns: 2 }))
  assert.deepEqual([rendered[0].payload.landscape, rendered[0].payload.columns], [true, 2])
  // (a body from before there was a layout, or one that is not one: portrait, in one column, as it was)
  await send(body())
  assert.deepEqual([rendered[1].payload.landscape, rendered[1].payload.columns], [false, 1])
  // (landscape is two columns, as in the dialog: it has no one)
  await send(body({ landscape: true, columns: 1 }))
  assert.deepEqual([rendered[2].payload.landscape, rendered[2].payload.columns], [true, 2])
  await send(body({ landscape: 'yes', columns: 7 }))
  assert.deepEqual([rendered[3].payload.landscape, rendered[3].payload.columns], [false, 1])
})

test('a stalled browser reaches the PDF deadline and returns a retryable failure', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { send } = world()
  const answer = await send(body(), {
    render: () => {
      // Let the handler arm its deadline before advancing the clock.
      queueMicrotask(() => t.mock.timers.tick(45_000))
      return new Promise<Uint8Array>(() => {})
    },
  })
  assert.equal(answer.status, 502)
  assert.match(await answer.text(), /try again/)
})

test('generated print jobs respect chart limits, layout and score removal', async () => {
  const { send, rendered } = world()
  const operation = internalRoutes.find(route => route.method === 'post' && route.path === path)
  assert.ok(operation)
  await fc.assert(
    fc.asyncProperty(
      fc.record({
        mode: fc.constantFrom('everything', 'as-set'),
        columns: fc.option(fc.constantFrom(1, 2), { nil: undefined }),
        landscape: fc.option(fc.boolean(), { nil: undefined }),
        blackAndWhite: fc.option(fc.boolean(), { nil: undefined }),
        setlistName: fc.oneof(
          fc.string(),
          fc.string({ unit: 'binary', minLength: 199, maxLength: 205 })
        ),
      }),
      fc.oneof(fc.constantFrom(0, 1, 60, 61), fc.integer({ min: 1, max: 60 })),
      fc.string(),
      async (options, count, title) => {
        const bars = { bars: [{ measure: 0, chords: [] }] }
        const cues = { measures: ['notes'], placements: [bars, null] }
        const songs = Array.from({ length: count }, (_, songIndex) =>
          song(title, { songIndex, cues })
        )
        const job = { ...options, songs }
        rendered.length = 0
        const response = await send(job)
        if (count === 0 || count > 60) {
          assert.throws(() => checkInput(operation, job))
          assert.equal(response.status, 400)
          assert.equal(rendered.length, 0)
          return
        }
        checkInput(operation, job)
        assert.equal(response.status, 200)
        assert.equal(rendered.length, 1)
        const { payload } = rendered[0]
        assert.equal(payload.columns, options.landscape ? 2 : (options.columns ?? 1))
        assert.equal(payload.mode, options.mode)
        assert.equal(payload.blackAndWhite, options.blackAndWhite ?? false)
        assert.equal(payload.landscape, options.landscape ?? false)
        assert.equal(payload.setlistName, Array.from(options.setlistName).slice(0, 200).join(''))
        assert.deepEqual(
          payload.songs,
          songs.map(chart => ({
            ...chart,
            sheet: null,
            cues: {
              melody: { title: null, notice: [], measures: [] },
              key: '',
              measures: [],
              placements: [bars, null],
            },
          }))
        )
      }
    ),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261222),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 40),
    }
  )
})
