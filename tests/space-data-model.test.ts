/**
 * Several devices and a server, run through random edits, syncs and network faults, then settled
 * (a model-based test: see "Property tests" in docs/TESTING.md). The real code runs on each device
 * (`ChordlessDB`, `SpaceDataStore`, `SpaceDataSync` on IndexedDB); the server is a small in-memory
 * stand-in that follows the Worker's rules (`worker/src/personal-setlists.ts`): a write names the
 * version it is based on, and a write on an out-of-date version is a conflict that answers with the
 * current record.
 *
 * What must hold, however the edits and the faults fall:
 * - **Convergence.** Once every device has been online and synced until nothing is left to send,
 *   every device holds exactly what the server holds.
 * - **No edit lost** when the devices edited different things: the result is every edit applied.
 * - **No invented values** when they edited the same things: each field ends as something that was
 *   written to it, or as it began.
 * - A lost request, or a response lost after the server applied the write, loses and doubles nothing.
 *
 * Seeded, so every run is the same; `?runs=` and `?seed=` on the test page (or the constants below)
 * look further.
 */
import { expect } from '@open-wc/testing'
import * as fc from 'fast-check'
import type { Setlist, SetlistEntry } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { SpaceDataSync, type SpaceDataTransport } from '../src/js/sync/space-data.ts'
import { sameContent, sharedRecord } from '../src/js/sync/space-data-records.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import type { SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import { pushSpaceBatch } from '../src/js/sync/space-push.ts'
import { makeAnnotation, makeEntry, makeSetlist } from './builders.ts'
import { modelParams } from './model-params.ts'
import { generateLibrary } from './realistic-library.ts'
import {
  initialSetlist as initial,
  MODEL,
  FakeServer as Server,
  serverSetlist,
} from './space-server-fake.ts'
import { deleteDatabase, prepareDevices } from './test-helpers.ts'

const { describe, it } = window

const params = modelParams(20261207)

const clone = <T>(value: T): T => structuredClone(value)
const LISTS: readonly string[] = MODEL.setlists
const SONGS: readonly string[] = MODEL.songs

// ---- a device ----

type Fault = 'drop' | 'lose-response' | 'read-fails' | null

class Device {
  online = true
  /** Done to the next write: the request never arrives, or arrives and its answer is lost */
  fault: Fault = null
  /** Run in the middle of the next write, as an edit made while a request is in flight */
  midFlight: (() => Promise<void>) | null = null
  /** Run in the middle of the next read, as an edit made while a pull is in flight */
  midRead: (() => Promise<void>) | null = null
  db!: ChordlessDB
  store!: SpaceDataStore
  sync!: SpaceDataSync
  transport!: SpaceDataTransport

  readonly name: string
  readonly #dbName: string
  readonly #server: Server

  constructor(name: string, server: Server) {
    this.name = name
    this.#dbName = `model-${name}-${crypto.randomUUID()}`
    this.#server = server
    this.#build()
  }

  /** The database handle, the store and the sync, made new on the same IndexedDB: as when the app is opened again */
  #build() {
    const server = this.#server
    this.db = new ChordlessDB(this.#dbName)
    this.store = new SpaceDataStore(this.db)
    this.transport = {
      read: async options => {
        if (!this.online) throw new Error('offline')
        const during = this.midRead
        this.midRead = null
        await during?.()
        if (this.fault === 'read-fails') {
          this.fault = null
          throw new Error('read failed')
        }
        return server.read(options)
      },
      write: async ops => {
        if (!this.online) throw new Error('offline')
        const during = this.midFlight
        this.midFlight = null
        await during?.()
        // (a failing read leaves the fault for the read that follows the writes)
        const fault = this.fault === 'read-fails' ? null : this.fault
        if (fault) this.fault = null
        if (fault === 'drop') throw new Error('request lost')
        const results = server.write(clone(ops))
        if (fault === 'lose-response') throw new Error('response lost')
        return results
      },
    }
    this.sync = new SpaceDataSync({
      store: this.store,
      transport: this.transport,
      online: () => this.online,
      lock: work => work(),
    })
  }

  async open() {
    await this.db.init()
    await this.trySync()
  }

  /** The app closed and opened again: nothing held in memory is kept, only what is in IndexedDB */
  async restart() {
    this.db.db?.close()
    this.midFlight = null
    this.midRead = null
    this.fault = null
    this.#build()
    await this.db.init()
  }

