import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { removeEndedShares } from '../worker/src/shares.ts'
import { contractRequest, modelRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'
import { nameVersionColumns } from './rename-version-columns.ts'

/** A song of a setlist as the Worker keeps it: `parseSetlist` gives it every field */
const entry = (songUuid: string, title: string, key: string, tempo: number | null = null) => ({
  songUuid,
  songId: `title-${songUuid}`,
  title,
  ccli: null,
  key,
  tempo,
  notes: '',
  annotations: [],
  extra: {},
})

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
const T = '2026-11-25T10:00:00.000Z'

function rig(dispatch = contractRequest) {
  const { db, sql } = d1Db()
  const run = (text: string, ...values: (string | null)[]) => sql.prepare(text).run(...values)
  for (const id of ['leader', 'reader', 'writer', 'other'])
    run('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)', id, T)
  run(
    `INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at) VALUES ('c', 'C', 'GB', 'York', '{}', ?, ?)`,
    T,
    T
  )
  run(
    `INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id) VALUES ('team', 'T', 'leader', 'l@example.com', ?, ?, 'c')`,
    T,
    T
  )
  for (const [account, role] of [
    ['leader', 'admin'],
    ['writer', 'writer'],
    ['reader', 'reader'],
  ])
    run(
      'INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, ?, ?, ?)',
      'c',
      account,
      role,
      T
    )
  const setlist = (id: string, team: string | null, account: string | null, date: string) =>
    run(
      `INSERT INTO setlists (setlist_id, space_id, account_id, date, time, type, name, created_at, modified_at) VALUES (?, ?, ?, ?, '', '', 'Sunday', ?, ?)`,
      id,
      team,
      account,
      date,
      T,
      T
    )
  // (a service far ahead, so that a share's end is two weeks after it, not a day from whenever the test runs)
  setlist('team-set', 'team', null, '2098-12-06')
  run(
    `UPDATE setlists SET leader_id = 'leader', songs = ?, created_by = 'l@example.com', body = '{"share":"secret"}', version = version + 1 WHERE setlist_id = 'team-set'`,
    JSON.stringify([entry('holy', 'Holy', 'D', 80), entry('draft', 'Draft', 'G')])
  )
  setlist('mine', null, 'other', '2020-01-01')
  run(
    `UPDATE setlists SET leader_name = 'Me', songs = ?, version = version + 1 WHERE setlist_id = 'mine'`,
    JSON.stringify([entry('mine-song', 'Mine', 'C')])
  )
  run(`INSERT INTO libraries (library_id, church_id, created_at) VALUES ('church-lib', 'c', ?)`, T)
  run(
    `INSERT INTO libraries (library_id, account_id, created_at) VALUES ('own-lib', 'other', ?)`,
    T
  )
  const song = (library: string, uuid: string, title: string, bundleRef: string | null) =>
    run(
      `INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, bundle_ref, modified_at) VALUES (?, ?, ?, ?, 1, ?, ?)`,
      library,
      uuid,
      `title-${uuid}`,
      title,
      bundleRef,
      T
    )
  song('church-lib', 'holy', 'Holy', 'lib/holy.json')
  song('church-lib', 'draft', 'Draft', null)
  song('own-lib', 'mine-song', 'Mine', 'lib/mine.json')
  const objects = new Map<string, string>([
    ['lib/holy.json', JSON.stringify({ format: 1, chordpro: '{title: Holy}', musicxml: null })],
    [
      'lib/mine.json',
      JSON.stringify({ format: 1, chordpro: '{title: Mine}', musicxml: '<score/>' }),
    ],
  ])
  const env = {
    DB: db,
    SONG_BUCKET: {
      async list({ prefix }: { prefix: string }) {
        return {
          objects: [...objects.keys()]
            .filter(k => k.startsWith(prefix))
            .map(k => ({ key: k, size: 1 })),
        }
      },
      async get(objectKey: string) {
        const value = objects.get(objectKey)
        return value === undefined
          ? null
          : {
              text: async () => value,
              arrayBuffer: async () => new ArrayBuffer(0),
              body: new Blob([value]).stream(),
            }
      },
      async put(objectKey: string, value: string | ArrayBuffer | Blob) {
        objects.set(objectKey, String(value))
      },
      async delete(keys: string[]) {
        for (const each of keys) objects.delete(each)
      },
    },
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
  } satisfies Env
  const send = async (
    who: string | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ) => {
    const request = new Request(`https://example.test${path}`, {
      method,
      headers: {
        ...(who === null
          ? {}
          : {
              Authorization: `Bearer ${await signAccessToken({ accountId: who, sessionId: 's', email: `${who}@example.com` }, env)}`,
            }),
        'Content-Type': 'application/json',
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return dispatch(request, env)
  }
  return { db, sql, env, objects, send }
}

test('a direct setlist link locates a setlist only for someone who can read it', async () => {
  const { send, sql, env } = rig()
  const team = '/api/setlists/team-set/access'
  const personal = '/api/setlists/mine/access'
  const anonymous = await send(null, 'GET', team)
  assert.equal(anonymous.status, 401)
  assert.equal(anonymous.headers.get('Cache-Control'), 'private, no-store')
  const unavailable = await contractRequest(new Request(`https://example.test${team}`), {
    ...env,
    DB: undefined,
  })
  assert.equal(unavailable.status, 503)
  assert.equal((await send('other', 'GET', team)).status, 404)
  const member = await send('reader', 'GET', team)
  assert.equal(member.headers.get('Cache-Control'), 'private, no-store')
  assert.deepEqual(await member.json(), { teamId: 'team' })
  assert.equal((await send('reader', 'GET', personal)).status, 404)
  assert.deepEqual(await (await send('other', 'GET', personal)).json(), { teamId: null })
  sql.prepare("DELETE FROM church_members WHERE account_id = 'reader'").run()
  assert.equal((await send('reader', 'GET', team)).status, 404)
})

test('shares use the current service date for lookups, cleanup and renewal, and a 304 reads no chart', async () => {
  const { send, sql, db, env } = rig()
  const made = await send('writer', 'POST', '/api/shares', { setlistId: 'team-set' })
  const { shareId } = (await made.json()) as { shareId: string }
  sql.prepare("UPDATE shares SET expires_at = '2000-01-01T00:00:00.000Z'").run()
  sql
    .prepare(
      "UPDATE setlists SET date = '2099-01-01', version = version + 1 WHERE setlist_id = 'team-set'"
    )
    .run()
  const lookup = await send('writer', 'GET', '/api/shares?setlistId=team-set')
  assert.equal(
    ((await lookup.json()) as { expiresAt: string }).expiresAt,
    '2099-01-15T23:59:59.999Z'
  )
  assert.equal(await removeEndedShares(db), 0)
  const first = await send(null, 'GET', `/api/shares/${shareId}`)
  const headers = { 'If-None-Match': first.headers.get('ETag') ?? '' }
  let reads = 0
  const get = env.SONG_BUCKET.get
  env.SONG_BUCKET.get = key => {
    reads++
    return get(key)
  }
  assert.equal((await send(null, 'GET', `/api/shares/${shareId}`, undefined, headers)).status, 304)
  assert.equal(reads, 0)
  sql.prepare("UPDATE accounts SET name = 'Pat' WHERE account_id = 'leader'").run()
  assert.equal((await send(null, 'GET', `/api/shares/${shareId}`, undefined, headers)).status, 200)
  assert.ok(reads > 0)
  sql
    .prepare(
      "UPDATE setlists SET date = '2000-01-01', version = version + 1 WHERE setlist_id = 'team-set'"
    )
    .run()
  const fresh = await send('writer', 'POST', '/api/shares', { setlistId: 'team-set' })
  assert.equal(fresh.status, 201)
  assert.notEqual(((await fresh.json()) as { shareId: string }).shareId, shareId)
})

test('a leader shares a setlist by a link anyone can open, until it ends', async () => {
  const { sql, send } = rig()

  // Who may make one, and what is said to anything in between
  assert.equal((await send(null, 'POST', '/api/shares', { setlistId: 'team-set' })).status, 401)
  assert.equal(
    (await send('reader', 'POST', '/api/shares', { setlistId: 'team-set' })).status,
    404,
    'a reader cannot write it'
  )
  assert.equal(
    (await send('other', 'POST', '/api/shares', { setlistId: 'team-set' })).status,
    404,
    'not in the church'
  )
  assert.equal((await send('leader', 'POST', '/api/shares', { setlistId: 'nope' })).status, 404)
  assert.equal(
    (await send('leader', 'POST', '/api/shares', { setlistId: 5 })).status,
    400,
    'not an id'
  )
  assert.equal((await send('leader', 'POST', '/api/shares', { setlistId: '../x' })).status, 400)
  assert.equal((await send('leader', 'GET', '/api/shares')).status, 404, 'no setlist named')
  assert.equal((await send('leader', 'PATCH', '/api/shares')).status, 404)

  // A writer makes one: a long unguessable id, ending two weeks after the setlist's date
  const made = await send('writer', 'POST', '/api/shares', { setlistId: 'team-set' })
  assert.equal(made.status, 201)
  const share = (await made.json()) as { shareId: string; expiresAt: string }
  assert.match(share.shareId, /^sh_[A-Za-z0-9_-]{22}$/)
  assert.equal(share.expiresAt, '2098-12-20T23:59:59.999Z')
  assert.equal(made.headers.get('Cache-Control'), 'private, no-store')

  // One live share a setlist, which the leader is told about
  const again = await send('leader', 'POST', '/api/shares', { setlistId: 'team-set' })
  assert.equal(again.status, 409)
  assert.equal(((await again.json()) as { shareId: string }).shareId, share.shareId)
  const found = await send('leader', 'GET', '/api/shares?setlistId=team-set')
  assert.equal(((await found.json()) as { shareId: string }).shareId, share.shareId)
  assert.equal((await send('reader', 'GET', '/api/shares?setlistId=team-set')).status, 404)
  assert.equal((await send('leader', 'GET', '/api/shares?setlistId=../x')).status, 404)

  // Anyone with the link reads the setlist and its songs as they are, with no sign-in
  const read = await send(null, 'GET', `/api/shares/${share.shareId}`)
  assert.equal(read.status, 200)
  const shown = (await read.json()) as {
    shareId: string
    expiresAt: string
    setlist: Record<string, unknown>
    songs: { songUuid: string; title: string; bundle: unknown }[]
  }
  assert.equal(shown.shareId, share.shareId)
  assert.equal(shown.expiresAt, share.expiresAt)
  assert.deepEqual(Object.keys(shown.setlist).sort(), [
    'date',
    'leader',
    'name',
    'setlistId',
    'songs',
    'time',
    'type',
  ])
  assert.equal(shown.setlist.leader, null, 'an account with no name shows none')
  assert.deepEqual(
    (shown.setlist.songs as { title: string }[]).map(each => each.title),
    ['Holy', 'Draft']
  )
  assert.deepEqual(shown.songs.map(each => [each.songUuid, each.bundle]).sort(), [
    ['draft', null],
    ['holy', { format: 1, chordpro: '{title: Holy}', musicxml: null }],
  ])
  assert.doesNotMatch(
    JSON.stringify(shown),
    /secret|l@example|createdBy|leaderId/,
    'nothing of the church’s own'
  )
  assert.equal(read.headers.get('Cache-Control'), 'no-cache')
  assert.equal(read.headers.get('X-Robots-Tag'), 'noindex, nofollow')
  const etag = read.headers.get('ETag') ?? ''
  assert.match(etag, /^"[0-9a-f]{32}"$/)
  assert.equal(
    (await send(null, 'GET', `/api/shares/${share.shareId}`, undefined, { 'If-None-Match': etag }))
      .status,
    304
  )
  assert.equal(
    (await send(null, 'GET', '/api/shares/sh_aaaaaaaaaaaaaaaaaaaaaa')).status,
    404,
    'a link that never was'
  )

  // The link is never updated: a change to the setlist or a song is what is read next, and the old copy is out of date
  sql
    .prepare(
      "UPDATE setlists SET name = 'Evening', version = version + 1 WHERE setlist_id = 'team-set'"
    )
    .run()
  const changed = await send(null, 'GET', `/api/shares/${share.shareId}`, undefined, {
    'If-None-Match': etag,
  })
  assert.equal(changed.status, 200)
  assert.equal(((await changed.json()) as { setlist: { name: string } }).setlist.name, 'Evening')
  const etag2 = changed.headers.get('ETag') ?? ''
  assert.notEqual(etag2, etag)
  sql
    .prepare(
      "UPDATE library_songs SET title = 'Holy!', version = version + 1 WHERE song_uuid = 'holy'"
    )
    .run()
  assert.equal(
    (await send(null, 'GET', `/api/shares/${share.shareId}`, undefined, { 'If-None-Match': etag2 }))
      .status,
    200
  )

  // The leader's name, from the account, when it has one
  sql.prepare("UPDATE accounts SET name = 'Pat' WHERE account_id = 'leader'").run()
  assert.equal(
    (
      (await (await send(null, 'GET', `/api/shares/${share.shareId}`)).json()) as {
        setlist: { leader: string }
      }
    ).setlist.leader,
    'Pat'
  )

  // The leader's note goes with it, and nothing else that is in the body does
  const sharedSetlist = async () =>
    (
      (await (await send(null, 'GET', `/api/shares/${share.shareId}`)).json()) as {
        setlist: Record<string, unknown>
      }
    ).setlist
  assert.equal('note' in (await sharedSetlist()), false)
  sql
    .prepare(
      `UPDATE setlists SET body = '{"share":"secret","note":"Practice at 9"}', version = version + 1 WHERE setlist_id = 'team-set'`
    )
    .run()
  const noted = await sharedSetlist()
  assert.equal(noted.note, 'Practice at 9')
  assert.equal(JSON.stringify(noted).includes('secret'), false)

  // A setlist moved to a later date moves the end with it
  sql
    .prepare(
      "UPDATE setlists SET date = '2098-12-13', version = version + 1 WHERE setlist_id = 'team-set'"
    )
    .run()
  assert.equal(
    (
      (await (await send(null, 'GET', `/api/shares/${share.shareId}`)).json()) as {
        expiresAt: string
      }
    ).expiresAt,
    '2098-12-27T23:59:59.999Z'
  )

  sql
    .prepare('UPDATE library_songs SET deleted_at = ?, version = version + 1 WHERE song_uuid = ?')
    .run(T, 'holy')
  const stillShared = await send(null, 'GET', `/api/shares/${share.shareId}`)
  const stillShown = (await stillShared.json()) as {
    songs: { songUuid: string; deletedChart?: boolean; bundle: unknown }[]
  }
  const holy = stillShown.songs.find(song => song.songUuid === 'holy')
  assert.equal(holy?.deletedChart, true)
  assert.ok(holy?.bundle)

  // Stopped: gone at once, whenever the cleanup runs
  assert.equal((await send('reader', 'DELETE', `/api/shares/${share.shareId}`)).status, 404)
  assert.equal((await send('leader', 'DELETE', `/api/shares/${share.shareId}`)).status, 204)
  assert.equal((await send(null, 'GET', `/api/shares/${share.shareId}`)).status, 410)
  assert.equal(
    (await send('leader', 'DELETE', `/api/shares/${share.shareId}`)).status,
    204,
    'again is harmless'
  )
  assert.equal((await send('leader', 'GET', '/api/shares?setlistId=team-set')).status, 404)
  assert.equal(
    (await send('leader', 'POST', `/api/shares/${share.shareId}`, {})).status,
    404,
    'nothing is posted to a share'
  )

  // The setlist can be shared again, by a new link
  const next = (await (
    await send('leader', 'POST', '/api/shares', { setlistId: 'team-set' })
  ).json()) as { shareId: string }
  assert.notEqual(next.shareId, share.shareId)

  // A person's own setlist, whose date long passed: a day from now, not dead on arrival; its leader is a name
  const own = await send('other', 'POST', '/api/shares', { setlistId: 'mine' })
  const ownShare = (await own.json()) as { shareId: string; expiresAt: string }
  const days = (Date.parse(ownShare.expiresAt) - Date.now()) / 86_400_000
  assert.ok(days > 0.99 && days <= 1, `${days}`)
  const mine = (await (await send(null, 'GET', `/api/shares/${ownShare.shareId}`)).json()) as {
    setlist: { leader: string }
    songs: { bundle: { musicxml: string } }[]
  }
  assert.equal(mine.setlist.leader, 'Me')
  assert.equal(mine.songs[0].bundle.musicxml, '<score/>')
  sql
    .prepare('UPDATE shares SET expires_at = ? WHERE share_id = ?')
    .run('2020-01-01T00:00:00.000Z', ownShare.shareId)
  assert.equal(
    (await send(null, 'GET', `/api/shares/${ownShare.shareId}`)).status,
    410,
    'ended by its date'
  )
  assert.equal((await send('other', 'GET', '/api/shares?setlistId=mine')).status, 404)

  // (a personal setlist of someone with no library has no songs to show: there is nothing to read)
  sql
    .prepare(
      "INSERT INTO setlists (setlist_id, account_id, date, time, type, name, created_at, modified_at) VALUES ('bare', 'reader', '2026-12-01', '', '', 'Bare', ?, ?)"
    )
    .run(T, T)
  const bare = (await (
    await send('reader', 'POST', '/api/shares', { setlistId: 'bare' })
  ).json()) as { shareId: string }
  assert.equal((await send(null, 'GET', `/api/shares/${bare.shareId}`)).status, 404)

  // A setlist with no songs, and a share whose setlist is gone
  sql
    .prepare(
      "UPDATE setlists SET songs = '[]', version = version + 1 WHERE setlist_id = 'team-set'"
    )
    .run()
  assert.deepEqual(
    (
      (await (await send(null, 'GET', `/api/shares/${next.shareId}`)).json()) as {
        songs: unknown[]
      }
    ).songs,
    []
  )
  sql.prepare("DELETE FROM setlists WHERE setlist_id = 'team-set'").run()
  assert.equal(
    (await send(null, 'GET', `/api/shares/${next.shareId}`)).status,
    404,
    'a share goes with its setlist'
  )
  assert.equal(
    (
      await contractRequest(
        new Request('https://example.test/api/shares/sh_aaaaaaaaaaaaaaaaaaaaaa'),
        {} as Env
      )
    ).status,
    503
  )
})

// (migration 0042 renames the columns, and the Worker is out before it: worker/src/version-columns.ts)
test('a share says which version a song is, before and after the columns of it are renamed', async () => {
  const { sql, send } = rig()
  nameVersionColumns(sql, 'variant')
  sql.exec(
    "UPDATE library_songs SET variant_of = 'first', variant_label = 'Acoustic', version = version + 1 WHERE song_uuid = 'holy'"
  )
  const made = await send('writer', 'POST', '/api/shares', { setlistId: 'team-set' })
  const { shareId } = (await made.json()) as { shareId: string }
  for (const name of ['variant', 'version'] as const) {
    nameVersionColumns(sql, name)
    const read = await send(null, 'GET', `/api/shares/${shareId}`)
    assert.equal(read.status, 200)
    const { songs } = (await read.json()) as { songs: Record<string, unknown>[] }
    const holy = songs.find(({ songUuid }) => songUuid === 'holy')
    assert.deepEqual([holy?.variantOf, holy?.variantLabel], ['first', 'Acoustic'])
    assert.equal(
      Object.keys(holy ?? {}).some(each => each.includes('_')),
      false
    )
  }
})

test('the daily cleanup removes the rows of shares that ended a week ago', async () => {
  const { db, sql, send } = rig()
  const live = (await (
    await send('leader', 'POST', '/api/shares', { setlistId: 'team-set' })
  ).json()) as { shareId: string }
  const gone = (await (
    await send('other', 'POST', '/api/shares', { setlistId: 'mine' })
  ).json()) as { shareId: string }
  sql
    .prepare('UPDATE shares SET expires_at = ? WHERE share_id = ?')
    .run('2026-11-24T00:00:00.000Z', gone.shareId)
  assert.equal(
    await removeEndedShares(db, new Date('2026-11-25T12:00:00.000Z')),
    0,
    'the row stays, so the link says it ended'
  )
  assert.equal(await removeEndedShares(db, new Date('2026-12-05T12:00:00.000Z')), 1)
  assert.deepEqual(
    sql
      .prepare('SELECT share_id FROM shares')
      .all()
      .map(row => row.share_id),
    [live.shareId]
  )
  await send('leader', 'DELETE', `/api/shares/${live.shareId}`)
  assert.equal(
    await removeEndedShares(db, new Date('2030-01-01T00:00:00.000Z')),
    1,
    'a stopped one goes too'
  )
})

test('HEAD on a share stays private and never reads a chart', async () => {
  const { send, env, sql } = rig()
  try {
    const made = await send('writer', 'POST', '/api/shares', { setlistId: 'team-set' })
    const { shareId } = (await made.json()) as { shareId: string }
    env.SONG_BUCKET.get = async () => assert.fail('Unexpected chart read')
    for (const path of ['/api/shares', `/api/shares/${shareId}`]) {
      for (const who of [null, 'writer']) {
        const response = await send(who, 'HEAD', path)
        assert.equal(response.status, who ? 404 : 401)
        assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
        assert.equal(response.headers.get('Vary'), 'Authorization')
      }
    }
  } finally {
    sql.close()
  }
})

test('only writers manage links, and a stopped link stays gone across renewal and cache checks', async () => {
  const actor = fc.constantFrom('leader', 'writer', 'reader', 'other', null)
  const steps = fc.array(fc.record({ who: actor, stop: fc.boolean() }), {
    minLength: 1,
    maxLength: 6,
  })
  await fc.assert(
    fc.asyncProperty(fc.boolean(), steps, async (personal, actions) => {
      const { send, sql } = rig(modelRequest)
      try {
        const setlistId = personal ? 'mine' : 'team-set'
        const owner = personal ? 'other' : 'leader'
        const canWrite = (who: string | null) =>
          personal ? who === 'other' : who === 'leader' || who === 'writer'
        const create = (who: string | null) => send(who, 'POST', '/api/shares', { setlistId })
        const lookup = (who: string | null) =>
          send(who, 'GET', `/api/shares?setlistId=${setlistId}`)
        const issue = async () => {
          const made = await create(owner)
          assert.equal(made.status, 201)
          const { shareId } = (await made.json()) as { shareId: string }
          const path = `/api/shares/${shareId}`
          const read = await send(null, 'GET', path)
          assert.equal(read.status, 200)
          const data = (await read.json()) as { setlist: { setlistId: string } }
          assert.equal(data.setlist.setlistId, setlistId)
          const tag = read.headers.get('ETag')
          assert.ok(tag)
          return { path, shareId, headers: { 'If-None-Match': `W/${tag}` } }
        }
        let live = await issue()
        for (const { who, stop } of actions) {
          const denied = who === null ? 401 : 404
          const access = await send(who, 'GET', `/api/setlists/${setlistId}/access`)
          const member = canWrite(who) || (!personal && who === 'reader')
          assert.equal(access.status, member ? 200 : denied)
          const found = await lookup(who)
          assert.equal(found.status, canWrite(who) ? 200 : denied)
          if (found.ok)
            assert.equal(((await found.json()) as { shareId: string }).shareId, live.shareId)
          const result = stop ? await send(who, 'DELETE', live.path) : await create(who)
          assert.equal(result.status, canWrite(who) ? (stop ? 204 : 409) : denied)
          if (stop && canWrite(who)) {
            assert.equal((await lookup(owner)).status, 404)
            const old = live
            live = await issue()
            assert.notEqual(live.shareId, old.shareId)
            assert.equal((await send(null, 'GET', old.path, undefined, old.headers)).status, 410)
          }
          assert.equal((await send(null, 'GET', live.path, undefined, live.headers)).status, 304)
        }
      } finally {
        sql.close()
      }
    }),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 60),
    }
  )
})
