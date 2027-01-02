/**
 * The Worker's routing (worker/src/router.ts), with the static assets and the cache replaced:
 * which paths belong to the API, the share links and the dev pages, which are refused, and that
 * a route that throws becomes a JSON 500 rather than a crash.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type ApiEnv, internalRoutes } from '../worker/src/api.ts'
import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'

const ORIGIN = 'https://chordless.test'

const HTML = '<!doctype html><html><head><title>Chordless</title></head><body></body></html>'

/** The Worker's bindings, with static assets that answer HTML */
function setupEnv(env: Partial<Env> = {}, assetRequests: string[] = []) {
  return {
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret',
    SESSION_SIGNING_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
    ASSETS: {
      async fetch(request: Request) {
        const path = new URL(request.url).pathname
        assetRequests.push(`${request.method} ${path}`)
        return path.endsWith('.js')
          ? new Response('console.log(1)', { headers: { 'Content-Type': 'text/javascript' } })
          : new Response(HTML, {
              headers: { 'Content-Type': 'text/html', 'Content-Length': String(HTML.length) },
            })
      },
    },
    ...env,
  } satisfies Env
}

/** The static assets: records what was asked of them, and answers HTML (or a script, for .js) */
function setup(env: Partial<ApiEnv> = {}) {
  const assetRequests: string[] = []
  const full = setupEnv(env, assetRequests)
  const ctx = { waitUntil() {} }
  const send = (path: string, init: RequestInit = {}) =>
    handleRequest(new Request(`${ORIGIN}${path}`, init), full, ctx)
  return { send, assetRequests }
}

const postJson = (body: string) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body,
})

const crossOrigin: Record<string, string>[] = [
  { Origin: 'https://evil.example' },
  { 'Sec-Fetch-Site': 'cross-site' },
  { 'Sec-Fetch-Site': 'same-site' },
]

test('compatibility is available before sign-in without any storage bindings', async () => {
  const { send, assetRequests } = setup()
  const response = await send('/api/compatibility')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('Cache-Control') ?? '', /no-store/)
  assert.deepEqual(await response.json(), { supported: [2], retired: [1] })
  assert.deepEqual(assetRequests, [])
})

const shareDownload = '/api/v2/shares/sh_aaaaaaaaaaaaaaaaaaaaaa'
const afterRetirement = { apiVersions: { supported: [3], retired: [1, 2] } }

test('retirement covers every business operation, old aliases and new live connections', async () => {
  const { send, assetRequests } = setup(afterRetirement)
  const operations = internalRoutes.filter(
    r => r.path.startsWith('/api/') && r.path !== '/api/compatibility'
  )
  for (const { method, path } of [
    ...operations,
    { method: 'PUT', path: '/api/v2/account/library/batch' },
    { method: 'GET', path: '/api/v2/teams/team-a/live' },
    { method: 'GET', path: '/api/v2/share/file-a/live' },
  ]) {
    const url =
      path === '/api/v2/shares/{shareId}' ? shareDownload : path.replaceAll(/\{[^}]+\}/g, 'example')
    const response = await send(url, {
      method: method.toUpperCase(),
      headers: path.endsWith('/live') ? { Upgrade: 'websocket' } : {},
    })
    assert.equal(response.status, method === 'get' && url === shareDownload ? 403 : 410, path)
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    assert.deepEqual(await response.json(), { error: 'CLIENT_UPDATE_REQUIRED' })
  }
  const head = await send('/api/v2/account', { method: 'HEAD' })
  assert.equal(head.status, 410)
  assert.equal(head.body, null)
  assert.deepEqual(assetRequests, [])
})

test('the addresses of v1, which had no number, say that the app has to be updated, and those of v2 answer', async () => {
  const { send, assetRequests } = setup()
  for (const path of ['/api/account', '/api/account/setlists/batch', '/api/teams/a/live']) {
    const response = await send(path)
    assert.equal(response.status, 410, path)
    assert.deepEqual(await response.json(), { error: 'CLIENT_UPDATE_REQUIRED' })
    assert.notEqual((await send(path.replace('/api/', '/api/v2/'))).status, 410, path)
  }
  assert.deepEqual(assetRequests, [])
})

