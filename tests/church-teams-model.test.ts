/**
 * A church's teams on devices, run through random edits, syncs, faults and a team taken off a device (a model-based test, like
 * `space-data-model.test.ts`, for what is new when one local IndexedDB database holds several streams: docs/DEVICE_LIBRARIES.md).
 * Each device has ONE database for the church's library, and for each team a handle that sees only that team's setlists
 * (`LibraryScope.teamId`) with its own store and sync, against that team's own server stream. What must hold:
 * - **Convergence per team.** Once every device has synced every team until nothing is left to send, each device holds exactly
 *   what each team's server holds, of that team.
 * - **Isolation.** No team's setlist is ever on another team's server, or held by a device under another team, whatever one
 *   team's sync, edits, faults or removal from the device did.
 *
 * (Taking a team off a device drops that device's unsent changes to it, on purpose, so "no edit lost" is not asked here: see
 * `space-data-model.test.ts` for that.) Seeded; `?runs=` and `?seed=` look further.
 */
import { expect } from '@open-wc/testing'
import * as fc from 'fast-check'
import { ChordlessDB } from '../src/js/db.ts'
import { SpaceDataSync, type SpaceDataTransport } from '../src/js/sync/space-data.ts'
import { sameContent, sharedRecord } from '../src/js/sync/space-data-records.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import type { SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { modelParams } from './model-params.ts'
import { initialSetlist as initial, MODEL, FakeServer as Server } from './space-server-fake.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it } = window

const params = modelParams(20261209)

const clone = <T>(value: T): T => structuredClone(value)
const TEAMS = ['T1', 'T2'] as const
const DEVICES = 2
type Fault = 'drop' | 'lose-response' | 'read-fails'

/** A team's setlists have ids of their own: an id is one record of the library's database, whichever team holds it */
const idOf = (team: string, name: string) => `${team}-${name}`
const POOL = ['L1', 'N1']

interface Stream {
  db: ChordlessDB
  store: SpaceDataStore
  sync: SpaceDataSync
}

class ChurchDevice {
  online = true
  fault: Fault | null = null
  readonly name: string
  readonly #library: string
  readonly #servers: Record<string, Server>
  streams = new Map<string, Stream>()

  constructor(name: string, servers: Record<string, Server>) {
    this.name = name
    this.#library = `church-model-${name}-${crypto.randomUUID()}`
    this.#servers = servers
    this.#build()
  }

  #build() {
    for (const team of TEAMS) {
      const server = this.#servers[team]
      const db = new ChordlessDB(`team-${team}`, 'local', { library: this.#library, teamId: team })
      const store = new SpaceDataStore(db, {
        readKinds: ['setlist', 'person'],
        writeKinds: ['setlist'],
      })
      const transport: SpaceDataTransport = {
        read: async options => {
          if (!this.online) throw new Error('offline')
          if (this.fault === 'read-fails') {
            this.fault = null
            throw new Error('read failed')
          }
          return server.read(options)
        },
        write: async ops => {
          if (!this.online) throw new Error('offline')
          const fault = this.fault === 'read-fails' ? null : this.fault
          if (fault) this.fault = null
          if (fault === 'drop') throw new Error('request lost')
          const results = server.write(clone(ops))
          if (fault === 'lose-response') throw new Error('response lost')
          return results
        },
      }
      const sync = new SpaceDataSync({
        store,
        transport,
        online: () => this.online,
        lock: work => work(),
      })
      this.streams.set(team, { db, store, sync })
    }
  }

  stream(team: string): Stream {
    return this.streams.get(team) as Stream
  }

  async open() {
    for (const { db } of this.streams.values()) await db.init()
    for (const team of TEAMS) await this.trySync(team)
  }

  async restart() {
    for (const { db } of this.streams.values()) db.db?.close()
    this.fault = null
    this.streams = new Map()
    this.#build()
    for (const { db } of this.streams.values()) await db.init()
  }

  async trySync(team: string) {
    const { store, sync } = this.stream(team)
    const retryRefused = (await store.pending()).map(entry => entry.id)
    await sync.sync({ retryRefused }).catch(() => undefined)
  }

  async close() {
    for (const { db } of this.streams.values()) db.db?.close()
    await deleteDatabase(this.#library)
  }
}

// ---- what a person does ----

type Action =
  | {
      do: 'edit'
      device: number
      team: string
      list: string
      field: 'name' | 'time'
      value: string
    }
  | { do: 'create'; device: number; team: string; list: string }
  | { do: 'delete'; device: number; team: string; list: string }
  | { do: 'sync'; device: number; team: string }
  | { do: 'sync-with-fault'; device: number; team: string; fault: Fault }
  | { do: 'offline'; device: number; on: boolean }
  | { do: 'restart'; device: number }
  | { do: 'leave-team'; device: number; team: string }

const device = fc.nat(DEVICES - 1)
const team = fc.constantFrom(...TEAMS)
const list = fc.constantFrom(...POOL)
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant('edit' as const), device, team, list, field: fc.constantFrom('name' as const, 'time' as const), value: fc.constantFrom('x', 'y', 'start') }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constant('create' as const), device, team, list }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('delete' as const), device, team, list }) },
  { weight: 4, arbitrary: fc.record({ do: fc.constant('sync' as const), device, team }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('sync-with-fault' as const), device, team, fault: fc.constantFrom('drop' as const, 'lose-response' as const, 'read-fails' as const) }) }, // biome-ignore format: one line
  {
    weight: 1,
    arbitrary: fc.record({ do: fc.constant('offline' as const), device, on: fc.boolean() }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('restart' as const), device }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('leave-team' as const), device, team }) }
)

