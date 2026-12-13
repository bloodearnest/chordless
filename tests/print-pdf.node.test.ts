import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Env } from '../worker/src/env.ts'
import { handlePrintPdf, type PrintPayload, printPayload } from '../worker/src/print-pdf.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'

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
    handlePrintPdf(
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