test('retired share downloads preserve copies on clients that erase them on any 404 or 410', async () => {
  const { send, assetRequests } = setup(afterRetirement)
  for (const address of [shareDownload, shareDownload.replace('/v2', '')]) {
    const response = await send(address, { headers: { 'If-None-Match': '"old"' } })
    assert.equal(response.status, 403)
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    assert.deepEqual(await response.json(), { error: 'CLIENT_UPDATE_REQUIRED' })
  }
  assert.deepEqual(assetRequests, [])
})

test('retirement leaves origin checks, compatibility, sign-out, telemetry and repair in place', async () => {
  const { send, assetRequests } = setup(afterRetirement)
  assert.equal((await send('/api/v2/account', { headers: crossOrigin[0] })).status, 403)
  assert.deepEqual(await (await send('/api/compatibility')).json(), afterRetirement.apiVersions)
  assert.equal((await send('/session/logout', postJson('{}'))).status, 200)
  assert.equal((await send('/api/otlp/v1/traces')).status, 405)
  for (const path of ['/repair.html', '/repair.js', '/service-worker.js', '/assets/app.js']) {
    assert.equal((await send(path)).status, 200)
    assert.equal(assetRequests.at(-1), `GET ${path}`)
  }
})

test('setlist access reaches the Worker handler instead of the app shell', async () => {
  const { send, assetRequests } = setup()
  assert.equal((await send('/api/v2/setlists/set-1/access')).status, 503)
  assert.deepEqual(assetRequests, [])
})

const sessionPaths = [
  '/oauth/callback',
  '/oauth/link',
  '/session/cookie',
  '/session/logout',
  '/session/token',
  '/session/upgrade',
  '/session/email/start',
  '/session/email/verify',
  '/session/email/link',
  '/session/email/link/peek',
]

test('the API is refused to a page from another origin, before it is routed', async () => {
  const { send, assetRequests } = setup()
  for (const path of [...sessionPaths, '/api/v2/account', '/api/v2/print/pdf']) {
    for (const headers of crossOrigin) {
      const response = await send(path, { ...postJson('{}'), headers })
      assert.equal(response.status, 403, `${path} ${JSON.stringify(headers)}`)
    }
  }
  assert.deepEqual(assetRequests, [])
})

test('the PDF route is the Worker’s, not the app shell’s', async () => {
  const { send, assetRequests } = setup()
  // (same origin, no Cloudflare D1 database here: it answers that it is not set up)
  const response = await send('/api/v2/print/pdf', {
    ...postJson('{}'),
    headers: { Origin: ORIGIN },
  })
  assert.equal(response.status, 503)
  assert.deepEqual(assetRequests, [])
})

test('only the exact PDF path rejects other methods before checking sign-in', async () => {
  const { send, assetRequests } = setup()
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']) {
    const response = await send('/api/v2/print/pdf?version=1', { method })
    assert.equal(response.status, 405, method)
    if (method !== 'HEAD') assert.deepEqual(await response.json(), { error: 'Use POST' })
  }
  assert.deepEqual(assetRequests, [])
  for (const path of ['/api/v2/print', '/api/v2/print/pdf/', '/api/v2/print/pdf/extra'])
    assert.equal(await (await send(path, postJson('{}'))).text(), HTML)
})

test('the API answers the app itself, and tools that send neither header', async () => {
  const { send } = setup()
  const sameOrigin: Record<string, string>[] = [
    {},
    { Origin: ORIGIN },
    { 'Sec-Fetch-Site': 'same-origin' },
    { 'Sec-Fetch-Site': 'none' },
  ]
  for (const headers of sameOrigin) {
    const response = await send('/oauth/callback', { ...postJson('{}'), headers })
    assert.equal(response.status, 400, JSON.stringify(headers))
  }
})

test('a built file that is not there is a 404 that is never kept, not the app shell', async () => {
  const { send } = setup()
  // (the fake assets answer the shell for anything but a script, as the host does for a file it has not got)
  for (const path of ['/assets/gone-abc123.css', '/assets/gone-abc123.woff2']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await send(path, { method })
      assert.equal(response.status, 404, `${method} ${path}`)
      assert.equal(response.headers.get('cache-control'), 'no-store', `${method} ${path}`)
      assert.ok(!response.headers.get('content-type')?.includes('html'), `${method} ${path}`)
    }
  }
})

