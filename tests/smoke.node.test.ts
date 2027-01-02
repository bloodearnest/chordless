/**
 * The deploy's smoke test (scripts/ci/smoke.sh), run for real against a server that behaves as the edge does after a deploy: the
 * new build's files, and for a moment the page and the service worker of the build before (docs/CI.md). On 2026-12-17 two deploys of
 * three were rolled back with the build good, because the list of the app's files was made once, from a copy of the page from the
 * build before, and asked for for two minutes: every file of that build is a 404 in the new version.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { test } from 'node:test'

const HASH = 'a'.repeat(64)
const client = {
  buildId: 'b'.repeat(64),
  apiMajor: 2,
  indexedDB: { version: 17, oldestUpgradable: 14 },
}
const names = (build: string) => Array.from({ length: 60 }, (_, i) => `/assets/${build}-${i}.js`)

const expectedPolicy = { supported: [1, 2], retired: [] as number[] }

/** How the server answers the page and the service worker before it has the new ones for everyone */
interface Edge {
  expectedPolicy?: typeof expectedPolicy
  stalePolicyOnce?: boolean
  expectedVersion?: string
  client?: typeof client | null
  policy?: { supported: number[]; retired: number[] }
  /** The first requests for each of them, whatever they ask, get the build before's */
  staleFor?: number
  /** A request that has no query (as the old smoke test asked) gets the build before's, as a cache that ignored no-cache would */
  staleWithoutQuery?: boolean
  /** The page and the worker are the build before's for good */
  alwaysStale?: boolean
  /** A file of the new build that is never served */
  missing?: string
}

/** Run the smoke test against a server like that: what it printed, and how it ended */
async function smoke(edge: Edge) {
  const fresh = names('new')
  const old = names('old')
  let policyReads = 0
  const requests = { page: 0, worker: 0 }
  const answer = (build: string[], kind: 'page' | 'worker') =>
    kind === 'page'
      ? `<html><head><title>Chordless</title>${build
          .slice(0, 2)
          .map(file => `<script type="module" src="${file}"></script>`)
          .join('')}</head></html>`
      : `self.__x = { precache:"${build.join(',')}" }`
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const send = (
      status: number,
      type: string,
      body: string,
      headers: Record<string, string> = {}
    ) => {
      response.writeHead(status, { 'Content-Type': type, ...headers })
      response.end(body)
    }
    if (url.pathname === '/version.json')
      return send(
        200,
        'application/json',
        JSON.stringify({ hash: HASH, client: edge.client === undefined ? client : edge.client })
      )
    if (url.pathname === '/api/compatibility')
      return send(
        200,
        'application/json',
        JSON.stringify(
          edge.stalePolicyOnce && policyReads++ === 0
            ? { supported: [2], retired: [] }
            : (edge.policy ?? expectedPolicy)
        )
      )
    for (const [path, kind] of [
      ['/', 'page'],
      ['/service-worker.js', 'worker'],
    ] as const) {
      if (url.pathname !== path) continue
      const count = ++requests[kind]
      const stale =
        edge.alwaysStale ||
        count <= (edge.staleFor ?? 0) ||
        (edge.staleWithoutQuery && url.search === '' && !request.headers['cache-control'])
      return send(
        200,
        kind === 'page' ? 'text/html' : 'text/javascript',
        answer(stale ? old : fresh, kind)
      )
    }
    if (url.pathname.startsWith('/assets/smoke-missing'))
      return send(404, 'text/javascript', 'not found', { 'Cache-Control': 'no-store' })
    if (url.pathname.startsWith('/assets/')) {
      const there = fresh.includes(url.pathname) && url.pathname !== edge.missing
      return there
        ? send(200, 'text/javascript', 'export {}')
        : send(404, 'text/javascript', 'not found', { 'Cache-Control': 'no-store' })
    }
    if (url.pathname.startsWith('/api/v2/shares/'))
      return send(404, 'application/json', '{"error":"no"}')
    if (url.pathname.startsWith('/api/'))
      return send(401, 'application/json', '{"error":"Sign in first"}')
    return send(404, 'text/plain', 'not found')
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  try {
    const child = spawn('bash', ['scripts/ci/smoke.sh', HASH, `http://127.0.0.1:${port}`], {
      env: {
        ...process.env,
        PATH: `${resolve('tests/fixtures/record-sleep')}:${process.env.PATH}`,
        CLIENT_VERSION: edge.expectedVersion ?? '',
        SMOKE_EXPECTED_POLICY: JSON.stringify(edge.expectedPolicy ?? expectedPolicy),
        SMOKE_FILES_WAIT: '4',
        SMOKE_RETRY_SECONDS: '1',
      },
    })
    let output = ''
    child.stdout.on('data', chunk => (output += chunk))
    child.stderr.on('data', chunk => (output += chunk))
    const status = await new Promise<number | null>(done => child.on('close', done))
    const sleeps = [...output.matchAll(/requested-sleep=(.*)/g)].map(match => Number(match[1]))
    return { output, status, requests, sleeps }
  } finally {
    server.close()
  }
}

