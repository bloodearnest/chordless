/**
 * The whole Cloudflare Worker, running in workerd as it is deployed (wrangler.toml), through
 * Wrangler's test harness: static files, the SPA fallback, that the routes are wired up and the
 * dev pages are hidden, and the email handler. The logic of the routes is tested in Node on its own
 * (worker-router.node.test.ts, worker-session.node.test.ts), so this checks the wiring.
 *
 * The secrets are made up here (shaped as real ones are), so no .dev.vars is needed.
 */

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createTestHarness } from 'wrangler'
import type { Env } from '../worker/src/env.ts'
import { email } from './make-email.ts'

const secrets = {
  // (shaped as the real ones are: the Worker checks them as it starts, worker/src/config.ts)
  GOOGLE_CLIENT_ID: '123456789-testclient.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'GOCSPX-test-client-secret',
  JWE_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
  SESSION_SIGNING_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
}

const worker = createTestHarness({ workers: [{ configPath: 'wrangler.toml', secrets }] })

before(async () => {
  await worker.listen()
})

after(async () => {
  await worker.close()
})

test('serves root as HTML', async () => {
  const resp = await worker.fetch('/')
  assert.equal(resp.status, 200)
  assert.ok(
    resp.headers.get('content-type')?.includes('text/html'),
    'content-type should be text/html'
  )
})

test('serves static CSS', async () => {
  const resp = await worker.fetch('/css/style.css')
  assert.equal(resp.status, 200)
  assert.ok(resp.headers.get('content-type')?.includes('text/css'))
})

test('serves source files as files, not the app shell', async () => {
  // (The source is TypeScript, which Vite compiles: wrangler serves the directory as it is)
  const resp = await worker.fetch('/js/db.ts')
  assert.equal(resp.status, 200)
  assert.ok(!resp.headers.get('content-type')?.includes('text/html'))
  assert.ok((await resp.text()).includes('export'))
})

test('SPA fallback: unknown path returns HTML, not 404', async () => {
  // Validates not_found_handling = "single-page-application" in wrangler.toml
  const resp = await worker.fetch('/setlist/some-uuid')
  assert.equal(resp.status, 200)
  assert.ok(resp.headers.get('content-type')?.includes('text/html'))
})