const fresh = (id: string) =>
  makeSetlist({
    id,
    name: 'start',
    date: MODEL.dates[0],
    songs: MODEL.songs
      .slice(0, 2)
      .map((song, order) =>
        makeEntry({ songId: song, songUuid: `uuid-${song}`, title: `Song ${song}`, order })
      ),
  })

const shape = (record: SpaceSetlist) => ({
  ...Object.fromEntries(Object.entries(record).filter(([key]) => !['songs', 'version', 'modifiedAt', 'teamId'].includes(key))), // biome-ignore format: one line
  entries: Object.fromEntries(record.songs.map(entry => [entry.songId, entry])),
})

async function settle(servers: Record<string, Server>, devices: ChurchDevice[]) {
  for (const d of devices) {
    d.online = true
    d.fault = null
  }
  let previous = ''
  for (let round = 0; round < 12; round++) {
    for (const d of devices) for (const t of TEAMS) await d.trySync(t)
    const now = JSON.stringify([
      TEAMS.map(t => [...servers[t].setlists.values()].map(l => [l.setlistId, l.version])),
      await Promise.all(
        devices.flatMap(d => TEAMS.map(async t => (await d.stream(t).store.pending()).length))
      ),
    ])
    if (now === previous) return
    previous = now
  }
  throw new Error(`never settled: ${previous}`)
}

async function expectConvergedAndIsolated(
  servers: Record<string, Server>,
  devices: ChurchDevice[]
) {
  for (const t of TEAMS)
    for (const other of TEAMS)
      if (other !== t)
        for (const id of servers[t].setlists.keys())
          expect(id.startsWith(`${t}-`), `${other}'s server holds ${id}`).to.equal(true)
  for (const d of devices) {
    const all = await d.stream('T1').db.getAllSetlists({ acrossLibrary: true })
    for (const row of all)
      expect(row.id.startsWith(`${row.teamId}-`), `${d.name} holds ${row.id} under ${row.teamId}`).to.equal(true) // biome-ignore format: one line
    for (const t of TEAMS) {
      const { db, store } = d.stream(t)
      const mine = new Map(
        (await db.getAllSetlists()).map(row => [
          row.id,
          sharedRecord('setlist', row) as SpaceSetlist,
        ])
      )
      expect([...mine.keys()].sort(), `${d.name}'s setlists of ${t}`).to.deep.equal([...servers[t].setlists.keys()].sort()) // biome-ignore format: one line
      for (const [id, record] of servers[t].setlists) {
        const there = mine.get(id) as SpaceSetlist
        expect(sameContent(shape(there), shape(record)), `${d.name} differs on ${id}: ${JSON.stringify(shape(there))} / ${JSON.stringify(shape(record))}`).to.equal(true) // biome-ignore format: one line
      }
      expect(await store.pending(), `${d.name} has edits of ${t} left unsent or refused`).to.deep.equal([]) // biome-ignore format: one line
    }
  }
}

describe('a church with several teams on devices, run through random edits and faults', () => {
  async function run(actions: Action[]) {
    const servers: Record<string, Server> = {}
    for (const t of TEAMS) {
      servers[t] = new Server()
      const id = idOf(t, 'L1')
      servers[t].setlists.set(id, initial(id))
    }
    const devices = Array.from({ length: DEVICES }, (_, i) => new ChurchDevice(`d${i}`, servers))
    try {
      for (const d of devices) await d.open()
      for (const action of actions) {
        const d = devices[action.device]
        if (action.do === 'offline') d.online = !action.on
        else if (action.do === 'restart') await d.restart()
        else if (action.do === 'sync') await d.trySync(action.team)
        else if (action.do === 'sync-with-fault') {
          d.fault = action.fault
          await d.trySync(action.team)
          d.fault = null
        } else {
          const { db } = d.stream(action.team)
          if (action.do === 'leave-team') await db.removeTeamData()
          else {
            const id = idOf(action.team, action.list)
            if (action.do === 'create') {
              if (!(await db.getSetlist(id))) await db.saveSetlist(fresh(id))
            } else if (action.do === 'delete') await db.deleteSetlist(id)
            else {
              const { field, value } = action
              await db.updateSetlist(id, row => {
                row[field] = value
              })
            }
          }
        }
      }
      await settle(servers, devices)
      await expectConvergedAndIsolated(servers, devices)
    } finally {
      for (const d of devices) await d.close()
    }
  }

  it('keeps each team to its own setlists and settles every team to its server', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionArb, { maxLength: 18 }), actions => run(actions)),
      params
    )
  })
})
