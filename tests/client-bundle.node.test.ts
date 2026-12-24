import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { clientContract } from '../scripts/build-hash.ts'
import { clientBundle, stageBundle } from '../scripts/client-bundle.ts'

const client = {
  ...clientContract(),
  version: '2026.12.24.1',
  buildId: 'a'.repeat(64),
  commit: 'b'.repeat(40),
  reservedAt: '2026-12-24T01:00:00Z',
}
const prefix = `releases/${client.buildId}/`
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'client-bundle-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'assets'))
  const write = (name: string, data: string) => writeFileSync(join(dir, name), data)
  write('version.json', JSON.stringify({ hash: 'worker one', client }))
  write(
    'index.html',
    `<meta name="chordless-release" content="${client.version} ${client.buildId}">`
  )
  write('service-worker.js', 'offline')
  write('assets/lazy.js', 'lazy')
  write('.assetsignore', 'wrangler.json')
  write('_headers', 'headers')
  return { dir, write }
}

function bucket() {
  const objects = new Map<string, Uint8Array<ArrayBuffer>>()
  const send = async (key: string, init: RequestInit) => {
    assert.ok(key.startsWith(prefix))
    const found = objects.get(key)
    if (init.method === 'PUT') {
      assert.equal(new Headers(init.headers).get('if-none-match'), '*')
      if (found) return new Response(null, { status: 412 })
      objects.set(key, new Uint8Array(await new Response(init.body).arrayBuffer()))
      return new Response()
    }
    assert.equal(init.method, 'GET')
    return new Response(found, { status: found ? 200 : 404 })
  }
  return { objects, send }
}

test('a Worker-only deploy reuses the same stamped client and complete inventory', async t => {
  const { dir, write } = fixture(t)
  const { objects, send } = bucket()
  const bundle = clientBundle(dir)
  await stageBundle(bundle, send)
  assert.deepEqual(
    [...objects.keys()].sort(),
    ['assets/lazy.js', 'bundle.json', 'index.html', 'service-worker.js'].map(name => prefix + name)
  )
  const manifest = JSON.parse(new TextDecoder().decode(objects.get(prefix + 'bundle.json')))
  assert.deepEqual(manifest.client, client)
  assert.deepEqual(
    manifest.files.map(file => file.path),
    [...bundle.files.keys()]
  )
  assert.match(manifest.files[0].sha256, /^[a-f0-9]{64}$/)
  write('version.json', JSON.stringify({ hash: 'worker two', client }))
  await stageBundle(clientBundle(dir), send)
})

test('a failed read back leaves no completion record and a retry can finish', async t => {
  const { dir } = fixture(t)
  const { objects, send } = bucket()
  const bundle = clientBundle(dir)
  await assert.rejects(
    stageBundle(bundle, async (key, init) => {
      assert.ok(!objects.has(prefix + 'bundle.json'))
      if (init.method === 'GET' && key.endsWith('lazy.js'))
        return new Response(null, { status: 503 })
      return send(key, init)
    }),
    /GET .*lazy.js: 503/
  )
  assert.ok(!objects.has(prefix + 'bundle.json'))
  await stageBundle(bundle, send)
  assert.equal([...objects.keys()].at(-1), prefix + 'bundle.json')
})

test('a conflicting object is never overwritten or accepted', async t => {
  const { dir } = fixture(t)
  const { objects, send } = bucket()
  const wrong = Uint8Array.of(1)
  objects.set(prefix + 'index.html', wrong)
  await assert.rejects(stageBundle(clientBundle(dir), send), /Different bytes in R2/)
  assert.equal(objects.get(prefix + 'index.html'), wrong)
  assert.ok(!objects.has(prefix + 'bundle.json'))
})

test('a bundle requires a matching shell, service worker and no unexpected hidden files', t => {
  const { dir, write } = fixture(t)
  write('assets/.dev.vars', 'private')
  assert.throws(() => clientBundle(dir), /Unexpected client file/)
  rmSync(join(dir, 'assets/.dev.vars'))
  write('service-worker.js', '')
  assert.throws(() => clientBundle(dir), /Missing stamped shell or service worker/)
  write('service-worker.js', 'offline')
  write('index.html', 'unstamped')
  assert.throws(() => clientBundle(dir), /Missing stamped shell/)
})
