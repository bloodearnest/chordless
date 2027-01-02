/** Exercise the published client's wire format and conflict handling against today's Worker. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import type { Setlist } from '../src/js/data-types.ts'
import { type OverlayInput, syncOverlays } from '../src/js/sync/overlay-sync.ts'
import { PERSONAL_PREFERENCE_KEYS } from '../src/js/sync/personal-preference-keys.ts'
import {
  personalDataTransport,
  type SpaceDataTransport,
  spaceDataTransport,
} from '../src/js/sync/space-data.ts'
import type { SpaceOp, SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { modelRequest } from '../tests/contract-request.ts'
import { d1Db } from '../tests/d1-db.ts'
import { BUNDLE, DETAILS, NOT_WRITTEN_YET, OVERLAYS, SETLIST } from '../tests/everything.ts'
import { lostFrom, withNewFields } from '../tests/newer-app.ts'
import { FakeOverlays } from '../tests/overlay-server-fake.ts'
import { harness } from '../tests/song-sync-harness.ts'
import { entryFor } from '../tests/space-server-fake.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { syncedReleases } from './released-api.ts'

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
  mergeSpaceRecord: typeof import('../src/js/sync/space-data-merge.ts').mergeSpaceRecord,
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

/** A module of a published version, by its name: it may be in another folder of `src/js` than it is in now */
async function releasedModule(dir: string, name: string) {
  const found = globSync(`${dir}/src/js/**/${name}.ts`)
  assert.equal(
    found.length,
    1,
    `${name}.ts of the published version: ${found.join(', ') || 'none'}`
  )
  return import(pathToFileURL(found[0]).href)
}