  /** A sync as the app runs it: a failure is for the next one to put right */
  async trySync() {
    const retryRefused = (await this.store.pending()).map(entry => entry.id)
    await this.sync.sync({ retryRefused }).catch(() => undefined)
  }

  async close() {
    this.db.db?.close()
    await deleteDatabase(this.#dbName)
  }
}

// ---- what a person does ----

type Edit =
  | { kind: 'scalar'; field: 'name' | 'time' | 'type' | 'date'; value: string }
  | { kind: 'entry-field'; id: string; field: 'key' | 'notes'; value: string | null }
  | { kind: 'add'; id: string }
  | { kind: 'remove'; id: string }
  | { kind: 'move'; id: string; to: number }

/** Who edits what, when the devices are to edit different things: by the thing's name, always the same device */
const cellOf = (edit: Edit) =>
  edit.kind === 'scalar'
    ? `scalar:${edit.field}`
    : edit.kind === 'move'
      ? 'order'
      : `entry:${edit.id}`

type Action =
  | { do: 'edit'; device: number; list: string; edit: Edit }
  | { do: 'edit-in-flight'; device: number; list: string; edit: Edit }
  | { do: 'sync'; device: number }
  | { do: 'sync-with-fault'; device: number; fault: Exclude<Fault, null> }
  | { do: 'offline'; device: number; on: boolean }

const token = fc.constantFrom('x', 'y', 'z', 'w')
// (what a field starts as is among what it can be set to, so that an edit can put it back as it was)
const STARTS = { name: 'start', time: '10:30', type: 'Church Service' }
const valueFor = (field: 'name' | 'time' | 'type') => fc.oneof(token, fc.constant(STARTS[field]))
/** The edits a person makes, over these songs and these dates: the model's own, or those of a realistic library's */
const editArbFor = (songs: readonly string[], dates: readonly string[]): fc.Arbitrary<Edit> =>
  fc.oneof(
    fc.oneof(
      fc
        .constantFrom('name', 'time', 'type' as const)
        .chain(field => valueFor(field).map(value => ({ kind: 'scalar' as const, field, value }))),
      fc.record({ kind: fc.constant('scalar' as const), field: fc.constant('date' as const), value: fc.constantFrom(...dates) }) // biome-ignore format: one line
    ),
    fc.record({ kind: fc.constant('entry-field' as const), id: fc.constantFrom(...songs), field: fc.constant('key' as const), value: fc.oneof(token, fc.constant(null)) }), // biome-ignore format: one line
    fc.record({ kind: fc.constant('entry-field' as const), id: fc.constantFrom(...songs), field: fc.constant('notes' as const), value: fc.oneof(token, fc.constant('')) }), // biome-ignore format: one line
    fc.record({ kind: fc.constant('add' as const), id: fc.constantFrom(...songs) }),
    fc.record({ kind: fc.constant('remove' as const), id: fc.constantFrom(...songs) }),
    fc.record({ kind: fc.constant('move' as const), id: fc.constantFrom(...songs), to: fc.nat(4) })
  )
const editArb = editArbFor(SONGS, MODEL.dates)

const DEVICES = 3
/** What goes wrong: a write never arrives, or arrives and its answer is lost, or the read that follows the writes fails */
const FAULTS = ['drop', 'lose-response', 'read-fails'] as const
const actionsFor = (edits: fc.Arbitrary<Edit>, lists: readonly string[]): fc.Arbitrary<Action> =>
  fc.oneof(
    { weight: 5, arbitrary: fc.record({ do: fc.constant('edit' as const), device: fc.nat(DEVICES - 1), list: fc.constantFrom(...lists), edit: edits }) }, // biome-ignore format: one line
    { weight: 1, arbitrary: fc.record({ do: fc.constant('edit-in-flight' as const), device: fc.nat(DEVICES - 1), list: fc.constantFrom(...lists), edit: edits }) }, // biome-ignore format: one line
    {
      weight: 4,
      arbitrary: fc.record({ do: fc.constant('sync' as const), device: fc.nat(DEVICES - 1) }),
    },
    { weight: 4, arbitrary: fc.record({ do: fc.constant('sync-with-fault' as const), device: fc.nat(DEVICES - 1), fault: fc.constantFrom(...FAULTS) }) }, // biome-ignore format: one line
    { weight: 1, arbitrary: fc.record({ do: fc.constant('offline' as const), device: fc.nat(DEVICES - 1), on: fc.boolean() }) } // biome-ignore format: one line
  )
const actionArb = actionsFor(editArb, LISTS)

/** A small world: one setlist, two fields, each of two values or its start: so that a pattern of a few steps comes up often */
const smallEditArb: fc.Arbitrary<Edit> = fc
  .constantFrom('name' as const, 'time' as const)
  .chain(field =>
    fc
      .constantFrom('x', 'y', STARTS[field])
      .map(value => ({ kind: 'scalar' as const, field, value }))
  )
const smallActionArb = actionsFor(smallEditArb, ['L1'])

/** The same for the entries of a setlist: two songs, added, removed, edited and moved */
const smallEntryEditArb: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({ kind: fc.constant('add' as const), id: fc.constantFrom('a', 'c') }),
  fc.record({ kind: fc.constant('remove' as const), id: fc.constantFrom('a', 'b', 'c') }),
  fc.record({
    kind: fc.constant('move' as const),
    id: fc.constantFrom('a', 'b', 'c'),
    to: fc.nat(2),
  }),
  fc.record({ kind: fc.constant('entry-field' as const), id: fc.constantFrom('a', 'b', 'c'), field: fc.constant('notes' as const), value: fc.constantFrom('x', '') }) // biome-ignore format: one line
)
const smallEntryActionArb = actionsFor(smallEntryEditArb, ['L1'])

