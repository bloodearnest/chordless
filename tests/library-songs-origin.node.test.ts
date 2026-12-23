import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'
import { fillJson } from './json-size.ts'
import { libraryRequest } from './library-request.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

/** A library with a writer, and the Worker's song route over it (docs/DERIVED_CHARTS.md, "What is stored") */
async function setup() {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('writer', now)
  sql
    .prepare('INSERT INTO libraries (library_id, account_id, created_at) VALUES (?, ?, ?)')
    .run('library', 'writer', now)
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
        return value === undefined
          ? null
          : {
              text: async () => value,
              arrayBuffer: async () => new TextEncoder().encode(value).buffer,
              body: new Blob([value]).stream(),
            }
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
  } satisfies Env
  const send = async (method: string, path: string, body?: unknown, root = 'songs') =>
    libraryRequest(
      new Request(`https://example.test/api/libraries/library/${root}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: 'writer', sessionId: 's', email: 'writer@example.com' }, env)}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
  const meta = (over: Record<string, unknown> = {}) => ({
    songId: 'ccli-1',
    title: 'Holy',
    ccli: '1',
    key: 'G',
    licence: null,
    isDefault: true,
    variantOf: null,
    variantLabel: '',
    ...over,
  })
  const bundle = (over: Record<string, unknown> = {}) => ({
    format: 1,
    chordpro: '{title: Holy}\n[G]Holy',
    musicxml: null,
    ...over,
  })
  const put = (uuid: string, baseVersion: number | null, song: unknown, bundleValue: unknown) =>
    send('PUT', `/${uuid}`, { baseVersion, song, bundle: bundleValue })
  const read = async (uuid: string) =>
    (await (await send('GET', `/${uuid}/bundle`)).json()) as {
      song: Record<string, unknown>
      bundle: Record<string, unknown>
    }
  return { sql, now, objects, send, meta, bundle, put, read }
}

const DETECTION = {
  detector: 1,
  chart: 'abc',
  sheet: 'def',
  key: true,
  sections: [{ label: 'Verse', differences: 0, variations: 2 }],
}

test('a song keeps where it came from, how it was made and what was found of it, and says whether it has a lead sheet', async () => {
  const { meta, bundle, put, read, send } = await setup()
  const first = await put(
    'a',
    null,
    meta({ importSource: 'songselect', detection: DETECTION }),
    bundle({ musicxml: '<score-partwise/>' })
  )
  assert.equal(first.status, 201)
  const one = (await read('a')).song
  assert.equal(one.importSource, 'songselect')
  assert.equal(one.hasScore, true)
  assert.equal(one.generator, null)
  assert.deepEqual(one.detection, DETECTION)

  // a song made from a lead sheet says so
  assert.equal(
    (
      await put(
        'b',
        null,
        meta({
          songId: 'ccli-1',
          isDefault: false,
          variantOf: 'a',
          variantLabel: 'SongSelect Leadsheet',
          importSource: 'songselect-lead-sheet',
          generator: 3,
        }),
        bundle({ musicxml: '<score-partwise/>' })
      )
    ).status,
    201
  )
  const two = (await read('b')).song
  assert.equal(two.generator, 3)
  assert.equal(two.importSource, 'songselect-lead-sheet')

  // the list has them too
  const listed = (
    (await (await send('GET', '')).json()) as { songs: { songUuid: string; hasScore: boolean }[] }
  ).songs
  assert.deepEqual(
    listed.map(s => [s.songUuid, s.hasScore]),
    [
      ['a', true],
      ['b', true],
    ]
  )
})

test('a write that does not say them leaves them, one that says null clears them, and the lead sheet follows the bundle', async () => {
  const { meta, bundle, put, read } = await setup()
  await put(
    'a',
    null,
    meta({ importSource: 'songselect', generator: 2, detection: DETECTION }),
    bundle({ musicxml: '<score-partwise/>' })
  )
  // (an older app sends neither, and writes a new chart without a lead sheet)
  const changed = await put(
    'a',
    1,
    meta(),
    bundle({ chordpro: '{title: Holy}\n[A]Holy', musicxml: null })
  )
  assert.equal(changed.status, 200)
  const kept = (await read('a')).song
  assert.equal(kept.importSource, 'songselect')
  assert.equal(kept.generator, 2)
  assert.deepEqual(kept.detection, DETECTION)
  assert.equal(kept.hasScore, false)
  assert.equal(kept.version, 2)

  const cleared = await put(
    'a',
    2,
    meta({ importSource: null, generator: null, detection: null }),
    bundle({ chordpro: '{title: Holy}\n[A]Holy', musicxml: null })
  )
  assert.equal(cleared.status, 200)
  const none = (await read('a')).song
  assert.equal(none.importSource, null)
  assert.equal(none.generator, null)
  assert.equal(none.detection, null)
})

test('a write of what is already there changes nothing, and a song written before has none of them until it is written', async () => {
  const { sql, now, objects, send, meta, bundle, put, read } = await setup()
  // (a row as the code before wrote it)
  const old = bundle()
  const serialized = JSON.stringify(old)
  const hash = await sha256Hex(serialized)
  sql
    .prepare(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, ccli, song_key, is_default, content_hash, bundle_ref, version, modified_at)
      VALUES ('library', 'old', 'ccli-1', 'Holy', '1', 'G', 1, ?, ?, 1, ?)`)
    .run(hash, `library/library/songs/old/${hash}.json`, now)
  objects.set(`library/library/songs/old/${hash}.json`, serialized)
  // (read before it is written: no lead sheet flag is recorded, nor any of the others)
  assert.equal(
    ((await (await send('GET', '')).json()) as { songs: { hasScore: unknown }[] }).songs[0]
      ?.hasScore,
    null
  )
  const before = (await put('old', 1, meta(), old)).status
  assert.equal(before, 200)
  // it had no lead sheet recorded; writing it records that, and is a change
  assert.equal((await read('old')).song.version, 2)
  assert.equal((await read('old')).song.hasScore, false)
  // the same again is no change
  assert.equal((await put('old', 2, meta(), old)).status, 200)
  assert.equal((await read('old')).song.version, 2)
  assert.equal(
    sql.prepare("SELECT import_source FROM library_songs WHERE song_uuid = 'old'").get()
      ?.import_source,
    null
  )
})

