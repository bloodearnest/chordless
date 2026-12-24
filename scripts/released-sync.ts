/** Exercise the published client's wire format and conflict handling against today's Worker. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { type OverlayInput, syncOverlays } from '../src/js/overlay-sync.ts'
import { PERSONAL_PREFERENCE_KEYS } from '../src/js/personal-preference-keys.ts'
import {
  personalDataTransport,
  type SpaceDataTransport,
  spaceDataTransport,
} from '../src/js/space-data.ts'
import type { SpaceOp, SpaceSetlist } from '../src/js/space-data-types.ts'
import type { WorkerConnection } from '../src/js/worker-call.ts'
import { modelRequest } from '../tests/contract-request.ts'
import { d1Db } from '../tests/d1-db.ts'
import { entryFor } from '../tests/space-server-fake.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { protectedReleases } from './released-api.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

const put = (record: SpaceSetlist, baseVersion: number | null): SpaceOp => ({
  id: record.setlistId,
  kind: 'setlist',
  op: 'put',
  record,
  baseVersion,
})
const read = async (client: SpaceDataTransport, etag: string | null = null) => {
  const result = await client.read({ all: true, etag })
  assert.ok('data' in result && result.etag)
  return result
}

async function replay(
  old: SpaceDataTransport,
  current: SpaceDataTransport,
  initial: SpaceSetlist,
  mergeSpaceRecord: typeof import('../src/js/space-data-merge.ts').mergeSpaceRecord,
  leaderId: string
) {
  assert.deepEqual(await old.write([put(initial, null)]), [{ status: 'ok', version: 1 }])
  const { data, etag } = await read(old)
  const [base] = data.setlists
  assert.equal(base.version, 1)
  assert.deepEqual(base.songs, initial.songs)
  assert.deepEqual(await old.read({ all: true, etag }), { unchanged: true })

  // The published client edits offline while a newer client adds metadata and a leader.
  const offline = {
    ...base,
    songs: base.songs.map(song => ({ ...song, key: 'E' })),
    name: 'Evening',
  }
  const newer = {
    ...base,
    leaderId,
    songs: base.songs.map(song => ({ ...song, notes: 'Repeat', extra: { future: 42 } })),
    body: { future: { value: 42 } },
  }
  assert.deepEqual(await current.write([put(newer, 1)]), [{ status: 'ok', version: 2 }])
  const [stale] = await old.write([put(offline, 1)])
  assert.ok(stale.status === 'conflict')
  const remote = stale.current as SpaceSetlist
  assert.equal(remote.version, 2)
  assert.equal(remote.leaderId, leaderId)
  const merged = mergeSpaceRecord('setlist', base, offline, remote)
  assert.equal(merged.conflict, false)
  assert.deepEqual(await old.write([put(merged.record as SpaceSetlist, remote.version)]), [
    { status: 'ok', version: 3 },
  ])
  const [saved] = (await read(current, etag)).data.setlists
  assert.equal(saved.version, 3)
  assert.equal(saved.name, offline.name)
  assert.equal(saved.leaderId, newer.leaderId)
  assert.deepEqual(saved.body, newer.body)
  assert.deepEqual(
    saved.songs,
    newer.songs.map(song => ({ ...song, key: 'E' }))
  )

  // An outstanding edit must not recreate a deleted setlist.
  assert.deepEqual(
    await current.write([{ id: initial.setlistId, kind: 'setlist', op: 'delete', baseVersion: 3 }]),
    [{ status: 'ok', version: 0 }]
  )
  assert.deepEqual(await old.write([put(offline, 1)]), [{ status: 'missing' }])
  assert.deepEqual((await read(old)).data.setlists, [])
}

// No charts or setlists on either device. Each keeps its own settings and sync history.
function device(connection: WorkerConnection) {
  const values = new Map<string, string>()
  return {
    connection,
    db: {
      spaceId: 'personal',
      getAllSetlists: async () => [],
      getAllSongs: async () => [],
      getSetlist: async () => undefined,
      saveSetlist: async () => assert.fail('Unexpected setlist write'),
    },
    storage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
  } satisfies OverlayInput
}

async function replaySettings(dir: string, connection: WorkerConnection) {
  const released: typeof import('../src/js/overlay-sync.ts') = await import(
    pathToFileURL(`${dir}/src/js/overlay-sync.ts`).href
  )
  const current = device(connection)
  const old = device(connection)
  for (const key of PERSONAL_PREFERENCE_KEYS) current.storage.setItem(key, `value-${key}`)
  await syncOverlays(current)
  await released.syncOverlays(old)
  // The second sync must delete only the setting this person actually cleared.
  assert.equal(old.storage.getItem('pitch'), 'value-pitch')
  old.storage.removeItem('pitch')
  await released.syncOverlays(old)
  await syncOverlays(current)
  assert.equal(current.storage.getItem('pitch'), null)
  const fresh = device(connection)
  await syncOverlays(fresh)
  for (const key of PERSONAL_PREFERENCE_KEYS)
    assert.equal(fresh.storage.getItem(key), key === 'pitch' ? null : `value-${key}`, key)
}

async function exercise(dir: string) {
  const released: typeof import('../src/js/space-data.ts') = await import(
    pathToFileURL(`${dir}/src/js/space-data.ts`).href
  )
  const { mergeSpaceRecord }: typeof import('../src/js/space-data-merge.ts') = await import(
    pathToFileURL(`${dir}/src/js/space-data-merge.ts`).href
  )
  const { db, sql } = d1Db()
  try {
    const env = {
      DB: db,
      SESSION_SIGNING_KEY: key(),
      GOOGLE_CLIENT_ID: 'test',
      GOOGLE_CLIENT_SECRET: 'test',
      JWE_ENCRYPTION_KEY: key(),
      ASSETS: { fetch: async () => new Response() },
    }
    const now = new Date().toISOString()
    const signedIn = async (accountId: string): Promise<WorkerConnection> => {
      sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(accountId, now)
      const token = await signAccessToken(
        { accountId, sessionId: 's', email: `${accountId}@example.com` },
        env
      )
      return {
        origin: 'https://example.test',
        fetch: async (input, init) => {
          const request = new Request(input, init)
          request.headers.set('Authorization', `Bearer ${token}`)
          return modelRequest(request, env)
        },
      }
    }
    const connection = await signedIn('me')
    await replaySettings(dir, connection)
    const leaders = {
      names: async () => new Map([['leader', 'Sam']]),
      idFor: async (name: string) => {
        assert.equal(name, 'Sam')
        return 'leader'
      },
    }
    const first: SpaceSetlist = {
      setlistId: 'sunday',
      date: '2026-12-20',
      time: '',
      type: '',
      name: 'Sunday',
      leaderId: null,
      createdBy: 'me@example.com',
      createdAt: now,
      body: {},
      songs: [],
      version: 0,
      modifiedAt: now,
    }
    await replay(
      released.personalDataTransport(connection, leaders),
      personalDataTransport(connection, leaders),
      first,
      mergeSpaceRecord,
      'leader'
    )

    // Two distinct accounts share a team's setlist. Only the administrator uses today's client.
    const created = await connection.fetch(new URL('/api/churches', connection.origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Church', country: 'GB', city: 'York' }),
    })
    assert.ok(created.ok)
    const { id: church } = (await created.json()) as { id: string }
    const team = sql.prepare('SELECT space_id FROM teams WHERE church_id = ?').get(church)?.space_id
    assert.ok(typeof team === 'string')
    const writer = await signedIn('writer')
    sql
      .prepare(
        "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, 'writer', 'writer', ?)"
      )
      .run(church, now)
    // (an invitation puts a person on a team, and only those on it have its setlists on their devices)
    const joinTeam = () =>
      sql
        .prepare("INSERT INTO followed_teams (account_id, space_id) VALUES ('writer', ?)")
        .run(team)
    joinTeam()
    sql
      .prepare(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at)
      SELECT library_id, 'uuid-song', 'song', 'Song', 1, ? FROM libraries WHERE church_id = ?`)
      .run(now, church)
    const oldTeam = released.spaceDataTransport(team, writer, true)
    const currentTeam = spaceDataTransport(team, connection, true)
    const service = { ...first, songs: [entryFor('song', { key: 'D' })] }
    await replay(oldTeam, currentTeam, service, mergeSpaceRecord, 'me')

    // A queued edit still has the right revision, but its author is no longer on the team, or is now a reader.
    assert.deepEqual(await currentTeam.write([put({ ...service, setlistId: 'second' }, null)]), [
      { status: 'ok', version: 1 },
    ])
    const [before] = (await read(oldTeam)).data.setlists
    const pending = put({ ...before, songs: [entryFor('song', { key: 'G' })] }, before.version)
    // Taken off the team, the same worship leader is refused in the words the release knows, and can still read
    sql.prepare("DELETE FROM followed_teams WHERE account_id = 'writer' AND space_id = ?").run(team)
    assert.deepEqual(
      (await oldTeam.write([pending])).map(result => result.status),
      ['forbidden']
    )
    assert.deepEqual((await read(oldTeam)).data.setlists, [before])
    joinTeam()
    sql
      .prepare(
        "UPDATE church_members SET role = 'reader' WHERE church_id = ? AND account_id = 'writer'"
      )
      .run(church)
    const denied = await oldTeam.write([
      pending,
      { kind: 'setlist', id: before.setlistId, op: 'delete', baseVersion: before.version },
    ])
    assert.deepEqual(
      denied.map(result => result.status),
      ['forbidden', 'forbidden']
    )
    assert.deepEqual((await read(oldTeam)).data.setlists, [before])
    assert.deepEqual((await read(currentTeam)).data.setlists, [before])

    // Removing membership must also stop reads and retries using the same session.
    sql
      .prepare("DELETE FROM church_members WHERE church_id = ? AND account_id = 'writer'")
      .run(church)
    await assert.rejects(read(oldTeam), { status: 404 })
    await assert.rejects(oldTeam.write([pending]), { status: 404 })
    assert.deepEqual((await read(currentTeam)).data.setlists, [before])
  } finally {
    sql.close()
  }
}

for (const { version } of protectedReleases(process.argv.slice(2))) {
  console.log(`Testing settings and setlist sync from client ${version}`)
  // Keep relative imports in the released tree. Bare package imports resolve to the checkout's dependencies.
  const dir = mkdtempSync('.released-sync-')
  try {
    const source = execFileSync(
      'git',
      ['archive', `refs/tags/published/${version}`, 'src/js', 'src/text'],
      { maxBuffer: 32 * 1024 * 1024 }
    )
    execFileSync('tar', ['-xf', '-', '-C', dir], { input: source })
    await exercise(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