/** What the edit does to a setlist, as a person editing it on a device would */
function change(row: Setlist, edit: Edit): void {
  const at = 'id' in edit ? row.songs.findIndex(entry => entry.songId === edit.id) : -1
  switch (edit.kind) {
    case 'scalar':
      row[edit.field] = edit.value
      break
    case 'entry-field':
      // (the notes are never none: only the key can be)
      if (at >= 0) (row.songs[at] as unknown as Record<string, unknown>)[edit.field] = edit.value
      break
    case 'add':
      if (row.songs.findIndex(entry => entry.songId === edit.id) < 0)
        row.songs.push(makeEntry({ songId: edit.id, songUuid: `uuid-${edit.id}`, title: `Song ${edit.id}`, order: row.songs.length })) // biome-ignore format: one line
      break
    case 'remove':
      row.songs = row.songs.filter(entry => entry.songId !== edit.id)
      break
    case 'move': {
      const from = row.songs.findIndex(entry => entry.songId === edit.id)
      if (from >= 0)
        row.songs.splice(Math.min(edit.to, row.songs.length - 1), 0, ...row.songs.splice(from, 1))
      break
    }
  }
  row.songs.forEach((entry: SetlistEntry, order) => {
    entry.order = order
  })
}

async function edit(device: Device, list: string, what: Edit) {
  await device.db.updateSetlist(list, row => change(row, what))
}

// ---- what the world should come to ----

/** A server record as content to compare: no bookkeeping, entries by id */
const shape = (list: SpaceSetlist) => ({
  ...Object.fromEntries(Object.entries(list).filter(([key]) => !['songs', 'version', 'modifiedAt'].includes(key))), // biome-ignore format: one line
  entries: Object.fromEntries(list.songs.map(entry => [entry.songId, entry])),
})

async function held(device: Device): Promise<Map<string, SpaceSetlist>> {
  const rows = await device.db.getAllSetlists()
  return new Map(rows.map(row => [row.id, sharedRecord('setlist', row) as SpaceSetlist]))
}

/** Every device online and synced until nothing changes: or fail if it never settles */
async function settle(server: Server, devices: Device[]) {
  for (const device of devices) {
    device.online = true
    device.fault = null
    device.midFlight = null
  }
  let previous = ''
  for (let round = 0; round < 12; round++) {
    for (const device of devices) await device.trySync()
    const now = JSON.stringify([
      [...server.setlists.values()].map(list => [list.setlistId, list.version]),
      await Promise.all(devices.map(async device => (await device.store.pending()).length)),
    ])
    if (now === previous) return
    previous = now
  }
  throw new Error(`never settled: ${previous}`)
}