test('a built file that is there is served as it is, and the pages are not touched', async () => {
  const { send } = setup()
  const script = await send('/assets/index-abc123.js')
  assert.equal(script.status, 200)
  assert.equal(await script.text(), 'console.log(1)')
  for (const path of ['/', '/setlist/abc', '/assets/page.html']) {
    const page = await send(path)
    assert.equal(page.status, 200, path)
    assert.ok(page.headers.get('content-type')?.includes('html'), path)
  }
})

// Without storage these private endpoints return 503. A missed route would serve the app shell.
for (const [title, paths] of Object.entries({
  'church library song API paths reach the Worker handler': ['/api/v2/teams/team-a/library/songs'],
  'the personal library and setlist paths reach the Worker handler': [
    '/api/v2/account/library',
    '/api/v2/account/setlists',
    '/api/v2/account/setlists/batch',
    '/api/v2/account/overlays',
  ],
  'the paths of setlists waiting from email reach the Worker handler': [
    '/api/v2/email-imports',
    '/api/v2/email-imports/01JXYZ0000000000000000000A',
  ],
  'the paths of songs waiting to be imported reach the Worker handler': [
    '/api/v2/song-imports',
    '/api/v2/song-imports/01JXYZ0000000000000000000A',
  ],
  'library song PDF paths reach the Worker handler': [
    '/api/v2/libraries/library-a/songs/song-1/pdf',
  ],
  'library song history paths reach the Worker handler': [
    '/api/v2/libraries/library-a/songs/song-1/history',
  ],
  'a church’s activity paths reach the Worker handler': [
    '/api/v2/churches/church-a/activity',
    '/api/v2/churches/church-a/activity/new',
  ],
  'library pad paths reach the Worker handler': ['/api/v2/libraries/library-a/pads'],
})) {
  test(title, async () => {
    const { send } = setup()
    for (const path of paths) {
      const response = await send(path)
      assert.equal(response.status, 503, path)
      assert.equal(response.headers.get('cache-control'), 'private, no-store', path)
    }
  })
}

test('anonymous share paths reach the Worker handler', async () => {
  const { send } = setup()
  const response = await send('/api/v2/shares/sh_aaaaaaaaaaaaaaaaaaaaaa')
  assert.equal(response.status, 503, 'the handler reports unavailable storage')
})

test('the API sends no CORS headers', async () => {
  const response = await setup().send('/session/token', postJson('{}'))
  assert.equal(response.headers.get('access-control-allow-origin'), null)
})

test('church team data is routed to its authenticated API', async () => {
  const { send, assetRequests } = setup()
  assert.equal((await send('/api/v2/teams/team/data')).status, 503)
  assert.deepEqual(assetRequests, [])
})

test("each session route is the Worker's: an empty request is refused by its own handler", async () => {
  const { send, assetRequests } = setup()
  for (const path of ['/oauth/callback', '/oauth/link', '/session/token']) {
    assert.equal((await send(path, postJson('{}'))).status, 400, path)
  }
  // (what a page from before sessions asks: it is told to sign in again)
  assert.equal((await send('/session/upgrade', postJson('{}'))).status, 401)
  assert.equal((await send('/session/cookie', { method: 'POST' })).status, 503)
  // (signing out with nothing to end is done)
  assert.equal((await send('/session/logout', postJson('{}'))).status, 200)
  assert.equal((await send('/session/email/start', postJson('{}'))).status, 400)
  assert.equal((await send('/session/email/verify', postJson('{}'))).status, 401)
  assert.equal((await send('/session/email/link', postJson('{}'))).status, 503)
  assert.equal((await send('/session/email/link/peek', postJson('{}'))).status, 503)
  assert.deepEqual(assetRequests, [])
})

test('the account is the Worker’s for GET and PUT only', async () => {
  const { send, assetRequests } = setup()
  assert.equal((await send('/api/v2/account')).status, 503)
  assert.equal((await send('/api/v2/account', { method: 'PUT' })).status, 503)
  await send('/api/v2/account', { method: 'POST' })
  await send('/api/v2/account', { method: 'HEAD' })
  await send('/api/v2/account/')
  await send('/api/v2/%61ccount')
  assert.deepEqual(assetRequests, [
    'POST /api/v2/account',
    'HEAD /api/v2/account',
    'GET /api/v2/account/',
    'GET /api/v2/%61ccount',
  ])
})