test('a build that is served as it should is good, with nothing to wait for', async () => {
  const { output, status, sleeps } = await smoke({})
  assert.deepEqual(sleeps, [], output)
  assert.equal(status, 0, output)
  assert.match(output, /All 60 files of the app are the files/)
  assert.doesNotMatch(output, /::warning::/)
})

test('a copy of the page from the build before, kept by a cache for a request that asks for the cache to be passed, is not asked for', async () => {
  const { output, status, sleeps } = await smoke({ staleWithoutQuery: true })
  assert.deepEqual(sleeps, [], output)
  assert.equal(status, 0, output)
  assert.doesNotMatch(output, /::warning::/)
})

test('a page and service worker that are the build before’s for a moment are asked for again, and the build is good', async () => {
  const { output, status, requests, sleeps } = await smoke({ staleFor: 2 })
  assert.deepEqual(sleeps, [1, 1], output)
  assert.equal(status, 0, output)
  assert.match(output, /::warning::Some files of the app were not served for the first [1-9]/)
  // (each round asks for the page and the worker again: this is what the old test did not)
  assert.ok(requests.page >= 3 && requests.worker >= 3, JSON.stringify(requests))
})

test('a file of the build that is never served fails it, after the wait', async () => {
  const { output, status, sleeps } = await smoke({ missing: '/assets/new-7.js' })
  assert.deepEqual(sleeps, [1, 1, 1, 1], output)
  assert.equal(status, 1)
  assert.match(output, /Files of the app that are not the file, after 4s/)
  assert.match(output, /\/assets\/new-7\.js: HTTP 404/)
})

test('a page that is the build before’s for good fails it, whatever is asked', async () => {
  const { output, status, sleeps } = await smoke({ alwaysStale: true })
  assert.deepEqual(sleeps, [1, 1, 1, 1], output)
  assert.equal(status, 1)
  assert.match(output, /Files of the app that are not the file/)
  assert.match(output, /\/assets\/old-\d+\.js: HTTP 404/)
})

test('the deploy needs a client release with a usable local IndexedDB schema range', async () => {
  for (const candidate of [null, { ...client, indexedDB: { version: 14, oldestUpgradable: 17 } }]) {
    const { status, output } = await smoke({ client: candidate })
    assert.equal(status, 1, output)
    assert.match(output, /no valid client release/)
  }
})

test('the live Worker must explicitly support the client API without retiring it', async () => {
  for (const policy of [
    { supported: [1], retired: [] },
    { supported: [1, 2], retired: [2] },
    { supported: [1, 2], retired: [1] },
    { supported: [2], retired: [0] },
  ]) {
    const { status, output } = await smoke({ policy })
    assert.equal(status, 1, output)
    assert.match(output, /does not confirm support for client API v2/)
  }
})

test('smoke rejects a published shell missing its assigned release label', async () => {
  const { status, output } = await smoke({ expectedVersion: '2026.12.23.1' })
  assert.equal(status, 1, output)
  assert.match(output, /do not both identify client 2026.12.23.1/)
})

test('supporting the newest client alone cannot hide a dropped API or a missed retirement', async () => {
  for (const expected of [expectedPolicy, { supported: [2], retired: [1] }]) {
    const { status, output } = await smoke({
      expectedPolicy: expected,
      policy: { supported: [2], retired: [] },
    })
    assert.equal(status, 1, output)
    assert.match(output, /expected API policy/)
  }
})

test('smoke retries a stale API policy and ignores the order of supported versions', async () => {
  const { status, output, sleeps } = await smoke({
    stalePolicyOnce: true,
    policy: { supported: [2, 1], retired: [] },
  })
  assert.equal(status, 0, output)
  assert.deepEqual(sleeps, [10], output)
})