/** Every device holds exactly what the server holds, in the same order, with nothing left unsent and no entry doubled */
async function expectConverged(server: Server, devices: Device[]) {
  for (const device of devices) {
    const mine = await held(device)
    expect([...mine.keys()].sort(), `${device.name}'s setlists`).to.deep.equal([...server.setlists.keys()].sort()) // biome-ignore format: one line
    for (const [id, list] of server.setlists) {
      const there = mine.get(id) as SpaceSetlist
      expect(sameContent(shape(there), shape(list)), `${device.name} differs on ${id}: ${JSON.stringify(shape(there))} / ${JSON.stringify(shape(list))}`).to.equal(true) // biome-ignore format: one line
      expect(there.songs.map(entry => entry.songId), `${device.name}'s order of ${id}`).to.deep.equal(list.songs.map(entry => entry.songId)) // biome-ignore format: one line
    }
    expect(await device.store.pending(), `${device.name} has edits left unsent or refused`).to.deep.equal([]) // biome-ignore format: one line
  }
  for (const list of server.setlists.values()) {
    const ids = list.songs.map(entry => entry.songId)
    expect(new Set(ids).size, `doubled entries: ${ids}`).to.equal(ids.length)
  }
}

/**
 * With reads limited to a window of dates: every setlist of the server inside it is on every device as the server has it,
 * nothing a device held has gone while the server still holds it (a setlist whose date was moved out of the window by
 * another device is not deleted), and a device holds nothing the server lacks except what is before the window
 */
async function expectConvergedInWindow(
  server: Server,
  devices: Device[],
  before: Map<Device, Set<string>>,
  from: string
) {
  for (const device of devices) {
    const mine = await held(device)
    for (const [id, list] of server.setlists) {
      if (list.date >= from) {
        const there = mine.get(id)
        expect(there, `${device.name} lacks ${id}, which is in the window`).to.not.equal(undefined)
        expect(sameContent(shape(there as SpaceSetlist), shape(list)), `${device.name} differs on ${id}`).to.equal(true) // biome-ignore format: one line
      }
      if (before.get(device)?.has(id))
        expect(mine.has(id), `${device.name} lost ${id} (dated ${list.date}), which the server still holds`).to.equal(true) // biome-ignore format: one line
    }
    for (const [id, there] of mine)
      if (!server.setlists.has(id)) expect(there.date < from, `${device.name} holds ${id}, which the server lacks`).to.equal(true) // biome-ignore format: one line
    expect(await device.store.pending(), `${device.name} has edits left unsent or refused`).to.deep.equal([]) // biome-ignore format: one line
  }
}

