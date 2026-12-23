/** The hash of a build (scripts/build-hash.ts): the same for the same files wherever they were built, and different when any changes */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildManifest } from '../scripts/build-hash.ts'
import { CLIENT_API_VERSION, DB_VERSION, OLDEST_UPGRADABLE } from '../src/js/release-versions.ts'

const build = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'build-hash-'))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), content)
  }
  return dir
}

const config = (path: string) => JSON.stringify({ configPath: path, name: 'chordless' })

test('the same files hash the same, wherever the checkout was', () => {
  const a = build({
    'client/a.js': 'one',
    'chordless/wrangler.json': config('/home/a/wrangler.toml'),
  })
  const b = build({
    'chordless/wrangler.json': config('/runner/b/wrangler.toml'),
    'client/a.js': 'one',
  })
  try {
    assert.deepEqual(buildManifest(a), buildManifest(b))
  } finally {
    rmSync(a, { recursive: true })
    rmSync(b, { recursive: true })
  }
})

test('a changed file, a renamed file or a changed setting changes the hash', () => {
  const files = { 'client/a.js': 'one', 'chordless/wrangler.json': config('/x') }
  const dirs = [
    build(files),
    build({ ...files, 'client/a.js': 'two' }),
    build({ 'client/b.js': 'one', 'chordless/wrangler.json': config('/x') }),
    build({ ...files, 'chordless/wrangler.json': JSON.stringify({ name: 'other' }) }),
  ]
  try {
    assert.equal(new Set(dirs.map(dir => buildManifest(dir).hash)).size, dirs.length)
  } finally {
    for (const dir of dirs) rmSync(dir, { recursive: true })
  }
})

test('the version file the hash is written to does not change the hash', () => {
  const dir = build({ 'client/a.js': 'one' })
  try {
    const before = buildManifest(dir)
    writeFileSync(join(dir, 'client/version.json'), '{"hash":"x"}')
    assert.deepEqual(buildManifest(dir), before)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('the release identifies the client independently of the Worker and records its upgrade range', () => {
  const dir = build({
    'client/index.html': 'shell',
    'client/service-worker.js': 'one',
    'chordless/index.js': 'api',
  })
  try {
    const first = buildManifest(dir)
    assert.match(first.client.buildId, /^[0-9a-f]{64}$/)
    assert.equal(first.client.apiMajor, CLIENT_API_VERSION)
    assert.deepEqual(first.client.indexedDB, {
      version: DB_VERSION,
      oldestUpgradable: OLDEST_UPGRADABLE,
    })
    writeFileSync(join(dir, 'chordless/index.js'), 'new api')
    const next = buildManifest(dir)
    assert.notEqual(next.hash, first.hash)
    assert.deepEqual(next.client, first.client)
    writeFileSync(join(dir, 'client/service-worker.js'), 'two')
    assert.notEqual(buildManifest(dir).client.buildId, first.client.buildId)
  } finally {
    rmSync(dir, { recursive: true })
  }
})
