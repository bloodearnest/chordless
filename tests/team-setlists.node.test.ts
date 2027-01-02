import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { applyTeamSetlist } from '../worker/src/team-setlists.ts'
import { contractRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

test('church setlists enforce membership, library ownership and versions', async () => {
  const { db, sql } = d1Db()
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
  } satisfies Env
  const now = new Date().toISOString()
  for (const id of ['admin', 'writer', 'reader', 'outsider'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, now)
  const req = async (who: string, method: string, path: string, body?: unknown) =>
    new Request(`https://example.test${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await signAccessToken({ accountId: who, sessionId: 's', email: `${who}@example.com` }, env)}`,
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const church = await contractRequest(
    await req('admin', 'POST', '/api/v2/churches', { name: 'Church', country: 'GB', city: 'York' }),
    env
  )
  const { id } = (await church.json()) as { id: string }
  for (const role of ['writer', 'reader'])
    sql
      .prepare(
        'INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, ?, ?, ?)'
      )
      .run(id, role, role, now)
  const team = sql.prepare('SELECT space_id FROM teams WHERE church_id = ?').get(id)
    ?.space_id as string
  sql.prepare('INSERT INTO followed_teams (account_id, space_id) VALUES (?, ?)').run('writer', team)
  const library = sql.prepare('SELECT library_id FROM libraries WHERE church_id = ?').get(id)
    ?.library_id as string
  const other = await contractRequest(
    await req('outsider', 'POST', '/api/v2/churches', {
      name: 'Other',
      country: 'GB',
      city: 'Leeds',
    }),
    env
  )
  const otherId = ((await other.json()) as { id: string }).id
  const otherLibrary = sql
    .prepare('SELECT library_id FROM libraries WHERE church_id = ?')
    .get(otherId)?.library_id as string
  sql
    .prepare(
      'INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, ?, ?, ?, 1, ?)'
    )
    .run(otherLibrary, 'foreign', 'foreign', 'Foreign', now)
  sql
    .prepare(
      'INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, ?, ?, ?, 1, ?)'
    )
    .run(library, 'song', 'song', 'Song', now)
  const call = async (who: string, resource: string, body?: unknown) =>
    contractRequest(
      await req(who, body ? 'POST' : 'GET', `/api/v2/teams/${team}/${resource}`, body),
      env
    )
  const song = {
    songUuid: 'song',
    songId: 'song',
    title: 'Song',
    ccli: null,
    key: 'D',
    tempo: 100,
    notes: 'repeat',
    annotations: [
      {
        id: 'a',
        anchor: { kind: 'song' },
        body: { kind: 'text', text: 'Slowly' },
        modified: '2026-11-20T00:00:00Z',
      },
    ],
    extra: { custom: true },
  }
  const record = {
    setlistId: 'set',
    date: '2026-11-22',
    time: '',
    type: '',
    name: 'Sunday',
    leaderId: 'writer',
    createdBy: 'writer@example.com',
    createdAt: now,
    body: { custom: 'value' },
    songs: [song],
  }
  const put = (baseVersion: number | null, data = record) => ({
    kind: 'setlist',
    id: 'set',
    op: 'put',
    baseVersion,
    record: data,
  })
  const broken = {
    ...record,
    get date(): string {
      throw new Error('unexpected parser failure')
    },
  }
  await assert.rejects(
    applyTeamSetlist(
      db,
      team,
      { church: id, library, role: 'admin', archived: null },
      'admin',
      put(null, broken)
    ),
    /unexpected parser failure/
  )
  const batch = async (who: string, op: unknown) =>
    (
      (await (await call(who, 'batch', { ops: [op] })).json()) as {
        results: { status: string; current?: unknown; error?: string }[]
      }
    ).results[0]
  assert.equal(
    (
      await contractRequest(new Request('https://example.test/api/v2/teams/x/data'), {
        ...env,
        DB: undefined,
      })
    ).status,
    503
  )
  assert.equal(
    (await contractRequest(new Request('https://example.test/api/v2/teams/x/data'), env)).status,
    401
  )
  assert.equal(
    (await contractRequest(await req('admin', 'GET', '/api/v2/teams/invalid'), env)).status,
    404
  )
  assert.equal(
    (await contractRequest(await req('admin', 'POST', `/api/v2/teams/${team}/data`, {}), env))
      .status,
    404
  )
  assert.equal((await call('admin', 'batch', { ops: Array(101).fill({}) })).status, 400)
  const mixed = await call('admin', 'batch', {
    ops: [{}, { kind: 'setlist', id: 'absent', op: 'delete' }, null],
  })
  assert.equal(mixed.status, 200)
  const { results } = (await mixed.json()) as { results: { status: string }[] }
  assert.deepEqual(
    results.map(result => result.status),
    ['invalid', 'ok', 'invalid']
  )
  assert.equal(
    (await batch('admin', { kind: 'setlist', id: 'set', op: 'delete', baseVersion: -1 })).status,
    'invalid'
  )
  assert.equal((await batch('admin', { kind: 'setlist', id: 'absent', op: 'delete' })).status, 'ok')
  assert.equal(
    (await batch('admin', { kind: 'setlist', id: 'set', op: 'put', baseVersion: 0, record }))
      .status,
    'invalid'
  )
  assert.equal((await batch('admin', put(null, { ...record, date: 'bad' }))).status, 'invalid')
  // A team's leader is a person or, for one who has no account (a Drive team moving into its church), a name in words: never both
  const named = { ...record, leaderName: 'Sam' }
  assert.equal((await batch('admin', put(null, named))).status, 'invalid', 'a person and a name')
  const moved = {
    ...put(null, {
      ...record,
      setlistId: 'moved',
      leaderId: null,
      leaderName: 'Sam',
    } as unknown as typeof record),
    id: 'moved',
  }
  assert.equal((await batch('admin', moved)).status, 'ok')
  assert.equal(
    (
      sql.prepare("SELECT leader_name AS n FROM setlists WHERE setlist_id = 'moved'").get() as {
        n: string
      }
    ).n,
    'Sam'
  )
  assert.equal(
    (await batch('admin', { ...put(1), id: 'absent', record: { ...record, setlistId: 'absent' } }))
      .status,
    'missing'
  )
  assert.equal((await call('outsider', 'data')).status, 404)
  assert.equal((await batch('reader', put(null))).status, 'forbidden')
  assert.equal(
    (await batch('writer', put(null, { ...record, songs: [{ ...song, songUuid: 'other' }] })))
      .status,
    'invalid'
  )
  const missingSong = await batch(
    'writer',
    put(null, {
      ...record,
      songs: [
        { ...song, songUuid: 'foreign' },
        { ...song, songUuid: 'other' },
      ],
    })
  )
  assert.equal(missingSong.status, 'invalid')
  // it says which: the setlist, and how many songs, and which
  assert.match(missingSong.error ?? '', /2 songs.*foreign, other/)
  const oneMissing = await batch(
    'writer',
    put(null, { ...record, songs: [{ ...song, songUuid: 'foreign' }] })
  )
  assert.match(
    oneMissing.error ?? '',
    /a song that the church library does not have yet \(foreign\)/
  )
  const manyMissing = await batch(
    'writer',
    put(null, {
      ...record,
      songs: ['a', 'b', 'c', 'd'].map(songUuid => ({ ...song, songUuid })),
    })
  )
  assert.match(manyMissing.error ?? '', /4 songs.*a, b, c, …/)
  const badLeader = await batch('writer', put(null, { ...record, leaderId: 'reader' }))
  assert.equal(badLeader.status, 'invalid')
  assert.match(badLeader.error ?? '', /leader of the setlist .* is not a worship leader or admin/)
  assert.equal((await batch('writer', put(null))).status, 'ok')
  assert.equal((await batch('admin', put(null))).status, 'conflict')
  const response = await call('reader', 'data')
  const etag = response.headers.get('ETag') as string
  const cached = await req('reader', 'GET', `/api/v2/teams/${team}/data`)
  cached.headers.set('If-None-Match', etag)
  assert.equal((await contractRequest(cached, env)).status, 304)
  // (the ETag as the browser keeps it once Cloudflare has compressed the answer: weak)
  const weak = await req('reader', 'GET', `/api/v2/teams/${team}/data`)
  weak.headers.set('If-None-Match', `W/${etag}`)
  assert.equal((await contractRequest(weak, env)).status, 304)
  const data = (await response.json()) as { setlists: (typeof record)[] }
  assert.deepEqual(data.setlists[0].songs, [song])
  assert.equal((await batch('admin', put(1, { ...record, name: 'Changed' }))).status, 'ok')
  const conflict = await batch('writer', put(1))
  assert.equal(conflict.status, 'conflict')
  assert.equal((conflict.current as { name: string }).name, 'Changed')
  sql
    .prepare(
      "UPDATE church_members SET role = 'reader' WHERE church_id = ? AND account_id = 'writer'"
    )
    .run(id)
  assert.equal(
    (await batch('admin', put(2, { ...record, name: 'Historical leader' }))).status,
    'ok'
  )
  const history = (await (await call('reader', 'data')).json()) as {
    people: { personId: string; leaderEligible: boolean }[]
  }
  assert.equal(history.people.find(person => person.personId === 'writer')?.leaderEligible, false)
  sql.prepare('DELETE FROM church_members WHERE church_id = ? AND account_id = ?').run(id, 'writer')
  const removed = (await (await call('reader', 'data')).json()) as {
    people: { personId: string; leaderEligible: boolean }[]
  }
  assert.equal(removed.people.find(person => person.personId === 'writer')?.leaderEligible, false)
  const staleAccess = { church: id, library, role: 'writer', archived: null }
  assert.equal(
    (await applyTeamSetlist(db, team, staleAccess, 'writer', put(3))).status,
    'forbidden'
  )
  assert.equal(
    (
      await applyTeamSetlist(db, team, staleAccess, 'writer', {
        kind: 'setlist',
        id: 'set',
        op: 'delete',
        baseVersion: 3,
      })
    ).status,
    'forbidden'
  )
  assert.equal(
    (await batch('admin', { kind: 'setlist', id: 'set', op: 'delete', baseVersion: 1 })).status,
    'conflict'
  )
  assert.equal(
    (await batch('admin', { kind: 'setlist', id: 'set', op: 'delete', baseVersion: 3 })).status,
    'ok'
  )
  // A leader kept as a name, from before there were accounts for them: kept through changes to the rest of the
  // setlist, changed or taken off when the record says so, and replaced when a leader is chosen
  sql
    .prepare(`INSERT INTO setlists (setlist_id, space_id, date, time, type, name, leader_id, leader_name, created_at, modified_at)
    VALUES ('old', ?, '2026-11-22', '', '', 'Old', NULL, 'Sam', ?, ?)`)
    .run(team, now, now)
  const leaderNameOf = () =>
    sql.prepare("SELECT leader_name FROM setlists WHERE setlist_id = 'old'").get()?.leader_name
  const old = (baseVersion: number, data: Record<string, unknown>) => ({
    kind: 'setlist',
    id: 'old',
    op: 'put',
    baseVersion,
    record: { ...record, setlistId: 'old', ...data },
  })
  assert.equal(
    (await batch('admin', old(1, { name: 'Renamed', leaderId: null, leaderName: 'Sam' }))).status,
    'ok'
  )
  assert.equal(leaderNameOf(), 'Sam', 'kept')
  assert.equal(
    (await batch('admin', old(2, { name: 'Again', leaderId: null, leaderName: 'Someone else' })))
      .status,
    'ok'
  )
  assert.equal(leaderNameOf(), 'Someone else', 'changed')
  assert.equal(
    (await batch('admin', old(3, { leaderId: null, leaderName: undefined }))).status,
    'ok'
  )
  assert.equal(leaderNameOf(), 'Someone else', 'left alone by a record that says nothing of it')
  assert.equal((await batch('admin', old(4, { leaderId: null, leaderName: null }))).status, 'ok')
  assert.equal(leaderNameOf(), null, 'taken off')
  assert.equal((await batch('admin', old(5, { leaderId: null, leaderName: 'Sam' }))).status, 'ok')
  assert.equal((await batch('admin', old(6, { leaderId: 'admin' }))).status, 'ok')
  assert.equal(leaderNameOf(), null, 'replaced by the person chosen')
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
})

test('a setlist is changed by an admin, its leader, and the worship leaders on its team, and nobody else', async () => {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  sql
    .prepare(
      "INSERT INTO churches (church_id, name, country, city, created_at, updated_at) VALUES ('church', 'Church', 'GB', 'York', ?, ?)"
    )
    .run(now, now)
  const people = {
    admin: 'admin', // (on no team)
    on: 'writer',
    off: 'writer',
    leader: 'writer', // (who leads the setlist, and is not on the team)
    member: 'reader',
  }
  for (const [id, role] of Object.entries(people)) {
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, now)
    sql
      .prepare(
        "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('church', ?, ?, ?)"
      )
      .run(id, role, now)
  }
  sql
    .prepare(
      "INSERT INTO libraries (library_id, church_id, created_at) VALUES ('library', 'church', ?)"
    )
    .run(now)
  for (const team of ['team', 'other'])
    sql
      .prepare(
        "INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id) VALUES (?, ?, 'admin', 'admin@example.com', ?, ?, 'church')"
      )
      .run(team, team, now, now)
  const follow = sql.prepare('INSERT INTO followed_teams (account_id, space_id) VALUES (?, ?)')
  follow.run('on', 'team')
  follow.run('member', 'team')
  follow.run('off', 'other') // (on another team: that is not this one)

  const record = {
    setlistId: 'set',
    date: '2026-11-22',
    time: '',
    type: '',
    name: 'Sunday',
    leaderId: 'leader',
    createdBy: null,
    createdAt: now,
    body: {},
    songs: [],
  }
  const apply = async (who: keyof typeof people, op: Record<string, unknown>) =>
    applyTeamSetlist(
      db,
      'team',
      { church: 'church', library: 'library', role: people[who], archived: null },
      who,
      { kind: 'setlist', id: 'set', ...op }
    )
  const put = (baseVersion: number | null) => ({ op: 'put', baseVersion, record })

  // Making one: naming yourself its leader does not make you one of the team
  assert.equal((await apply('off', put(null))).status, 'forbidden')
  assert.equal((await apply('leader', put(null))).status, 'forbidden')
  assert.equal((await apply('on', put(null))).status, 'ok')
  // Changing it
  const refused = await apply('off', put(1))
  assert.equal(refused.status, 'forbidden')
  assert.match('error' in refused ? refused.error : '', /worship leader on the team/)
  assert.equal((await apply('member', put(1))).status, 'forbidden')
  assert.equal((await apply('leader', put(1))).status, 'ok')
  assert.equal((await apply('on', put(2))).status, 'ok')
  assert.equal((await apply('admin', put(3))).status, 'ok')
  // Deleting it, and the same delete sent again
  const remove = { op: 'delete', baseVersion: 4 }
  assert.equal((await apply('off', remove)).status, 'forbidden')
  assert.equal((await apply('leader', remove)).status, 'ok')
  assert.equal((await apply('leader', remove)).status, 'ok')
})