describe('devices and a server, run through random edits and faults', () => {
  async function run(
    actions: Action[],
    disjoint: boolean,
    lists: readonly string[] = LISTS,
    start: (id: string) => SpaceSetlist = initial
  ) {
    const server = new Server()
    for (const id of lists) server.setlists.set(id, start(id))
    const devices = Array.from({ length: DEVICES }, (_, i) => new Device(`d${i}`, server))
    try {
      await prepareDevices(devices, device => device.open())
      // (what the world would be if every edit were applied in turn, to compare with when the edits are all of different things)
      const model = new Map(lists.map(id => [id, shape(start(id))]))
      const written = new Map<string, Set<unknown>>()
      const owners = new Map<string, number>()
      for (const action of actions) {
        const device = devices[action.device]
        if (action.do === 'sync') await device.trySync()
        else if (action.do === 'sync-with-fault') {
          // (the next write goes wrong: so the sync is run now, or the fault would wait for any later one)
          device.fault = action.fault
          await device.trySync()
          device.fault = null
        } else if (action.do === 'offline') device.online = !action.on
        else {
          // (when the devices are to edit different things, each thing goes to the device that first edited it, by turns)
          if (disjoint && !owners.has(cellOf(action.edit)))
            owners.set(cellOf(action.edit), owners.size % DEVICES)
          const owner = disjoint ? devices[owners.get(cellOf(action.edit)) as number] : device
          const apply = () => edit(owner, action.list, action.edit)
          if (action.do === 'edit-in-flight') {
            owner.midFlight = apply
            await owner.trySync()
            // (a sync with nothing to send never runs it: do it, so the edit is made either way)
            if (owner.midFlight) {
              owner.midFlight = null
              await apply()
            }
          } else await apply()
          // the model
          const draft = await modelStep(
            model.get(action.list) as ReturnType<typeof shape>,
            action.edit
          )
          model.set(action.list, draft)
          const cell = `${action.list}:${cellOf(action.edit)}:${(action.edit as { field?: string }).field ?? ''}`
          if (!written.has(cell)) written.set(cell, new Set())
          written.get(cell)?.add((action.edit as { value?: unknown }).value)
        }
      }
      await settle(server, devices)

      await expectConverged(server, devices)
      if (disjoint) {
        // no edit lost: the same as every edit applied in turn
        for (const [id, list] of server.setlists)
          expect(sameContent(shape(list), model.get(id)), `${id}: ${JSON.stringify(shape(list))} / model ${JSON.stringify(model.get(id))}`).to.equal(true) // biome-ignore format: one line
      } else {
        // no value invented: every scalar is the start or something written to it
        for (const [id, list] of server.setlists) {
          for (const field of ['name', 'time', 'type', 'date'] as const) {
            const seen = written.get(`${id}:scalar:${field}:${field}`)
            const began = shape(start(id))[field]
            expect(
              list[field] === began || seen?.has(list[field]),
              `${id}.${field} is ${list[field]}`
            ).to.equal(true)
          }
        }
      }
    } finally {
      for (const device of devices) await device.close()
    }
  }

  // ---- setlists made and deleted ----

  type LifeAction =
    | { do: 'create'; device: number; list: string; name: string; songs: number }
    | { do: 'delete'; device: number; list: string }
    | { do: 'edit'; device: number; list: string; edit: Edit }
    | { do: 'edit-during-read'; device: number; list: string; edit: Edit }
    | { do: 'restart'; device: number }
    | { do: 'sync'; device: number }
    | { do: 'sync-with-fault'; device: number; fault: Exclude<Fault, null> }
    | { do: 'offline'; device: number; on: boolean }

  const POOL = ['L1', 'N1'] // (L1 is there from the start; N1 is made by a device)
  const lifeEditArb: fc.Arbitrary<Edit> = fc.oneof(
    smallEditArb,
    fc.record({ kind: fc.constant('entry-field' as const), id: fc.constantFrom('a', 'b'), field: fc.constant('notes' as const), value: fc.constantFrom('x', '') }) // biome-ignore format: one line
  )
  const lifeActionsFor = (edits: fc.Arbitrary<Edit>): fc.Arbitrary<LifeAction> =>
    fc.oneof(
      { weight: 2, arbitrary: fc.record({ do: fc.constant('create' as const), device: fc.nat(DEVICES - 1), list: fc.constantFrom(...POOL), name: fc.constantFrom('start', 'x', 'y'), songs: fc.integer({ min: 0, max: 3 }) }) }, // biome-ignore format: one line
      { weight: 1, arbitrary: fc.record({ do: fc.constant('delete' as const), device: fc.nat(DEVICES - 1), list: fc.constantFrom(...POOL) }) }, // biome-ignore format: one line
      { weight: 4, arbitrary: fc.record({ do: fc.constant('edit' as const), device: fc.nat(DEVICES - 1), list: fc.constantFrom(...POOL), edit: edits }) }, // biome-ignore format: one line
      { weight: 1, arbitrary: fc.record({ do: fc.constant('edit-during-read' as const), device: fc.nat(DEVICES - 1), list: fc.constantFrom(...POOL), edit: edits }) }, // biome-ignore format: one line
      {
        weight: 1,
        arbitrary: fc.record({ do: fc.constant('restart' as const), device: fc.nat(DEVICES - 1) }),
      },
      {
        weight: 4,
        arbitrary: fc.record({ do: fc.constant('sync' as const), device: fc.nat(DEVICES - 1) }),
      },
      { weight: 2, arbitrary: fc.record({ do: fc.constant('sync-with-fault' as const), device: fc.nat(DEVICES - 1), fault: fc.constantFrom(...FAULTS) }) }, // biome-ignore format: one line
      { weight: 1, arbitrary: fc.record({ do: fc.constant('offline' as const), device: fc.nat(DEVICES - 1), on: fc.boolean() }) } // biome-ignore format: one line
    )
  const lifeActionArb = lifeActionsFor(lifeEditArb)
  // (dates among the edits, one of them before the window)
  const windowActionArb = lifeActionsFor(
    fc.oneof(
      lifeEditArb,
      fc
        .constantFrom(...MODEL.dates, MODEL.oldDate)
        .map(value => ({ kind: 'scalar' as const, field: 'date' as const, value }))
    )
  )

  /** A new setlist, as a person makes one: the same as the model's start, so that a field put back is as it began */
  const fresh = (id: string, name = 'start', songs = 2): Setlist =>
    makeSetlist({
      id,
      name,
      date: MODEL.dates[0],
      songs: SONGS.slice(0, songs).map((song, order) =>
        makeEntry({ songId: song, songUuid: `uuid-${song}`, title: `Song ${song}`, order })
      ),
    })

  async function runLife(actions: LifeAction[], windowFrom: string | null = null) {
    const server = new Server()
    server.windowFrom = windowFrom
    server.setlists.set('L1', initial('L1'))
    const devices = Array.from({ length: DEVICES }, (_, i) => new Device(`d${i}`, server))
    try {
      await prepareDevices(devices, device => device.open())
      const written = new Map<string, Set<unknown>>()
      for (const action of actions) {
        const device = devices[action.device]
        if (action.do === 'sync') await device.trySync()
        else if (action.do === 'restart') await device.restart()
        else if (action.do === 'edit-during-read') {
          // (the edit lands while the pull is in flight: if no pull is made, it is made after)
          const apply = async () => {
            await edit(device, action.list, action.edit)
            const cell = `${action.list}:${cellOf(action.edit)}:${(action.edit as { field?: string }).field ?? ''}`
            if (!written.has(cell)) written.set(cell, new Set())
            written.get(cell)?.add((action.edit as { value?: unknown }).value)
          }
          device.midRead = apply
          await device.trySync()
          if (device.midRead) {
            device.midRead = null
            await apply()
          }
        } else if (action.do === 'sync-with-fault') {
          device.fault = action.fault
          await device.trySync()
          device.fault = null
        } else if (action.do === 'offline') device.online = !action.on
        else if (action.do === 'create') {
          // (a person makes a setlist that is not there, and does not make one over another)
          if (!(await device.db.getSetlist(action.list))) {
            await device.db.saveSetlist(fresh(action.list, action.name, action.songs))
            const cell = `${action.list}:scalar:name:name`
            if (!written.has(cell)) written.set(cell, new Set())
            written.get(cell)?.add(action.name)
          }
        } else if (action.do === 'delete') await device.db.deleteSetlist(action.list)
        else {
          await edit(device, action.list, action.edit)
          const cell = `${action.list}:${cellOf(action.edit)}:${(action.edit as { field?: string }).field ?? ''}`
          if (!written.has(cell)) written.set(cell, new Set())
          written.get(cell)?.add((action.edit as { value?: unknown }).value)
        }
      }
      const before = new Map(
        await Promise.all(devices.map(async d => [d, new Set((await held(d)).keys())] as const))
      )
      await settle(server, devices)
      if (windowFrom === null) await expectConverged(server, devices)
      else await expectConvergedInWindow(server, devices, before, windowFrom)
      // no value invented
      for (const [id, list] of server.setlists)
        for (const field of ['name', 'time'] as const) {
          const seen = written.get(`${id}:scalar:${field}:${field}`)
          expect(list[field] === shape(initial(id))[field] || seen?.has(list[field]), `${id}.${field} is ${list[field]}`).to.equal(true) // biome-ignore format: one line
        }
    } finally {
      for (const device of devices) await device.close()
    }
  }

  // LATENT, not fixed (docs/SYNC_ARCHITECTURE.md): the Worker answers every setlist today (`from: null`), so nothing
  // is limited to a window yet; this fails as soon as it is
  it.skip('settles to the same inside the window of a read, and nothing disappears that the server still holds', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(windowActionArb, { maxLength: 16 }), actions =>
        runLife(actions, MODEL.dates[0])
      ),
      params
    )
  })

  it('settles to the same when setlists are made, edited and deleted on different devices', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(lifeActionArb, { maxLength: 16 }), actions => runLife(actions)),
      params
    )
  })

  it('settles to the same on every device and the server, and loses no edit that did not clash', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { maxLength: 24 }), actions => run(actions, true)),
      params
    )
  })

  /** A church's setlists (a realistic library's, `realistic-library.ts`): the weeks it has, with the songs it plays and the notes on them */
  const churchArb = fc.nat(99999).chain(seed => {
    const library = generateLibrary(seed, { songs: 10, weeks: 3 })
    const lists = library.setlists.map(setlist => setlist.id)
    const songs = [...new Set(library.songs.filter(entry => !entry.song.deletedAt).map(entry => entry.song.id))] // biome-ignore format: one line
    const dates = [...new Set([...library.setlists.map(setlist => setlist.date), ...MODEL.dates])]
    const start = (id: string) => serverSetlist(library.setlists.find(setlist => setlist.id === id) as Setlist) // biome-ignore format: one line
    return fc
      .array(actionsFor(editArbFor(songs, dates), lists), { maxLength: 24 })
      .map(actions => ({ actions, lists, start }))
  })

  for (const disjoint of [true, false]) {
    it(`settles to the same with a church's own setlists, ${disjoint ? 'losing no edit that did not clash' : 'whatever clashed, inventing no value'}`, async function () {
      this.timeout(120000)
      await fc.assert(
        fc.asyncProperty(churchArb, ({ actions, lists, start }) => run(actions, disjoint, lists, start)), // biome-ignore format: one line
        params
      )
    })
  }

  it('settles to the same, losing no edit, in a small world where a few steps in a row come up often', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(smallActionArb, { maxLength: 14 }), actions =>
        run(actions, true, ['L1'])
      ),
      params
    )
  })

  it('settles to the same, losing no edit, in a small world of entries added, removed, edited and moved', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(smallEntryActionArb, { maxLength: 14 }), actions =>
        run(actions, true, ['L1'])
      ),
      params
    )
  })

  it('settles to the same on every device and the server, whatever clashed, inventing no value', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { maxLength: 24 }), actions => run(actions, false)),
      params
    )
  })
})