test('only POST reaches the auth routes: other methods fall through to the assets', async () => {
  const { send, assetRequests } = setup()
  for (const method of ['GET', 'HEAD', 'PUT']) {
    for (const path of sessionPaths) await send(path, { method })
  }
  const misses = [
    '/oauth/callback/',
    '/session/token/',
    '/session/%63ookie',
    '/session/email/link/other',
  ]
  for (const path of misses) await send(path, postJson('{}'))
  assert.deepEqual(assetRequests, [
    ...['GET', 'HEAD', 'PUT'].flatMap(method => sessionPaths.map(path => `${method} ${path}`)),
    ...misses.map(path => `POST ${path}`),
  ])
})

test('a route that throws returns a private JSON 500 without exception details', async () => {
  const error = console.error
  console.error = () => {}
  try {
    const DB = {
      prepare() {
        throw new Error('a detail of the database')
      },
    } as unknown as Env['DB']
    const response = await setup({ DB }).send(
      '/session/token',
      postJson(JSON.stringify({ refresh_token: `${'0'.repeat(32)}.${'x'.repeat(43)}` }))
    )
    assert.equal(response.status, 500)
    assert.equal(response.headers.get('Content-Type'), 'application/json')
    assert.deepEqual(await response.json(), {
      error: 'Internal server error',
      message: 'Internal server error',
    })
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
  } finally {
    console.error = error
  }
})

test('a share link opened as a page is the app with a preview, kept out of search', async () => {
  const { send, assetRequests } = setup()
  const response = await send('/s/1gaujHBXmLfJDPtBn5plrCrTukHnkIB8Y')
  assert.equal(response.status, 200)
  assert.deepEqual(assetRequests, ['GET /s/1gaujHBXmLfJDPtBn5plrCrTukHnkIB8Y'])
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow')
  assert.equal(response.headers.get('Content-Length'), null, 'it is longer than the page was')
  const page = await response.text()
  assert.ok(page.includes('og:title'), 'preview tags were added')
  assert.ok(page.includes('<title>'), 'and it is still the page')
})

test('a file under a share link path is passed through as it is', async () => {
  const response = await setup().send('/s/app.js')
  assert.equal(response.headers.get('X-Robots-Tag'), null)
  assert.equal(await response.text(), 'console.log(1)')
})

test('a share link is only the app for GET', async () => {
  const { send, assetRequests } = setup()
  await send('/s/abc', { method: 'POST', body: 'x' })
  assert.deepEqual(assetRequests, ['POST /s/abc'])
})

test('the dev pages are there only when the environment turns them on', async () => {
  const off = setup()
  for (const path of ['/dev', '/dev/', '/dev/components.html']) {
    const response = await off.send(path)
    assert.equal(response.status, 404, path)
  }
  assert.deepEqual(off.assetRequests, [])

  const on = setup({ DEV_PAGES: '1' })
  assert.equal((await on.send('/dev/components.html')).status, 200)
  assert.deepEqual(on.assetRequests, ['GET /dev/components.html'])
})

test('the bare /dev is the index of the dev pages, when they are on', async () => {
  for (const path of ['/dev', '/dev/']) {
    const on = setup({ DEV_PAGES: '1' })
    assert.equal((await on.send(path)).status, 200)
    assert.deepEqual(on.assetRequests, ['GET /dev/index.html'])
  }
})

test('a path that only starts like /dev is an ordinary one', async () => {
  const { send, assetRequests } = setup()
  assert.equal((await send('/devices')).status, 200)
  assert.deepEqual(assetRequests, ['GET /devices'])
})

test('everything else is the static assets, whose answer is passed on as it is', async () => {
  const { send, assetRequests } = setup()
  const response = await send('/setlist/some-id')
  assert.equal(response.status, 200)
  assert.equal(await response.text(), HTML)
  assert.deepEqual(assetRequests, ['GET /setlist/some-id'])
})

test('church requests reach the church API rather than the app shell', async () => {
  const { send } = setup()
  assert.equal((await send('/api/v2/churches')).status, 503)
})

test('a socket asked of an API path nothing answers is a 404, not the app’s page', async () => {
  const { send, assetRequests } = setup()
  const response = await send('/api/v2/space/team-1/live', { headers: { Upgrade: 'websocket' } })
  assert.equal(response.status, 404)
  assert.deepEqual(assetRequests, [])
})