test('what is not a valid origin, generator or detection is refused', async () => {
  const { meta, bundle, put } = await setup()
  for (const over of [
    { importSource: 'Bad!' },
    { importSource: '' },
    { importSource: 5 },
    { generator: 0 },
    { generator: 1.5 },
    { generator: 10000 },
    { detection: [] },
    { detection: 'text' },
    { detection: { big: 'x'.repeat(33 * 1024) } },
  ])
    assert.equal(
      (await put('a', null, meta(over), bundle())).status,
      400,
      JSON.stringify(over).slice(0, 40)
    )
})

// A song's form (docs/RECONCILE.md, "Storage and sync"): kept with the row as detection is, not in the bundle
const FORM = {
  v: 1,
  made: { chart: 'c'.repeat(64), sheet: null, by: 1 },
  sections: [
    {
      id: '01JZ00000000000000000000AA',
      kind: 'verse',
      name: 'Verse 1',
      words: true,
      chart: [],
      sheet: [],
    },
  ],
  flow: { steps: ['01JZ00000000000000000000AA'], from: 'guess', confirmed: false },
  split: null,
}

test('a song keeps its form: left as it is by a write that does not send it, changed by one that does, cleared by null', async () => {
  const { sql, meta, bundle, put, read } = await setup()
  assert.equal((await put('a', null, meta({ form: FORM }), bundle())).status, 201)
  assert.deepEqual((await read('a')).song.form, FORM)
  // (an older app, or a write of something else, does not send it: it stays)
  assert.equal((await put('a', 1, meta({ title: 'Holy, holy' }), bundle())).status, 200)
  assert.deepEqual((await read('a')).song.form, FORM)
  // (the form alone changed is a change; the same again is none)
  const confirmed = { ...FORM, flow: { ...FORM.flow, from: 'person', confirmed: true } }
  assert.equal(
    (await put('a', 2, meta({ title: 'Holy, holy', form: confirmed }), bundle())).status,
    200
  )
  assert.deepEqual((await read('a')).song.form, confirmed)
  assert.equal((await read('a')).song.version, 3)
  assert.equal(
    (await put('a', 3, meta({ title: 'Holy, holy', form: confirmed }), bundle())).status,
    200
  )
  assert.equal((await read('a')).song.version, 3)
  // (it is the row's, not the bundle's: the bundle is what was imported)
  const ref = sql
    .prepare("SELECT bundle_ref FROM library_songs WHERE song_uuid = 'a'")
    .get()?.bundle_ref
  assert.ok(typeof ref === 'string')
  assert.equal((await put('a', 3, meta({ title: 'Holy, holy', form: null }), bundle())).status, 200)
  assert.equal((await read('a')).song.form, null)
  assert.equal(
    sql.prepare("SELECT bundle_ref FROM library_songs WHERE song_uuid = 'a'").get()?.bundle_ref,
    ref
  )
})

test('a form that is not an object of a sensible size is refused', async () => {
  const { meta, bundle, put } = await setup()
  for (const form of [[], 'text', 5, { big: 'x'.repeat(33 * 1024) }])
    assert.equal(
      (await put('a', null, meta({ form }), bundle())).status,
      400,
      JSON.stringify(form).slice(0, 40)
    )
})

test('a bundle keeps the text before an edit, with the hash of it, and has both or neither', async () => {
  const { meta, bundle, put, read } = await setup()
  const edited = bundle({
    chordpro: '{title: Holy}\n[A]Holy',
    base: '{title: Holy}\n[G]Holy',
    editedFrom: 'a1b2c3',
  })
  assert.equal((await put('a', null, meta(), edited)).status, 201)
  assert.deepEqual((await read('a')).bundle, edited)
  assert.equal((await put('b', null, meta(), bundle({ base: 'text' }))).status, 400)
  assert.equal((await put('b', null, meta(), bundle({ editedFrom: 'a1b2c3' }))).status, 400)
  assert.equal((await put('b', null, meta(), bundle({ base: 5, editedFrom: 'x' }))).status, 400)
  assert.equal((await put('b', null, meta(), bundle({ base: 'text', editedFrom: '' }))).status, 400)
  assert.equal(
    (await put('b', null, meta(), bundle({ base: 'text', editedFrom: 'x'.repeat(129) }))).status,
    400
  )
})