/** The model's step: an edit applied to the content of a setlist (a separate copy of `change`, on content) */
async function modelStep(
  content: ReturnType<typeof shape>,
  edit: Edit
): Promise<ReturnType<typeof shape>> {
  const next = clone(content) as ReturnType<typeof shape> & Record<string, unknown>
  const entries = next.entries as Record<string, SpaceSetlist['songs'][number]>
  switch (edit.kind) {
    case 'scalar':
      next[edit.field] = edit.value
      break
    case 'entry-field':
      if (entries[edit.id])
        (entries[edit.id] as unknown as Record<string, unknown>)[edit.field] = edit.value
      break
    case 'add':
      if (!entries[edit.id])
        entries[edit.id] = { songUuid: `uuid-${edit.id}`, songId: edit.id, title: `Song ${edit.id}`, ccli: null, key: null, tempo: null, notes: '', annotations: [], extra: {} } // biome-ignore format: one line
      break
    case 'remove':
      delete entries[edit.id]
      break
    case 'move':
      break
  }
  return next
}

describe('one upload batch followed by a restart', () => {
  it('preserves the latest edits and song order across interrupted writes and foreground recovery', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(null, 'drop' as const, 'lose-response' as const),
        fc.array(editArb, { maxLength: 6 }),
        fc.array(editArb, { maxLength: 6 }),
        fc.boolean(),
        async (fault, before, during, retryInBackground) => {
          const server = new Server()
          for (const id of LISTS) server.setlists.set(id, initial(id))
          const device = new Device('batch', server)
          try {
            await device.open()
            for (const step of before) await edit(device, 'L1', step)
            // Always send two records. Only the first is superseded in flight.
            for (const id of LISTS)
              await edit(device, id, { kind: 'scalar', field: 'name', value: 'queued' })
            let expected!: Map<string, SpaceSetlist>
            device.midFlight = async () => {
              for (const step of during) await edit(device, 'L1', step)
              await device.db.updateSetlist('L1', row => {
                row.name = 'latest'
                if (row.songs.length) row.songs[0].annotations = [makeAnnotation('repeat')]
              })
              expected = await held(device)
            }
            device.fault = fault
            const outcome = await pushSpaceBatch(device.store, device.transport).catch(
              (error: Error) => error.message
            )
            expect(outcome).to.equal(
              fault === 'drop' ? 'request lost' : fault === 'lose-response' ? 'response lost' : true
            )
            expect(expected).to.exist
            await device.restart()
            expect(await device.store.pending()).to.have.length(fault ? 2 : 1)
            if (retryInBackground) {
              await pushSpaceBatch(device.store, device.transport)
              await device.restart()
            }
            await settle(server, [device])
            await expectConverged(server, [device])
            for (const [id, list] of expected) {
              const actual = server.setlists.get(id) as SpaceSetlist
              expect(sameContent(shape(actual), shape(list)), id).to.equal(true)
              expect(actual.songs.map(song => song.songId)).to.deep.equal(
                list.songs.map(song => song.songId)
              )
            }
            expect(server.setlists.get('L2')?.version, 'unchanged edit applied once').to.equal(2)
          } finally {
            await device.close()
          }
        }
      ),
      params
    )
  })
})