test('worker API: /oauth/callback route exists', async () => {
  // Empty payload → 400 (missing fields), not 404 (unrouted)
  const resp = await worker.fetch('/oauth/callback', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.notEqual(
    resp.status,
    404,
    '/oauth/callback should be handled by the worker, not fall through to assets'
  )
  assert.equal(resp.status, 400, `expected 400 for missing fields, got ${resp.status}`)
})

test('church and team APIs reach the Worker before the app shell', async () => {
  for (const [method, path] of [
    ['GET', '/api/churches'],
    ['POST', '/api/churches'],
    ['GET', '/api/churches/example/teams'],
    ['POST', '/api/church-invites/join'],
    ['GET', '/api/teams/example/data'],
    ['POST', '/api/teams/example/batch'],
    ['GET', '/api/teams/example/library/songs'],
  ]) {
    const response = await worker.fetch(path, {
      method,
      ...(method === 'POST' ? { body: '{}' } : {}),
    })
    assert.equal(response.status, 401, path)
    assert.ok(response.headers.get('content-type')?.includes('application/json'), path)
  }
})

test('worker API: /session/token route exists', async () => {
  const resp = await worker.fetch('/session/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.notEqual(resp.status, 404)
  assert.equal(resp.status, 400, `expected 400 for missing fields, got ${resp.status}`)
})

test('worker source is not served as JavaScript', async () => {
  // Only src/ is served; anything outside it falls through to the SPA fallback (text/html)
  const resp = await worker.fetch('/worker/src/index.ts')
  const ct = resp.headers.get('content-type') ?? ''
  assert.ok(
    ct.includes('text/html'),
    `worker source should not be served — got content-type: ${ct} (check [assets] directory)`
  )
})

test('the API sends no CORS headers', async () => {
  const resp = await worker.fetch('/session/token', { method: 'POST', body: '{}' })
  assert.equal(resp.headers.get('access-control-allow-origin'), null)
})

test('the API refuses cross-origin requests', async () => {
  for (const headers of [
    { Origin: 'https://evil.example' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
  ]) {
    const resp = await worker.fetch('/oauth/callback', { method: 'POST', body: '{}', headers })
    assert.equal(resp.status, 403, JSON.stringify(headers))
  }
})

test('the API accepts same-origin requests', async () => {
  const resp = await worker.fetch('/oauth/callback', {
    method: 'POST',
    body: '{}',
    headers: { 'Sec-Fetch-Site': 'same-origin' },
  })
  assert.equal(resp.status, 400, 'reaches the handler (missing code)')
})

test('repo root files are not served', async () => {
  for (const path of ['/wrangler.toml', '/package.json', '/CLAUDE.md']) {
    const resp = await worker.fetch(path)
    const ct = resp.headers.get('content-type') ?? ''
    assert.ok(ct.includes('text/html'), `${path} should not be served — got content-type: ${ct}`)
  }
})

test('dev pages are not served without DEV_PAGES (production)', async () => {
  for (const path of ['/dev', '/dev/', '/dev/index.html', '/dev/components.html']) {
    const resp = await worker.fetch(path, { redirect: 'manual' })
    assert.equal(resp.status, 404, `${path} should be 404 in production, got ${resp.status}`)
  }
})

test('dev pages are served in the dev environment (npm run dev)', async () => {
  const dev = createTestHarness({ workers: [{ configPath: 'wrangler.toml', env: 'dev', secrets }] })
  try {
    await dev.listen()
    const resp = await dev.fetch('/dev/components.html')
    assert.equal(resp.status, 200)
    assert.match(await resp.text(), /<title>Components Test - Chordless<\/title>/)
  } finally {
    await dev.close()
  }
})

test('a share link is the app with a preview, and not for indexing', async () => {
  const resp = await worker.fetch('/s/abcdefghijklmnop1234')
  assert.equal(resp.status, 200)
  assert.ok(resp.headers.get('content-type')?.includes('text/html'))
  assert.equal(resp.headers.get('x-robots-tag'), 'noindex, nofollow')
  const html = await resp.text()
  assert.ok(html.includes('property="og:title" content="A setlist shared with you"'))
  assert.ok(html.includes('id="view-outlet"'), 'it is still the app shell')
})

/** The migrations in migrations/, applied once to the harness's local D1 (each statement ends at its `;`, a trigger at its `END;`) */
let migrated: Promise<unknown> | undefined
const migrate = async (db: NonNullable<Env['DB']>) => {
  const dir = new URL('../migrations/', import.meta.url)
  for (const file of readdirSync(dir).sort()) {
    const statements: string[] = []
    let open = ''
    for (const piece of readFileSync(new URL(file, dir), 'utf8')
      .split('\n')
      .filter(line => !line.trim().startsWith('--'))
      .join('\n')
      .split(';')) {
      // (a trigger's body has `;` inside it: it ends at its `END`)
      open = open ? `${open};${piece}` : piece
      const text = open.trim()
      if (/^CREATE\s+TRIGGER\b/i.test(text) && !/\bEND$/i.test(text)) continue
      if (text) statements.push(text)
      open = ''
    }
    await db.batch(statements.map(statement => db.prepare(statement)))
  }
}

/** The harness's local D1, with the migrations applied */
async function migratedDb() {
  const env = await worker.getWorker<Env>().getEnv()
  assert.ok(env.DB, 'wrangler.toml binds DB')
  migrated ??= migrate(env.DB)
  await migrated
  return env.DB
}

/** Cloudflare's results, first in the message as Email Routing puts them */
const PASSED = 'Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=pass\r\n'

/** How many emails have been sent: each has a Message-ID of its own, as a real mail server gives (the same one is held once) */
let sent = 0

/** An email to the import address, with the Message-ID the runtime wants, as a real mail server gives */
const emailTo = async (
  subject: string,
  list: string[],
  vouched = true,
  messageId = `<test-${++sent}@example.com>`
) => {
  await migratedDb()
  return worker.getWorker().email({
    from: 'sender@example.com',
    to: 'import@chordless.test',
    raw: new Response(
      Buffer.concat([
        Buffer.from(`${vouched ? PASSED : ''}Message-ID: ${messageId}\r\n`),
        email(subject, list),
      ])
    ).body as ReadableStream<Uint8Array>,
  })
}

/** The readable (text/plain) part of a reply message */
function plainTextOf(raw: string) {
  const encoded = raw.match(
    /Content-Type: text\/plain[^\r\n]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([^-]*)/
  )?.[1]
  assert.ok(encoded, raw)
  return Buffer.from(encoded.replace(/\s+/g, ''), 'base64').toString('utf8')
}

test('an email to the import address is held for its sender in the real runtime, and answered', async () => {
  const result = await emailTo('Sunday 25th October', ['1. Alpha Song in G'])

  assert.equal(result.outcome, 'ok')
  assert.equal(result.replies.length, 1)
  const reply = result.replies[0]
  assert.equal(reply.sender, 'import@chordless.test')
  assert.match(reply.raw, /^To: sender@example\.com\r?$/m)
  assert.match(reply.raw, /^Subject: Re: Sunday 25th October\r?$/m)
  assert.match(reply.raw, /^In-Reply-To: <test-\d+@example\.com>\r?$/m)

  // The readable version holds the setlist and where it waits
  const text = plainTextOf(reply.raw)
  assert.match(text, /Alpha Song \(G\)/)
  assert.match(text, /^https:\/\/chordless\.app\/import-setlist$/m)
  // Held for the address in its From:, in D1
  const held = await (await migratedDb())
    .prepare('SELECT sender_email FROM email_imports')
    .all<{ sender_email: string }>()
  assert.ok(held.results.some(row => row.sender_email === 'one@example.com'))
})

test('the same email delivered again is taken, and not held or answered again', async () => {
  const first = await emailTo(
    'Sunday 1st November',
    ['1. Alpha Song in G'],
    true,
    '<again@example.com>'
  )
  const again = await emailTo(
    'Sunday 1st November',
    ['1. Alpha Song in G'],
    true,
    '<again@example.com>'
  )
  assert.equal(first.outcome, 'ok')
  assert.equal(first.replies.length, 1)
  assert.equal(again.outcome, 'ok', 'taken: a failure would have it sent again')
  assert.equal(again.replies.length, 0)
})

test('an email Cloudflare did not vouch for is not held, and the sender is told', async () => {
  const result = await emailTo('Sunday 25th October', ['1. Alpha Song in G'], false)
  assert.equal(result.outcome, 'ok')
  assert.match(
    plainTextOf(result.replies[0].raw),
    /could not confirm that this email came from you/
  )
})

test('an email with no songs in it is answered with why, and no link', async () => {
  const result = await emailTo('Hello', [])
  assert.equal(result.outcome, 'ok')
  assert.equal(result.replies.length, 1)
  assert.match(result.replies[0].raw, /^Subject: Re: Hello\r?$/m)
  assert.ok(!plainTextOf(result.replies[0].raw).includes('import-setlist#'))
})