test('song upload keeps the original bundle field order and fields from newer clients', async () => {
  const { meta, put, objects, read } = await setup()
  const sent = {
    musicxml: null,
    extra: { label: 'refrain' },
    chordpro: '{title: Alleluia}\n[G]Alléluia',
    format: 1,
  }
  const serialized = JSON.stringify(sent)
  assert.equal((await put('a', null, meta(), sent)).status, 201)
  assert.deepEqual([...objects.values()], [serialized])
  const saved = await read('a')
  assert.equal(saved.song.contentHash, await sha256Hex(serialized))
  assert.deepEqual(saved.bundle, sent)
  assert.equal((await put('a', 1, meta(), sent)).status, 200)
  assert.equal((await read('a')).song.version, 1)
})

test('invalid metadata takes precedence over a bad bundle and neither reaches storage', async () => {
  const { meta, bundle, put, objects, sql } = await setup()
  assert.equal((await put('a', null, null, bundle())).status, 400)
  for (const over of [
    { songId: '' },
    { songId: 'x'.repeat(201) },
    { title: 'x'.repeat(2001) },
    { variantLabel: 'x'.repeat(201) },
    { isDefault: 1 },
    { ccli: 123 },
    { key: false },
    { licence: {} },
    { variantOf: [] },
  ]) {
    const response = await put('a', null, meta(over), bundle({ format: 2 }))
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: 'Invalid song metadata' })
  }
  assert.equal(objects.size, 0)
  assert.equal(sql.prepare('SELECT count(*) AS n FROM library_songs').get()?.n, 0)
})

test('form and detection each accept 32 KiB of UTF-8 JSON and refuse one byte more', async () => {
  const { meta, bundle, put, read } = await setup()
  const text = fillJson(32 * 1024, text => ({ text }))
  const fields = { form: { text }, detection: { text } }
  assert.equal((await put('a', null, meta(fields), bundle())).status, 201)
  for (const field of ['form', 'detection']) {
    const changed = { ...fields, [field]: { text: `${text}x` } }
    assert.equal((await put('a', 1, meta(changed), bundle())).status, 400, field)
  }
  assert.equal((await read('a')).song.version, 1)
})

test('the creators say who added a song and when, not who changed it since, and nothing where its history does not have that', async () => {
  const { sql, now, meta, bundle, put, send } = await setup()
  sql.prepare('UPDATE accounts SET name = ? WHERE account_id = ?').run('Ann', 'writer')
  const other = (songId: string) => meta({ songId, ccli: null })
  await put('a', null, meta(), bundle())
  await put('a', 1, meta(), bundle({ chordpro: '{title: Holy}\n[A]Holy' }))
  await put('b', null, other('title-b'), bundle())
  await put('c', null, other('title-c'), bundle())
  await put('d', null, other('title-d'), bundle())
  const added = sql.prepare("SELECT MIN(at) AS at FROM activity WHERE song_uuid = 'a'").get()
  // (b is older than the history, c has none at all, and whoever added d has gone)
  sql
    .prepare("UPDATE activity SET kind = 'baseline', actor_account_id = NULL WHERE song_uuid = 'b'")
    .run()
  sql.prepare("DELETE FROM activity WHERE song_uuid = 'c'").run()
  sql.prepare("UPDATE activity SET actor_account_id = NULL, at = ? WHERE song_uuid = 'd'").run(now)

  await put('e', null, other('title-e'), bundle())
  await put('f', null, other('title-f'), bundle())
  await put('g', null, other('title-g'), bundle())
  // (f is older than the history too, but who added it was told since; g has lost its first entries)
  sql
    .prepare(
      "UPDATE activity SET kind = 'baseline', actor_account_id = 'writer' WHERE song_uuid = 'f'"
    )
    .run()
  sql.prepare("UPDATE activity SET version = 2 WHERE song_uuid = 'g'").run()
  // (and so is h, and when it was added was told too)
  await put('h', null, other('title-h'), bundle())
  sql
    .prepare(
      "UPDATE activity SET kind = 'baseline', actor_account_id = 'writer', summary = ? WHERE song_uuid = 'h'"
    )
    .run(JSON.stringify({ addedAt: '2022-04-10T12:00:00.000Z' }))
  await send('PATCH', '/e', { baseVersion: 1, deleted: true })
  const answer = await send('GET', '', undefined, 'song-creators')
  assert.deepEqual(await answer.json(), {
    creators: [
      { songUuid: 'a', at: added?.at, by: 'Ann' },
      { songUuid: 'd', at: now, by: null },
      { songUuid: 'f', at: null, by: 'Ann' },
      { songUuid: 'h', at: '2022-04-10T12:00:00.000Z', by: 'Ann' },
    ],
  })
})
