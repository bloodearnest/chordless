/** What an app is too old to know, and leaves out, is put back by the Worker; what it knows and leaves out was taken out (worker/src/put-back.ts) */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { ADDED_IN, DATA_VERSION, DATA_VERSION_HEADER } from '../src/js/sync/data-version.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import type { Env } from '../worker/src/env.ts'
import { MAX_KEPT_BYTES } from '../worker/src/kept-fields.ts'
import { putBack } from '../worker/src/put-back.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { modelRequest } from './contract-request.ts'
import { BUNDLE, OVERLAYS, SETLIST } from './everything.ts'
import { setup } from './library-activity-setup.ts'

/** As if these fields came with the next version */
const NEXT = DATA_VERSION + 1
const LATER = {
  'setlist.body.colour': NEXT,
  'setlist.songs.*.extra.structure.loops': NEXT,
  'setlist.songs.*.annotations.*.pinned': NEXT,
  'overlays.setlists.*.drawings': NEXT,
}
const listed = ADDED_IN as Record<string, number>
afterEach(() => {
  for (const path of Object.keys(LATER)) delete listed[path]
})

const [first, second] = SETLIST.songs
assert.ok(first && second)
const withLoops = (song: typeof first, loops: number) => ({
  ...song,
  extra: { structure: { ...(song.extra.structure as object), loops } },
  annotations: song.annotations.map(each => ({ ...(each as object), pinned: true })),
})

test('fields are put back where they were, by the song and the cue they are of, whatever the order', () => {
  const stored = {
    ...SETLIST,
    body: { ...SETLIST.body, colour: 'red' },
    songs: [withLoops(first, 1), withLoops(second, 2)],
  }
  const third = { ...first, songId: 'c' }
  const sent = { ...SETLIST, name: 'Evening', songs: [third, second, { ...first, key: 'E' }] }
  assert.deepEqual(putBack('setlist', stored, sent, DATA_VERSION, LATER), {
    ...stored,
    name: 'Evening',
    songs: [third, withLoops(second, 2), { ...withLoops(first, 1), key: 'E' }],
  })
  assert.equal(putBack('setlist', stored, sent, NEXT, LATER), sent, 'it knows them: taken out')
  assert.equal(putBack('setlist', SETLIST, sent, 0, LATER), sent, 'there are none')
  assert.equal(putBack('setlist', null, sent, 0, LATER), sent, 'it is new')
  // One that was changed is as it was sent, and nothing is made to put one in
  const changed = { ...SETLIST, body: { colour: null }, songs: [{ songId: 'a', extra: {} }, {}, 7] }
  assert.equal(putBack('setlist', stored, changed, 0, LATER), changed)
})

/** A team of the church, with the writer on it */
const withTeam = (sql: Awaited<ReturnType<typeof server>>['sql']) =>
  sql.exec(`INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id)
      VALUES ('team', 'T', 'admin', 'admin@example.com', 't', 't', 'church');
    INSERT INTO followed_teams (account_id, space_id) VALUES ('writer', 'team')`)

