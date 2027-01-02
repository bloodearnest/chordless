/**
 * What a newer version of the app wrote is kept by this one (docs/FORWARD_COMPATIBILITY.md): people update when they choose, so a church's
 * devices are of several versions at once, and one that sends a record back without what it did not know takes that from everyone. Each
 * test has data with a new field in every object of it (`newer-app.ts`), of any kind of value, go one of the ways there are: onto the
 * device and back, through an edit, a merge, and the Worker. Every field must be there after, as it was.
 *
 *   CHORDLESS_FUZZ_RUNS=5000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/forward-compatibility.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { editedStructure } from '../src/js/chart/setlist-structure.ts'
import { healSources } from '../src/js/cues/heal.ts'
import { putCue, withCues, withText } from '../src/js/cues/store.ts'
import type { ChartSection, Setlist, SetlistEntry } from '../src/js/data-types.ts'
import { setSongUserPref } from '../src/js/library/song-user-prefs.ts'
import {
  loadSetlistLocalState,
  loadSongCapo,
  saveSetlistLocalState,
  saveSetlistPitch,
  saveSetlistTuning,
} from '../src/js/setlist/local-state.ts'
import { appendSong } from '../src/js/setlist/setlist-entry.ts'
import { type OverlayInput, syncOverlays } from '../src/js/sync/overlay-sync.ts'
import { mergeSpaceRecord } from '../src/js/sync/space-data-merge.ts'
import { localRecord, sharedRecord } from '../src/js/sync/space-data-records.ts'
import type { SpaceOp, SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { modelRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'
import { OVERLAYS, SETLIST } from './everything.ts'
import { lostFrom, NEWER, newerThan, newValue, withNewFields } from './newer-app.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 200),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261229),
}
const T = '2026-12-01T10:00:00.000Z'
const clone = <V>(value: V): V => structuredClone(value)
/** As it is after a journey: JSON has no `undefined` */
const sent = <V>(value: V): V => JSON.parse(JSON.stringify(value)) as V

// ---- a setlist ----

const SECTIONS: ChartSection[] = [
  { type: 'section', label: 'Verse', lines: [{ segments: [{ chord: 'G', lyrics: 'Amazing' }] }] },
]
const newerSetlist = newerThan(SETLIST)
const received = (from: SpaceSetlist, over?: Setlist) =>
  localRecord('setlist', sent(from), over) as Setlist
const toSend = (setlist: Setlist) => sent(sharedRecord('setlist', setlist)) as SpaceSetlist
const first = (setlist: Setlist) => setlist.songs[0] as SetlistEntry
/** The first song that has any (one added here has none, and another order can put it first) */
const firstWith = (field: 'cues' | 'structure', setlist: Setlist) => {
  const entry = setlist.songs.find(song => song[field])
  assert.ok(entry)
  return entry
}

/** What a person does to a setlist, each as the app does it */
const EDITS: Record<string, (setlist: Setlist) => void> = {
  'a new name, date and note': setlist => {
    Object.assign(setlist, { name: 'Evening', date: '2026-12-07', note: 'No drums' })
  },
  'another leader': setlist => {
    Object.assign(setlist, { leaderId: 'bob', leaderName: null })
  },
  'a song’s key, tempo and version': setlist => {
    Object.assign(first(setlist), { key: 'A', tempo: 80, songUuid: 'another-version' })
  },
  'another order': setlist => {
    setlist.songs.reverse()
  },
  'a song added': setlist =>
    appendSong(
      setlist,
      { id: 'c', uuid: 'uuid-c', key: 'C', originalKey: null, tempo: null, originalTempo: null },
      { key: null }
    ),
  'the words of a cue': setlist => {
    const entry = firstWith('cues', setlist)
    const sources = { shared: entry.cues ?? [], private: [] }
    const [cue] = sources.shared
    assert.ok(cue)
    withCues(entry, putCue(sources, withText(cue, 'Quickly'), 'shared').shared)
  },
  'cues put where they are on a chart that changed': setlist => {
    const entry = firstWith('cues', setlist)
    const sources = { shared: entry.cues ?? [], private: [] }
    const healed = healSources(SECTIONS, sources, ['shared'])
    // (none where it was done already)
    if (healed) withCues(entry, healed.shared)
  },
  'the order a song is sung in': setlist => {
    const entry = firstWith('structure', setlist)
    const { structure } = entry
    assert.ok(structure)
    entry.structure = editedStructure(structure, ['b', 'a'])
  },
}
const edit = fc.constantFrom(...Object.keys(EDITS))
const change = (name: string, setlist: Setlist) => {
  const draft = clone(setlist)
  EDITS[name]?.(draft)
  return draft
}

