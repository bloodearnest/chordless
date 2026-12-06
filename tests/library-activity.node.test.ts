import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Env } from '../worker/src/env.ts'
import { ACTIVITY_KINDS, classifyWrite, parseBatchId } from '../worker/src/library-activity.ts'
import { handleLibrarySongs } from '../worker/src/library-songs.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
const FULL_TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/

function setup() {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  for (const account of ['writer', 'reader'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(account, now)
  sql
    .prepare(`INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at)
    VALUES ('church', 'Church', 'GB', 'York', '{}', ?, ?)`)
    .run(now, now)
  sql
    .prepare(
      "INSERT INTO libraries (library_id, church_id, created_at) VALUES ('lib', 'church', ?)"
    )
    .run(now)
  for (const [account, role] of [
    ['writer', 'writer'],
    ['reader', 'reader'],
  ])
    sql
      .prepare(
        "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('church', ?, ?, ?)"
      )
      .run(account, role, now)
  const objects = new Map<string, string>()
  const env = {
    DB: db,
    SONG_BUCKET: {
      async list() {
        return { objects: [] }
      },
      async delete() {},
      async get(objectKey: string) {
        const value = objects.get(objectKey)
        return value === undefined ? null : { text: async () => value }
      },
      async put(objectKey: string, value: string) {
        objects.set(objectKey, value)
      },
    },
    SESSION_SIGNING_KEY: key(),
    JWE_ENCRYPTION_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
  } as unknown as Env
  const meta = {
    songId: 'ccli-1',
    title: 'A song',
    ccli: '1',
    key: 'G',
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: '',
  }
  const put = async (
    account: string,
    songUuid: string,
    baseVersion: number | null,
    song: Record<string, unknown>,
    text: string,
    extra: Record<string, unknown> = {}
  ) =>
    handleLibrarySongs(
      new Request(`https://example.test/api/libraries/lib/songs/${songUuid}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: account, sessionId: 's', email: `${account}@example.com` }, env)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          baseVersion,
          song,
          bundle: { format: 1, chordpro: text, musicxml: null },
          ...extra,
        }),
      }),
      env
    )
  const patch = async (account: string, songUuid: string, deleted: boolean, baseVersion: number) =>
    handleLibrarySongs(
      new Request(`https://example.test/api/libraries/lib/songs/${songUuid}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: account, sessionId: 's', email: `${account}@example.com` }, env)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ deleted, baseVersion }),
      }),
      env
    )
  const entries = () =>
    sql
      .prepare(
        'SELECT kind, actor_account_id AS actor, at, song_uuid AS song, version, content_hash AS hash, batch_id AS batch, summary FROM activity ORDER BY activity_id'
      )
      .all() as {
      kind: string
      actor: string | null
      at: string
      song: string
      version: number
      hash: string | null
      batch: string | null
      summary: string
    }[]
  return { sql, objects, meta, put, patch, entries }
}

test('a new song leaves one import entry, naming who, when and the chart', async () => {
  const { objects, meta, put, entries } = setup()
  assert.equal((await put('writer', 's1', null, meta, 'one')).status, 201)
  const [entry, ...rest] = entries()
  assert.equal(rest.length, 0)
  assert.equal(entry.kind, 'import')
  assert.equal(entry.actor, 'writer')
  assert.match(entry.at, FULL_TIMESTAMP)
  assert.equal(entry.song, 's1')
  assert.equal(entry.version, 1)
  // (the entry names the bundle in R2 by its hash: the text is there, immutable)
  assert.ok(entry.hash)
  assert.ok([...objects.keys()].some(each => each.endsWith(`/${entry.hash}.json`)))
})

test('the first edit leaves a baseline of the chart as it was, then the edit', async () => {
  const { meta, put, entries, sql } = setup()
  await put('writer', 's1', null, meta, 'one')
  // (a song written before there was a history has no entry: the first write after it makes the baseline)
  sql.exec('DELETE FROM activity')
  const before = (sql.prepare('SELECT content_hash AS h FROM library_songs').get() as { h: string })
    .h
  assert.equal((await put('writer', 's1', 1, meta, 'two')).status, 200)
  const [baseline, edit, ...rest] = entries()
  assert.equal(rest.length, 0)
  assert.equal(baseline.kind, 'baseline')
  assert.equal(baseline.actor, null)
  assert.equal(baseline.version, 1)
  assert.equal(baseline.hash, before)
  assert.equal(edit.kind, 'edit')
  assert.equal(edit.version, 2)
  assert.notEqual(edit.hash, before)
  assert.deepEqual(JSON.parse(edit.summary), { fields: ['chart'] })
  // (and only the first: the next edit has a history already)
  await put('writer', 's1', 2, meta, 'three')
  assert.deepEqual(
    entries().map(each => each.kind),
    ['baseline', 'edit', 'edit']
  )
})

test('a stale write, a write with nothing new, a reader and a lost race leave no entry', async () => {
  const { meta, put, entries } = setup()
  await put('writer', 's1', null, meta, 'one')
  await put('writer', 's1', 1, meta, 'two')
  const count = entries().length
  assert.equal((await put('writer', 's1', 1, meta, 'stale')).status, 409)
  assert.equal((await put('writer', 's1', 2, meta, 'two')).status, 200)
  assert.equal((await put('reader', 's1', 2, meta, 'nope')).status, 403)
  assert.equal((await put('writer', 's2', 5, meta, 'no such song')).status, 409)
  assert.equal(entries().length, count)
})

test('what a write changed decides its kind, and a batch id groups an import', async () => {
  const { meta, put, entries } = setup()
  const batch = '01KC0000000000000000000000'
  await put('writer', 's1', null, meta, 'one', { batch })
  await put('writer', 's2', null, meta, 'two', { batch })
  await put('writer', 's3', null, meta, 'three', { batch: 'not a ulid' })
  await put('writer', 's1', 1, { ...meta, title: 'Renamed' }, 'one')
  await put('writer', 's1', 2, { ...meta, title: 'Renamed', isDefault: false }, 'one')
  await put('writer', 's1', 3, { ...meta, title: 'Renamed', isDefault: false, key: 'A' }, 'one')
  await put(
    'writer',
    's4',
    null,
    { ...meta, isDefault: false, variantOf: 's1', variantLabel: 'Acoustic' },
    'v'
  )
  const rows = entries()
  assert.deepEqual(
    rows.filter(each => each.song === 's1').map(each => each.kind),
    ['import', 'rename', 'default', 'edit']
  )
  assert.deepEqual(
    rows.filter(each => each.batch === batch).map(each => each.song),
    ['s1', 's2']
  )
  assert.equal(rows.find(each => each.song === 's3')?.batch, null)
  assert.equal(rows.find(each => each.song === 's4')?.kind, 'variant')
  const rename = rows.find(each => each.kind === 'rename')
  assert.deepEqual(JSON.parse(rename?.summary ?? '{}'), {
    fields: ['title'],
    title: { from: 'A song', to: 'Renamed' },
  })
})

test('a deletion and its restore are entries, and a refused one is not', async () => {
  const { sql, meta, put, patch, entries } = setup()
  sql.exec("INSERT INTO accounts (account_id, created_at) VALUES ('admin', 'now')")
  sql.exec(
    "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('church', 'admin', 'admin', 'now')"
  )
  await put('writer', 's1', null, meta, 'one')
  const count = () => entries().length
  // (a writer cannot delete the last version of a song, a stale version is a conflict: neither leaves an entry)
  assert.equal((await patch('writer', 's1', true, 1)).status, 403)
  assert.equal((await patch('admin', 's1', true, 7)).status, 409)
  assert.equal(count(), 1)
  assert.equal((await patch('admin', 's1', true, 1)).status, 200)
  assert.equal((await patch('admin', 's1', true, 2)).status, 200) // (already deleted: nothing changes)
  assert.equal((await patch('admin', 's1', false, 2)).status, 200)
  const rows = entries()
  assert.deepEqual(
    rows.map(each => [each.kind, each.actor, each.version]),
    [
      ['import', 'writer', 1],
      ['delete', 'admin', 2],
      ['restore', 'admin', 3],
    ]
  )
  // (the chart a song has when it is deleted or restored is the one it keeps: nothing to restore from but the same hash)
  assert.equal(new Set(rows.map(each => each.hash)).size, 1)
  for (const row of rows) assert.match(row.at, FULL_TIMESTAMP)
})

test('entries come out of the classifier and the id parser as the kinds say', () => {
  const side = {
    title: 't',
    ccli: null,
    key: null,
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: '',
    generator: null,
    contentHash: 'a',
  }
  assert.equal(classifyWrite(null, side).kind, 'import')
  assert.equal(classifyWrite(side, { ...side, contentHash: 'b', generator: 2 }).kind, 'regenerate')
  assert.equal(classifyWrite(side, { ...side, ccli: '1', licence: 'x' }).kind, 'edit')
  assert.ok(
    ['import', 'variant', 'edit', 'regenerate', 'rename', 'default'].every(kind =>
      (ACTIVITY_KINDS as readonly string[]).includes(kind)
    )
  )
  assert.equal(parseBatchId('01KC0000000000000000000000'), '01KC0000000000000000000000')
  for (const bad of [undefined, null, 5, '', 'short', '01KC000000000000000000000I'])
    assert.equal(parseBatchId(bad), null)
})