async function server() {
  const { env, sql, meta, objects } = setup()
  const token = await signAccessToken(
    { accountId: 'writer', sessionId: 's', email: 'writer@example.com' },
    env as Env
  )
  const ask = async (method: string, path: string, known: number, body?: unknown) => {
    const response = await modelRequest(
      new Request(`https://example.test${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(known ? { [DATA_VERSION_HEADER]: String(known) } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env as Env
    )
    return { status: response.status, body: await response.json() }
  }
  return { ask, sql, meta, objects }
}

test('a song keeps what an older app left out of it, which is told the hash of what it sent', async () => {
  const { ask, meta, objects } = await server()
  const path = '/api/v2/libraries/mine/songs/s1'
  const put = (known: number, baseVersion: number | null, bundle: object) =>
    ask('PUT', path, known, { baseVersion, song: meta, bundle })
  const stored = async () => (await ask('GET', `${path}/bundle`, 1)).body
  assert.equal((await put(1, null, BUNDLE)).status, 201)

  const { baseMusicxml: _notKnown, ...older } = { ...BUNDLE, chordpro: '{title: Song}\n[D]Holy' }
  const sentHash = await sha256Hex(JSON.stringify(older))
  const saved = await put(0, 1, older)
  assert.deepEqual([saved.status, saved.body.song.version], [200, 2])
  assert.equal(saved.body.song.contentHash, sentHash)
  const whole = await stored()
  assert.deepEqual(whole.bundle, { ...BUNDLE, chordpro: older.chordpro })
  assert.equal(whole.song.contentHash, await sha256Hex(JSON.stringify(whole.bundle)))

  // Sent again, it is what there is: no new version, and the same answer
  const again = await put(0, 2, older)
  assert.deepEqual([again.body.song.version, again.body.song.contentHash], [2, sentHash])

  // What cannot be read cannot be put back: nothing is written, and it is sent again later
  const kept = new Map(objects)
  objects.clear()
  assert.equal((await put(0, 2, { ...older, chordpro: 'x' })).status, 503)
  for (const [key, value] of kept) objects.set(key, value)
  assert.equal((await stored()).song.version, 2)

  // An app that knows of it takes it out
  assert.equal((await put(1, 2, older)).status, 200)
  assert.deepEqual((await stored()).bundle, older)
})

for (const [whose, library, write, read] of [
  ['a person', 'mine', '/api/v2/account/setlists/batch', '/api/v2/account/setlists'],
  ['a church team', 'lib', '/api/v2/teams/team/batch', '/api/v2/teams/team/data'],
] as const)
  test(`a setlist of ${whose} keeps what an older app left out`, async () => {
    Object.assign(listed, LATER)
    const { ask, sql } = await server()
    for (const id of ['a', 'b'])
      sql
        .prepare(
          "INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, ?, ?, 'S', 1, 't')"
        )
        .run(library, `uuid-${id}`, id)
    withTeam(sql)
    const put = (known: number, baseVersion: number | null, record: object) =>
      ask('POST', write, known, {
        ops: [{ kind: 'setlist', op: 'put', id: 'sunday', baseVersion, record }],
      })
    const stored = async () => (await ask('GET', read, 1)).body.setlists[0]
    const newer = { ...SETLIST, songs: [withLoops(first, 1), second], body: { colour: 'red' } }
    await put(NEXT, null, newer)
    const saved = await put(DATA_VERSION, 1, { ...SETLIST, body: {}, name: 'Evening' })
    assert.deepEqual(saved.body, { results: [{ status: 'ok', version: 2 }] })
    const after = await stored()
    assert.equal(after.name, 'Evening')
    assert.deepEqual(after.body, newer.body)
    assert.deepEqual(after.songs, newer.songs)
    await put(NEXT, 2, SETLIST)
    assert.deepEqual((await stored()).songs, SETLIST.songs)
  })

for (const [whose, library, write, read] of [
  ['a person', 'mine', '/api/v2/account/setlists/batch', '/api/v2/account/setlists'],
  ['a church team', 'lib', '/api/v2/teams/team/batch', '/api/v2/teams/team/data'],
] as const)
  test(`a setlist of ${whose} keeps what the Worker has no column for, until its sender says otherwise`, async () => {
    const { ask, sql } = await server()
    withTeam(sql)
    sql
      .prepare(
        "INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, 'uuid-a', 'a', 'S', 1, 't')"
      )
      .run(library)
    const plain = { ...SETLIST, songs: [first] }
    let version: number | null = null
    const put = async (record: object) => {
      const { body } = await ask('POST', write, 0, {
        ops: [{ kind: 'setlist', op: 'put', id: 'sunday', baseVersion: version, record }],
      })
      if (body.results[0].status === 'ok') version = body.results[0].version
      return body.results[0]
    }
    const later = async () => (await ask('GET', read, 0)).body.setlists[0].later
    await put({ ...plain, later: { deep: [1] } })
    assert.deepEqual(await later(), { deep: [1] })
    await put({ ...plain, name: 'Evening' })
    assert.deepEqual(await later(), { deep: [1] }, 'left out by an app that drops it')
    await put({ ...plain, later: null })
    assert.equal(await later(), null)
    const refused = await put({ ...plain, later: 'x'.repeat(MAX_KEPT_BYTES) })
    assert.equal(refused.status, 'invalid')
    assert.match(refused.error, /at most 32768 bytes/)
  })

test('a song keeps the details the Worker has no column for, each until it is sent again', async () => {
  const { ask, meta } = await server()
  const path = '/api/v2/libraries/mine/songs/s1'
  const put = (baseVersion: number | null, details: object) =>
    ask('PUT', path, 0, { baseVersion, song: { ...meta, ...details }, bundle: BUNDLE })
  const listed = async () => (await ask('GET', '/api/v2/libraries/mine/songs', 0)).body.songs[0]
  await put(null, { mood: 'quiet', tags: ['a'] })
  assert.deepEqual([(await listed()).mood, (await listed()).tags], ['quiet', ['a']])
  assert.equal((await put(1, {})).body.song.version, 1, 'left out: nothing is changed')
  await put(1, { title: 'Another', tags: null })
  const after = await listed()
  assert.deepEqual(
    [after.title, after.mood, after.tags, after.version],
    ['Another', 'quiet', null, 2]
  )
  // (what the Worker says of a song is not taken from a sender)
  await put(2, { title: 'Another', version: 9, hasScore: false, deletedAt: 'never' })
  assert.deepEqual(await listed(), after)
  assert.equal((await put(2, { mood: 'x'.repeat(MAX_KEPT_BYTES) })).status, 400)
})

test('what a person keeps for a setlist keeps what an older app left out; a deletion is one', async () => {
  Object.assign(listed, LATER)
  const { ask, sql } = await server()
  sql.exec(`INSERT INTO setlists (setlist_id, account_id, date, time, type, name, created_at, modified_at)
    VALUES ('sunday', 'writer', '2026-12-06', '', '', 'S', 't', 't')`)
  const keep = (known: number, baseVersion: number, body: object) =>
    ask('PUT', '/api/v2/account/overlays', known, { baseVersion, body })
  const overlay = async () =>
    (await ask('GET', '/api/v2/account/overlays', 1)).body.body.setlists.sunday
  const drawn = { ...OVERLAYS.setlists.sunday, drawings: [1] }
  await keep(NEXT, 0, { setlists: { sunday: drawn } })
  await keep(DATA_VERSION, 1, OVERLAYS)
  assert.deepEqual(await overlay(), drawn)
  await keep(DATA_VERSION, 2, { setlists: { sunday: {} } })
  assert.deepEqual(await overlay(), {})
})