test('each edit here is one: it changes what is sent', () => {
  for (const name of Object.keys(EDITS))
    assert.notDeepEqual(toSend(change(name, received(SETLIST))), toSend(received(SETLIST)), name)
})

test('a setlist is sent back with what a newer app put in it, whatever was edited', async () => {
  await fc.assert(
    fc.property(newerSetlist, fc.array(edit, { maxLength: 4 }), (from, edits) => {
      const there = toSend(edits.reduce((setlist, name) => change(name, setlist), received(from)))
      assert.deepEqual(lostFrom(from, there), [])
    }),
    params
  )
})

test('a setlist nobody edited is sent back as it came: a device must not find it changed', async () => {
  await fc.assert(
    fc.property(newerSetlist, from => {
      assert.deepEqual(toSend(received(from)), sent(from))
    }),
    params
  )
})

test('a field that a newer app took away again is not brought back', () => {
  const from = withNewFields(SETLIST, () => 'was here')
  const after = toSend(received({ ...SETLIST, version: 4 }, received(from)))
  assert.equal(JSON.stringify(after).includes(NEWER), false)
})

test('an edit made offline is merged into what a newer app wrote meanwhile, with all of that kept', async () => {
  await fc.assert(
    fc.property(newerSetlist, newerSetlist, edit, (before, meanwhile, name) => {
      const base = received(before)
      const mine = toSend(change(name, base))
      const merged = mergeSpaceRecord('setlist', toSend(base), mine, sent(meanwhile))
      // (a cue, or the structure, that both changed is the one changed here: they are merged whole)
      const whole = /cue|sung in/.test(name) ? /^songs\.0\.(cues|extra)/ : /^$/
      const lost = lostFrom(meanwhile, sent(merged.record)).filter(path => !whole.test(path))
      assert.deepEqual(lost, [])
    }),
    params
  )
})

test('what is in a note, an owner or a structure of a kind this app cannot read goes back as it came', () => {
  const from = {
    ...SETLIST,
    body: { note: { text: 'x', bold: true }, owner: ['Ann'], ownerId: 7 },
    songs: SETLIST.songs
      .slice(0, 1)
      .map(song => ({ ...song, extra: { structure: { steps: [], loops: 2 } } })),
  }
  assert.deepEqual(toSend(change('another order', received(from))), sent(from))
})

test('a field that was kept while it was not known, and is known since an update, is not sent as if it were empty', () => {
  // (as a device has it that kept `leaderName` while its app did not know of one)
  const { leaderName: _notKnown, ...kept } = received(SETLIST)
  const updated = { ...kept, unknown: { leaderName: 'Ann' } } as Setlist
  assert.equal(toSend(updated).leaderName, 'Ann')
  assert.equal(toSend({ ...updated, leaderName: 'Bob' }).leaderName, 'Bob')
})

// ---- the Worker ----

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