async function replaySettings(dir: string, connection: WorkerConnection) {
  const released: typeof import('../src/js/sync/overlay-sync.ts') = await releasedModule(
    dir,
    'overlay-sync'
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

const sent = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/**
 * Everything this version of the app writes goes to a published one, which changes something else and sends it back: all of it must be there
 * after (docs/FORWARD_COMPATIBILITY.md). It fails for a field that is put where a version still in use loses it. Gives back where that
 * version would lose a field that nobody writes yet: a new one (`lost`), and those of a song that this version only keeps (`notYet`).
 */
async function replayEverything(dir: string): Promise<{ lost: string[]; notYet: string[] }> {
  const load = (name: string) => releasedModule(dir, name)
  const records: typeof import('../src/js/sync/space-data-records.ts') =
    await load('space-data-records')
  const store: typeof import('../src/js/sync/space-data-store.ts') = await load('space-data-store')
  const setlistAfter = (from: SpaceSetlist) => {
    assert.ok(
      // (a version from before this was exported has nothing to ask)
      store.validRecord?.('setlist', from) ?? true,
      'the setlist is refused, and with it all the others'
    )
    const here = records.localRecord('setlist', sent(from)) as Setlist
    return sent(records.sharedRecord('setlist', { ...here, name: 'Evening' }))
  }
  assert.deepEqual(setlistAfter(SETLIST), { ...SETLIST, name: 'Evening' })

  const overlaysAfter = async (from: typeof OVERLAYS) => {
    const server = new FakeOverlays()
    server.reachableSetlists.add(SETLIST.setlistId)
    server.reachableSongs.add('uuid-a')
    const connection = { origin: 'https://example.test', fetch: server.fetch }
    const path = '/api/v2/account/overlays'
    await server.handle('PUT', path, null, { baseVersion: 0, body: sent(from) })
    const person = device(connection)
    let setlist = records.localRecord('setlist', sent(SETLIST)) as Setlist
    const input = {
      ...person,
      db: {
        spaceId: 'personal',
        getAllSetlists: async () => [structuredClone(setlist)],
        getSetlist: async () => structuredClone(setlist),
        getAllSongs: async () => [{ id: 'a', uuid: 'uuid-a', isDefault: true }],
        saveSetlist: async (next: Setlist) => {
          setlist = structuredClone(next)
          return next
        },
      },
    } as unknown as OverlayInput
    const { syncOverlays }: typeof import('../src/js/sync/overlay-sync.ts') =
      await load('overlay-sync')
    await syncOverlays(input)
    const state = JSON.parse(person.storage.getItem('state-sunday') ?? 'null')
    person.storage.setItem('state-sunday', JSON.stringify({ ...state, tuning: 5 }))
    await syncOverlays(input)
    return ((await server.handle('GET', path, null)).body as { body: typeof OVERLAYS }).body
  }
  const expected = sent(OVERLAYS)
  expected.setlists.sunday.state.tuning = 5
  assert.deepEqual(await overlaysAfter(OVERLAYS), expected)

  const songAfter = async (bundle: object) => {
    const { syncLibrarySongs }: typeof import('../src/js/sync/library-song-sync.ts') =
      await load('library-song-sync')
    const { NO_CHANGE }: typeof import('../src/js/db.ts') = await load('db')
    const { db, connection, library, chart, local } = harness(null, {}, NO_CHANGE)
    library.bundle = bundle as unknown as Record<string, unknown>
    library.song = { ...DETAILS, contentHash: await sha256Hex(JSON.stringify(bundle)) }
    await syncLibrarySongs('team-1', db, connection)
    chart().content = '{title: Song}\n[D]Holy'
    Object.assign(local() ?? {}, { title: 'Another' })
    await syncLibrarySongs('team-1', db, connection)
    const { contentHash: _hash, version: _version, modifiedAt: _at, ...details } = library.song
    const after = { bundle: library.bundle, details }
    // Whatever was put back into what it sent, it settles: it does not send the song for ever, or take the next change for a clash
    // (a version that drops a field takes a song that has it for one that was edited there, once it has it from the library)
    for (const _ of [1, 2, 3]) await syncLibrarySongs('team-1', db, connection)
    const { version } = library.song
    const elsewhere = { ...after.bundle, chordpro: '{title: Song}\n[E]Holy' }
    library.bundle = elsewhere
    const contentHash = await sha256Hex(JSON.stringify(elsewhere))
    library.song = { ...library.song, version: version + 1, contentHash }
    try {
      for (const _ of [1, 2]) await syncLibrarySongs('team-1', db, connection)
    } catch (error) {
      assert.equal((error as Error).name, 'LibrarySongSyncConflict')
      return { ...after, clashes: true }
    }
    assert.equal(chart().content, elsewhere.chordpro)
    assert.deepEqual(library.bundle, elsewhere)
    return { ...after, clashes: false }
  }
  const { contentHash: _hash, version: _version, modifiedAt: _at, ...details } = DETAILS
  const chordpro = '{title: Song}\n[D]Holy'
  const written = Object.fromEntries(
    Object.entries(BUNDLE).filter(([field]) => !NOT_WRITTEN_YET.some(each => each === field))
  )
  assert.deepEqual(await songAfter(written), {
    bundle: { ...written, chordpro },
    details: { ...details, title: 'Another' },
    clashes: false,
  })
  // (one that is not written yet is not lost, as the Worker puts it back, but may be taken for a clash)
  const whole = await songAfter(BUNDLE)
  assert.deepEqual(whole.bundle, { ...BUNDLE, chordpro })
  const notYet = whole.clashes ? [...NOT_WRITTEN_YET] : []

  // What nobody writes yet must not stop it, whatever becomes of that
  const newer = <T>(value: T, except?: string[]) => withNewFields(value, () => 1, except)
  const [setlist, overlays, bundle] = [
    newer(SETLIST),
    newer(OVERLAYS, ['setlists', 'songs']),
    newer(BUNDLE),
  ]
  const lost = [
    ...lostFrom(setlist, setlistAfter(setlist), 'setlist'),
    ...lostFrom(overlays, await overlaysAfter(overlays), 'overlays'),
    ...lostFrom(bundle, (await songAfter(bundle)).bundle, 'song'),
  ]
  // (the places of a list are one place, and the marker's own name says nothing)
  const places = lost.map(path => path.replace(/\.\d+/g, '.*').replace(/\.?newerApp$/, ''))
  return { lost: [...new Set(places)], notYet }
}

async function exercise(dir: string) {
  const released: typeof import('../src/js/sync/space-data.ts') = await releasedModule(
    dir,
    'space-data'
  )
  const { mergeSpaceRecord }: typeof import('../src/js/sync/space-data-merge.ts') =
    await releasedModule(dir, 'space-data-merge')
  const { db, sql } = d1Db()
  try {
    const env = {
      DB: db,
      SESSION_SIGNING_KEY: key(),
      GOOGLE_CLIENT_ID: 'test',
      GOOGLE_CLIENT_SECRET: 'test',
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
    const created = await connection.fetch(new URL('/api/v2/churches', connection.origin), {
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
    // (a version from before asks third whether the team is a church's, which this says too: a function is true)
    const oldTeam = released.spaceDataTransport(team, writer, () => undefined)
    const currentTeam = spaceDataTransport(team, connection)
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

const waiting = new Set<string>()
const clients = syncedReleases(process.argv.slice(2))
if (!clients.length) console.log('No published client has this API yet: none was tested')
for (const version of clients) {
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
    const { lost, notYet } = await replayEverything(dir)
    console.log(
      lost.length
        ? `  It would lose a new field put in: ${lost.join(', ')}`
        : '  It keeps a new field wherever it is put'
    )
    if (notYet.length)
      console.log(
        `  It says two people changed a song that has what is not written yet: ${notYet.join(', ')}`
      )
    for (const field of notYet) waiting.add(field)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const ready = NOT_WRITTEN_YET.filter(field => !waiting.has(field))
if (clients.length && ready.length)
  console.log(`Every client tested gets on with ${ready.join(', ')}: it may be written now`)