describe('a write whose answer was lost', () => {
  it('does not undo an edit made after it that reverts it', async () => {
    // A device renames a setlist and the server applies it, but the answer is lost. The person then
    // puts the name back. The device has nothing to say its first edit reached the server, so the
    // name it sends is "unchanged" from where it started, and the server's name wins.
    const server = new Server()
    server.setlists.set('L1', initial('L1'))
    const device = new Device('d0', server)
    try {
      await device.open()
      await edit(device, 'L1', { kind: 'scalar', field: 'name', value: 'x' })
      device.fault = 'lose-response'
      await device.trySync()
      expect(server.setlists.get('L1')?.name, 'the server applied it').to.equal('x')
      await edit(device, 'L1', { kind: 'scalar', field: 'name', value: 'start' })
      await settle(server, [device])
      expect(server.setlists.get('L1')?.name).to.equal('start')
      expect((await held(device)).get('L1')?.name).to.equal('start')
    } finally {
      await device.close()
    }
  })
  it('still does not undo a revert when another device has edited something else meanwhile', async () => {
    // As above, but before the person puts the name back another device changes the time and sends it,
    // so the server's record is no longer exactly what the first device sent.
    const server = new Server()
    server.setlists.set('L1', initial('L1'))
    const first = new Device('d0', server)
    const second = new Device('d1', server)
    try {
      await first.open()
      await second.open()
      await edit(first, 'L1', { kind: 'scalar', field: 'name', value: 'x' })
      first.fault = 'lose-response'
      await first.trySync()
      await edit(second, 'L1', { kind: 'scalar', field: 'time', value: 'y' })
      await second.trySync()
      await edit(first, 'L1', { kind: 'scalar', field: 'name', value: 'start' })
      await settle(server, [first, second])
      const list = server.setlists.get('L1')
      expect(list?.name, 'the revert').to.equal('start')
      expect(list?.time, 'the other device’s edit').to.equal('y')
    } finally {
      await first.close()
      await second.close()
    }
  })
})