async function worker() {
  const { db, sql } = d1Db()
  sql.prepare("INSERT INTO accounts (account_id, created_at) VALUES ('me', ?)").run(T)
  sql
    .prepare("INSERT INTO libraries (library_id, account_id, created_at) VALUES ('lib', 'me', ?)")
    .run(T)
  for (const id of ['a', 'b'])
    sql
      .prepare(
        "INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES ('lib', ?, ?, 'S', 1, ?)"
      )
      .run(`uuid-${id}`, id, T)
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    ASSETS: { fetch: async () => new Response() },
  } satisfies Env
  const token = await signAccessToken(
    { accountId: 'me', sessionId: 's', email: 'me@example.com' },
    env
  )
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    request.headers.set('Authorization', `Bearer ${token}`)
    return modelRequest(request, env)
  }
  const ask = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`https://example.test${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await response.json() }
  }
  return { sql, fetch, ask }
}

test('the Worker keeps what a newer app put in a setlist, wherever it is, and gives it to every device', async () => {
  const { ask, sql } = await worker()
  let version: number | null = null
  await fc.assert(
    fc.asyncProperty(newerSetlist, async from => {
      const op: SpaceOp = {
        kind: 'setlist',
        op: 'put',
        id: from.setlistId,
        baseVersion: version,
        record: from,
      }
      const put = await ask('POST', '/api/v2/account/setlists/batch', { ops: [op] })
      assert.deepEqual(put, {
        status: 200,
        body: { results: [{ status: 'ok', version: (version ?? 0) + 1 }] },
      })
      version = (version ?? 0) + 1
      const { body } = await ask('GET', '/api/v2/account/setlists')
      assert.deepEqual(lostFrom(from, body.setlists[0]), [])
    }),
    { ...params, numRuns: Math.min(params.numRuns, 50) }
  )
  sql.close()
})

/** (the setlists and the songs are by id: a new field among them would be another setlist) */
const newerDocument = newerThan(OVERLAYS, ['setlists', 'songs'])

/** The account has the setlist and the songs that the document is of */
async function workerWithDocument() {
  const server = await worker()
  await server.ask('POST', '/api/v2/account/setlists/batch', {
    ops: [{ kind: 'setlist', op: 'put', id: 'sunday', baseVersion: null, record: SETLIST }],
  })
  let version = 0
  const write = async (body: unknown) => {
    const put = await server.ask('PUT', '/api/v2/account/overlays', { baseVersion: version, body })
    assert.deepEqual(put, { status: 200, body: { version: version + 1 } })
    version++
  }
  const read = async () => {
    const { body } = await server.ask('GET', '/api/v2/account/overlays')
    version = body.version
    return body.body as typeof OVERLAYS
  }
  return { ...server, write, read }
}

test('the Worker keeps the settings and the parts of what a person keeps for themselves that it does not know', async () => {
  const { sql, write, read } = await workerWithDocument()
  await fc.assert(
    fc.asyncProperty(newerDocument, async document => {
      await write(document)
      assert.deepEqual(await read(), document)
    }),
    { ...params, numRuns: Math.min(params.numRuns, 50) }
  )
  sql.close()
})

// ---- what a person keeps for themselves, on the device ----

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => void values.set(name, value),
    removeItem: (name: string) => void values.delete(name),
  }
}
type Storage = ReturnType<typeof memoryStorage>

/** Run what reads and writes the browser's storage on this one */
function onStorage<V>(storage: Storage, work: () => V): V {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  try {
    return work()
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
}

function device(fetch: typeof globalThis.fetch) {
  const storage = memoryStorage()
  let setlist = received(SETLIST)
  const songs = [{ id: 'a', uuid: 'uuid-a', isDefault: true }]
  const input = {
    connection: { origin: 'https://example.test', fetch },
    storage,
    db: {
      spaceId: 'personal',
      getAllSetlists: async () => [clone(setlist)],
      getSetlist: async () => clone(setlist),
      getAllSongs: async () => songs,
      saveSetlist: async (next: Setlist) => {
        setlist = clone(next)
        return next
      },
    },
  } as unknown as OverlayInput
  return { storage, sync: () => syncOverlays(input) }
}

const SONGS = [
  { songId: 'a', songUuid: 'uuid-a' },
  { songId: 'b', songUuid: 'uuid-b' },
]
/** What a person sets for themselves in a setlist, as the page does it */
const SETTINGS: Record<string, (storage: Storage) => void> = {
  'a capo': storage =>
    onStorage(storage, () => {
      const state = loadSetlistLocalState('sunday', SONGS)
      saveSetlistLocalState('sunday', { ...state, capoValues: { 0: 5 } }, SONGS)
    }),
  'a tuning': storage => onStorage(storage, () => saveSetlistTuning('sunday', 2, SONGS)),
  'an instrument': storage => onStorage(storage, () => saveSetlistPitch('sunday', 'eb', SONGS)),
  'a pad set for a song': storage =>
    onStorage(storage, () => setSongUserPref('a', 'personal', 'padSetId', 'SET2')),
  'a setting': storage => storage.setItem('pitch', 'F'),
}

test('a person’s own settings are sent back with what a newer app put in them, whatever is set here', async () => {
  const server = await workerWithDocument()
  await fc.assert(
    fc.asyncProperty(
      newerDocument,
      fc.subarray(Object.keys(SETTINGS), { minLength: 1 }),
      async (document, set) => {
        await server.read()
        await server.write(document)
        const { storage, sync } = device(server.fetch)
        await sync()
        assert.deepEqual(await sync(), { sent: 0, taken: 0 }, 'nothing was changed here')
        assert.deepEqual(await server.read(), document)
        for (const name of set) SETTINGS[name]?.(storage)
        await sync()
        const there = await server.read()
        assert.deepEqual(lostFrom(document, there), [])
        assert.notDeepEqual(there, document, 'what was set here is there')
      }
    ),
    { ...params, numRuns: Math.min(params.numRuns, 40) }
  )
  server.sql.close()
})

test('what a newer app keeps for a setlist goes with it: deleted on another device, it is not brought back', async () => {
  const server = await workerWithDocument()
  await server.write({ ...OVERLAYS, setlists: { sunday: { [NEWER]: 1, state: { v: 2 } } } })
  const { storage, sync } = device(server.fetch)
  await sync()
  await server.write({ ...OVERLAYS, setlists: { sunday: {} } })
  await sync()
  SETTINGS['a setting']?.(storage)
  await sync()
  assert.deepEqual((await server.read()).setlists, { sunday: {} })
  server.sql.close()
})

test('a part of an overlay that was kept while it was not known, and is known since an update, is used, and is not sent as a change', async () => {
  const server = await workerWithDocument()
  await server.write(OVERLAYS)
  const { storage, sync } = device(server.fetch)
  await sync()
  // (as a device has it whose app did not know of a setlist's `state`)
  const state = storage.getItem('state-sunday') ?? ''
  storage.removeItem('state-sunday')
  storage.setItem(
    'overlay-unknown-personal',
    JSON.stringify({ 'setlist:sunday': { state: JSON.parse(state) } })
  )
  assert.deepEqual(await sync(), { sent: 0, taken: 0 })
  assert.equal(storage.getItem('state-sunday'), state)
  assert.equal(storage.getItem('overlay-unknown-personal'), '{}')
  assert.deepEqual(await server.read(), OVERLAYS)
  server.sql.close()
})

test('the state of a setlist kept by a newer version is read as far as it can be, and not made again as if there were none', async () => {
  await fc.assert(
    fc.property(newValue, value => {
      const storage = memoryStorage()
      const { state } = OVERLAYS.setlists.sunday
      const newer = { ...state, v: 3, [NEWER]: value }
      storage.setItem('state-sunday', JSON.stringify(newer))
      assert.equal(
        onStorage(storage, () => loadSongCapo('sunday', SONGS[0] as (typeof SONGS)[0], 0)),
        2
      )
      SETTINGS['a tuning']?.(storage)
      assert.deepEqual(JSON.parse(storage.getItem('state-sunday') ?? ''), { ...newer, tuning: 2 })
    }),
    params
  )
})