test('library aliases and unknown pad paths stay private, while unrelated HEAD requests reach assets', async () => {
  const { send, assetRequests } = setup()
  for (const prefix of [
    '/api/v2/libraries/lib',
    '/api/v2/teams/team',
    '/api/v2/libraries/lib/library',
    '/api/v2/teams/team/library',
  ]) {
    for (const suffix of ['/songs/s1/history', '/songs/s1/pdf', '/pads/unknown/path']) {
      const response = await send(prefix + suffix, { method: 'HEAD' })
      assert.equal(response.status, 503)
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
      assert.equal(response.headers.get('Vary'), 'Authorization')
      assert.equal(response.body, null)
    }
    assert.equal((await send(`${prefix}/import/pdfs`)).status, 404)
    assert.equal((await send(`${prefix}/import/pdfs`, { method: 'POST' })).status, 503)
  }
  const miss = '/api/v2/libraries/lib/songs/s1/history/invalid'
  await send(miss, { method: 'HEAD' })
  assert.deepEqual(assetRequests, [`HEAD ${miss}`])
})

test('route families keep their own ID rules on canonical paths and aliases', async () => {
  const { send, assetRequests } = setup()
  const long = 'a'.repeat(65)
  const entry = '0'.repeat(26)
  // Without storage a matched handler answers 503. Only a routing miss reaches assets.
  for (const path of [
    `/api/v2/churches/${long}/teams`,
    `/api/v2/churches/c/activity/batch/${entry}`,
    '/api/v2/churches/c/invites/old-id',
    `/api/v2/email-imports/${'I'.repeat(26)}/leader`,
    `/api/v2/libraries/lib/songs/s/history/${entry}`,
    `/api/v2/libraries/lib/library/songs/s/history/${entry}`,
    `/api/v2/teams/t/songs/s/history/${entry}`,
    `/api/v2/teams/t/library/songs/s/history/${entry}`,
  ])
    assert.equal((await send(path)).status, 503, path)
  const misses = [
    `/api/v2/churches/${long}/activity`,
    `/api/v2/churches/c/activity/batch/${'I'.repeat(26)}`,
    '/api/v2/churches/c/invites/old%2Fid',
    `/api/v2/email-imports/${'a'.repeat(26)}/leader`,
    `/api/v2/libraries/lib/library/songs/${long}/history/${entry}`,
    `/api/v2/teams/t/songs/s/history/${'I'.repeat(26)}`,
  ]
  for (const path of misses) await send(path)
  assert.deepEqual(
    assetRequests,
    misses.map(path => `GET ${path}`)
  )
})

test('church routes keep method errors, cache policies and path boundaries', async () => {
  const { send, assetRequests } = setup()
  for (const path of [
    '/api/v2/churches',
    '/api/v2/churches/a/teams/t/name',
    '/api/v2/church-invites/lookup',
    '/api/v2/church-invites/join',
  ]) {
    const response = await send(path, { method: 'HEAD' })
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(response.headers.get('Vary'), null)
  }
  for (const path of ['/api/v2/churches/c/activity', '/api/v2/churches/c/activity/digest']) {
    const response = await send(path, { method: 'HEAD' })
    assert.equal(response.status, 405)
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    assert.equal(response.headers.get('Vary'), 'Authorization')
  }
  const misses = [
    '/api/v2/churches/c/activity/batch/invalid',
    '/api/v2/churches/c/teams/t/people/',
    '/api/v2/churches/c%2Fd',
    '/api/v2/teams/t/data/',
  ]
  for (const path of misses) await send(path)
  assert.deepEqual(
    assetRequests,
    misses.map(path => `GET ${path}`)
  )
})

test('share and overlay routes leave unrelated paths and non-GET setlist links to assets', async () => {
  const { send, assetRequests } = setup()
  const misses = [
    '/api/v2/shares/guess',
    '/api/v2/shares/sh_aaaaaaaaaaaaaaaaaaaaaa/',
    '/api/v2/shares/sh_aaaaaaaaaaaaaaaaaaaaa%61',
    '/api/v2/account/overlays/',
    '/api/v2/account/other',
    '/api/v2/setlists/a%2Fb/access',
    `/api/v2/setlists/${'a'.repeat(65)}/access`,
  ]
  for (const path of misses) await send(path)
  const access = '/api/v2/setlists/team-set/access'
  for (const method of ['POST', 'HEAD']) await send(access, { method })
  assert.deepEqual(assetRequests, [
    ...misses.map(path => `GET ${path}`),
    `POST ${access}`,
    `HEAD ${access}`,
  ])
})