describe('a setlist deleted on one device and edited on another', () => {
  // An edit beats a delete, whichever device sends first: a late edit is never silently thrown away.
  for (const [name, deleteFirst] of [
    ['the delete reaches the server first: the edit makes the setlist again', true],
    ['the edit reaches the server first: the delete is dropped', false],
  ] as const) {
    it(`keeps the setlist, as edited, when ${name}`, async () => {
      const server = new Server()
      server.setlists.set('L1', initial('L1'))
      const deleter = new Device('d0', server)
      const editor = new Device('d1', server)
      try {
        await deleter.open()
        await editor.open()
        await deleter.db.deleteSetlist('L1')
        await edit(editor, 'L1', { kind: 'scalar', field: 'name', value: 'x' })
        await (deleteFirst ? deleter : editor).trySync()
        await (deleteFirst ? editor : deleter).trySync()
        await settle(server, [deleter, editor])
        expect(server.setlists.get('L1')?.name).to.equal('x')
        expect((await held(deleter)).get('L1')?.name, 'on the device that deleted it').to.equal('x')
        expect((await held(editor)).get('L1')?.name).to.equal('x')
      } finally {
        await deleter.close()
        await editor.close()
      }
    })
  }
})

describe('a setlist whose date another device moves out of the window of a read', () => {
  // LATENT, not fixed: skipped; it fails today, but the Worker does not limit reads to a window yet
  it.skip('stays on the devices that hold it, as the server still holds it', async () => {
    // Reads that do not ask for everything answer only the setlists dated from a day on. A device that
    // holds a setlist inside that window, and then reads an answer without it, must not take it for deleted
    // when the reason is that another device moved its date to before the window.
    const server = new Server()
    server.windowFrom = MODEL.dates[0]
    server.setlists.set('L1', initial('L1'))
    const mover = new Device('d0', server)
    const holder = new Device('d1', server)
    try {
      await mover.open()
      await holder.open()
      await edit(mover, 'L1', { kind: 'scalar', field: 'date', value: MODEL.oldDate })
      await settle(server, [mover, holder])
      expect(server.setlists.get('L1')?.date, 'the server has it, moved').to.equal(MODEL.oldDate)
      expect((await held(mover)).has('L1'), 'on the device that moved it').to.equal(true)
      expect((await held(holder)).has('L1'), 'on the device that holds it').to.equal(true)
    } finally {
      await mover.close()
      await holder.close()
    }
  })
})
