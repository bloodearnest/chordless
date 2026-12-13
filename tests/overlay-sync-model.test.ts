/**
 * Several devices of one person and the server's overlays for the account, run through random changes to what the person keeps
 * for themselves (a setlist's state, the songs added for oneself, a song's choices, the settings that describe them), syncs, lost
 * requests and answers, and going offline, then settled (a model-based test: see docs/PROPERTY_TESTS.md). The real
 * `syncOverlays` runs on each device (with a `ChordlessDB` and a storage of its own); the server is `overlay-server-fake.ts`,
 * which `overlay-server-contract.node.test.ts` checks against the Worker's own handler.
 *
 * What must hold, however the changes and the faults fall:
 * - **When each item is changed by one device**, every device ends holding what the server holds, and it is the last thing that
 *   device did to it (a deletion, and a change that puts it back as it was, included).
 * - **When devices change the same items**, they still end alike (an item changed on two devices keeps the later sync's), and
 *   every value is one that was written.
 *
 * Seeded; `?runs=` and `?seed=` on the test page look further.
 */
import { expect } from '@open-wc/testing'
import fc from 'fast-check'
import { ChordlessDB } from '../src/js/db.ts'
import { syncOverlays } from '../src/js/overlay-sync.ts'
import { PERSONAL_PREFERENCE_KEYS } from '../src/js/personal-preference-keys.ts'
import type { WorkerConnection } from '../src/js/worker-call.ts'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { FakeOverlays } from './overlay-server-fake.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it } = window

const page = new URLSearchParams(window.location.search)
const params = {
  numRuns: Number(page.get('runs') ?? 40),
  seed: Number(page.get('seed') ?? 20261209),
}

const SETLISTS = ['L1', 'L2']
const SONGS = ['s1', 's2']
/** Two settings, each with the values it takes: a switch, and how notes are named (docs/TRANSPOSING.md) */
const SETTINGS = [PERSONAL_PREFERENCE_KEYS[0], 'note-names'] as const
const SETTING_VALUES: Record<(typeof SETTINGS)[number], readonly [string, string]> = {
  [SETTINGS[0]]: ['0', '1'],
  'note-names': ['scale', 'plain'],
}
const DEVICES = 3
const WORDS = ['x', 'y', 'z']
type Fault = 'drop' | 'lose-response' | 'read-fails'

class MemoryStorage {
  #items = new Map<string, string>()
  getItem(key: string) {
    return this.#items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.#items.set(key, String(value))
  }
  removeItem(key: string) {
    this.#items.delete(key)
  }
}

/** The items a device keeps, as the sync reads them (overlay-sync.ts, `collect`), by key */
type Items = Map<string, unknown>

class OverlayDevice {
  online = true
  fault: Fault | null = null
  readonly name: string
  readonly db: ChordlessDB
  readonly storage = new MemoryStorage()
  readonly connection: WorkerConnection

  constructor(name: string, server: FakeOverlays) {
    this.name = name
    this.db = new ChordlessDB(`overlay-model-${name}-${crypto.randomUUID()}`)
    this.connection = {
      origin: 'https://overlays.test',
      fetch: async (input, init) => {
        if (!this.online) throw new Error('offline')
        const writes = init?.method === 'PUT'
        if (!writes && this.fault === 'read-fails') {
          this.fault = null
          throw new Error('read failed')
        }
        const fault = writes && this.fault !== 'read-fails' ? this.fault : null
        if (fault) this.fault = null
        if (fault === 'drop') throw new Error('request lost')
        const response = await server.fetch(input, init)
        if (fault === 'lose-response') throw new Error('response lost')
        return response
      },
    }
  }

  async open() {
    await this.db.init()
    // (every device has the setlists and the songs: the server holds them too)
    for (const id of SETLISTS) await this.db.saveSetlist(makeSetlist({ id }))
    for (const uuid of SONGS)
      await this.db.saveSong(
        makeSong({ uuid, id: `title-${uuid}`, chordproFileId: `chart-${uuid}`, title: uuid })
      )
  }

  async sync() {
    try {
      await syncOverlays({ db: this.db, connection: this.connection, storage: this.storage })
    } catch {
      // (a failure is for the next sync to put right)
    }
  }

  async close() {
    this.db.db?.close()
    await deleteDatabase(this.db.dbName)
  }

  // ---- what a person does ----

  setState(list: string, value: string | null) {
    if (value === null) this.storage.removeItem(`state-${list}`)
    else this.storage.setItem(`state-${list}`, JSON.stringify({ note: value }))
  }

  async setLocalSongs(list: string, words: string[]) {
    await this.db.updateSetlist(list, row => {
      row.songs = [
        ...row.songs.filter(entry => !entry.local),
        ...words.map((word, order) =>
          makeEntry({
            songId: `mine-${word}`,
            songUuid: `mine-${word}`,
            title: word,
            order,
            local: true,
          })
        ),
      ]
    })
  }

  setSongChoice(uuid: string, value: string | null) {
    const key = `song-prefs-${this.db.spaceId}`
    const all = JSON.parse(this.storage.getItem(key) ?? '{}') as Record<string, unknown>
    if (value === null) delete all[`title-${uuid}`]
    else all[`title-${uuid}`] = { note: value }
    this.storage.setItem(key, JSON.stringify(all))
  }

  setSetting(setting: string, value: string | null) {
    if (value === null) this.storage.removeItem(setting)
    else this.storage.setItem(setting, value)
  }

  /** What this device keeps, as items (the same as `collect` reads, in the form the server's document has) */
  async items(): Promise<Items> {
    const items: Items = new Map()
    for (const id of SETLISTS) {
      const state = this.storage.getItem(`state-${id}`)
      const local = ((await this.db.getSetlist(id))?.songs ?? [])
        .filter(entry => entry.local)
        .map(entry => entry.songId)
      if (state !== null || local.length > 0)
        items.set(`setlist:${id}`, {
          ...(state === null ? {} : { state: JSON.parse(state) }),
          ...(local.length ? { local } : {}),
        })
    }
    const prefs = JSON.parse(
      this.storage.getItem(`song-prefs-${this.db.spaceId}`) ?? '{}'
    ) as Record<string, unknown>
    for (const uuid of SONGS)
      if (prefs[`title-${uuid}`]) items.set(`song:${uuid}`, prefs[`title-${uuid}`])
    for (const setting of SETTINGS) {
      const value = this.storage.getItem(setting)
      if (value !== null) items.set(`setting:${setting}`, { value })
    }
    return items
  }
}

/** The server's document as items, in the same form */
function serverItems(
  server: FakeOverlays,
  document: {
    settings: Record<string, string | null>
    setlists: Record<string, Record<string, unknown>>
    songs: Record<string, unknown>
  }
): Items {
  // (an item the document says was deleted, `{}` or a setting's null, is one the server holds nothing of)
  // biome-ignore format: one line
  const items: Items = new Map()
  void server
  for (const [id, body] of Object.entries(document.setlists)) {
    if (Object.keys(body).length === 0) continue
    const local = Array.isArray(body.local)
      ? (body.local as { songId: string }[]).map(entry => entry.songId)
      : []
    items.set(`setlist:${id}`, {
      ...(body.state === undefined ? {} : { state: body.state }),
      ...(local.length ? { local } : {}),
    })
  }
  for (const [uuid, body] of Object.entries(document.songs))
    if (Object.keys(body as object).length) items.set(`song:${uuid}`, body)
  for (const [name, value] of Object.entries(document.settings))
    if (value !== null) items.set(`setting:${name}`, { value })
  return items
}

// ---- the actions ----

type Change =
  | { kind: 'state'; list: string; value: string | null }
  | { kind: 'local'; list: string; words: string[] }
  | { kind: 'song'; song: string; value: string | null }
  | { kind: 'setting'; setting: string; value: string | null }

type Action =
  | { do: 'change'; device: number; change: Change }
  | { do: 'sync'; device: number }
  | { do: 'sync-with-fault'; device: number; fault: Fault }
  | { do: 'offline'; device: number; on: boolean }

const dev = fc.nat(DEVICES - 1)
/**
 * The changes a person makes. Where `emptying` is so, a change may take the last thing from an item (clear a setlist's state,
 * remove its last song added for oneself, a song's choice or a setting): that deletes the item from the server's document, which
 * another device then does not take as a deletion (see the skipped test below). Where it is not, an item once made is only changed.
 */
const changesFor = (emptying: boolean, settings = true): fc.Arbitrary<Change> => {
  const word = emptying
    ? // (a deletion one change in three: it must come up often enough to be undone by another device)
      fc.option(fc.constantFrom(...WORDS), { nil: null, freq: 2 })
    : fc.constantFrom(...WORDS)
  const kinds: fc.Arbitrary<Change>[] = [
    fc.record({
      kind: fc.constant('state' as const),
      list: fc.constantFrom(...SETLISTS),
      value: word,
    }),
    fc.record({ kind: fc.constant('local' as const), list: fc.constantFrom(...SETLISTS), words: fc.uniqueArray(fc.constantFrom(...WORDS), { minLength: emptying ? 0 : 1, maxLength: 2 }) }), // biome-ignore format: one line
    fc.record({ kind: fc.constant('song' as const), song: fc.constantFrom(...SONGS), value: word }),
  ]
  if (settings)
    kinds.push(
      fc.constantFrom(...SETTINGS).chain(setting =>
        fc.record({
          kind: fc.constant('setting' as const),
          setting: fc.constant(setting),
          value: emptying
            ? fc.option(fc.constantFrom(...SETTING_VALUES[setting]), { nil: null, freq: 2 })
            : fc.constantFrom(...SETTING_VALUES[setting]),
        })
      )
    )
  return fc.oneof(...kinds)
}
const FAULTS = ['drop', 'lose-response', 'read-fails'] as const
/** A small world: one setlist's state, two values, syncs and a lost answer: so that a pattern of a few steps comes up often */
const smallActionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant('change' as const), device: dev, change: fc.record({ kind: fc.constant('state' as const), list: fc.constant('L1'), value: fc.constantFrom('x', 'y') }) }) }, // biome-ignore format: one line
  { weight: 4, arbitrary: fc.record({ do: fc.constant('sync' as const), device: dev }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('sync-with-fault' as const), device: dev, fault: fc.constantFrom('drop', 'lose-response') as fc.Arbitrary<Fault> }) } // biome-ignore format: one line
)

/** A small world of deletions: one setlist's state, set or deleted, so that a deletion another device then undoes comes up often */
const smallDeletionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant('change' as const), device: dev, change: fc.record({ kind: fc.constant('state' as const), list: fc.constant('L1'), value: fc.constantFrom('x', 'y', null) }) }) }, // biome-ignore format: one line
  { weight: 4, arbitrary: fc.record({ do: fc.constant('sync' as const), device: dev }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('sync-with-fault' as const), device: dev, fault: fc.constantFrom('drop', 'lose-response') as fc.Arbitrary<Fault> }) } // biome-ignore format: one line
)

const actionsFor = (emptying: boolean, settings = true): fc.Arbitrary<Action> =>
  fc.oneof(
    { weight: 5, arbitrary: fc.record({ do: fc.constant('change' as const), device: dev, change: changesFor(emptying, settings) }) }, // biome-ignore format: one line
    { weight: 4, arbitrary: fc.record({ do: fc.constant('sync' as const), device: dev }) },
    { weight: 3, arbitrary: fc.record({ do: fc.constant('sync-with-fault' as const), device: dev, fault: fc.constantFrom(...FAULTS) }) }, // biome-ignore format: one line
    { weight: 1, arbitrary: fc.record({ do: fc.constant('offline' as const), device: dev, on: fc.boolean() }) } // biome-ignore format: one line
  )

/** The item a change is to, and what the item holds as a result of it (null: nothing) */
const itemOf = (change: Change) =>
  change.kind === 'state' || change.kind === 'local'
    ? `setlist:${change.list}`
    : change.kind === 'song'
      ? `song:${change.song}`
      : `setting:${change.setting}`

describe('devices and the overlays of an account, run through random changes and faults', () => {
  async function settle(devices: OverlayDevice[], server: FakeOverlays) {
    for (const device of devices) {
      device.online = true
      device.fault = null
    }
    let previous = ''
    for (let round = 0; round < 12; round++) {
      for (const device of devices) await device.sync()
      const read = (await server.handle('GET', '/api/account/overlays', null)).body
      const now = JSON.stringify([
        read,
        await Promise.all(devices.map(async d => [...(await d.items())])),
      ])
      if (now === previous) return
      previous = now
    }
    throw new Error(`never settled: ${previous}`)
  }

  async function run(actions: Action[], disjoint: boolean) {
    const server = new FakeOverlays()
    server.reachableSetlists = new Set(SETLISTS)
    server.reachableSongs = new Set(SONGS)
    const devices = Array.from({ length: DEVICES }, (_, i) => new OverlayDevice(`d${i}`, server))
    try {
      for (const device of devices) await device.open()
      const owners = new Map<string, number>()
      /** What each item should hold, if every change were made in turn (what a person did last is what is there) */
      const model = {
        state: new Map<string, string | null>(),
        local: new Map<string, string[]>(),
        song: new Map<string, string | null>(),
        setting: new Map<string, string | null>(),
      }
      for (const action of actions) {
        const device = devices[action.device]
        if (action.do === 'sync') await device.sync()
        else if (action.do === 'sync-with-fault') {
          device.fault = action.fault
          await device.sync()
          device.fault = null
        } else if (action.do === 'offline') device.online = !action.on
        else {
          const change = action.change
          const item = itemOf(change)
          if (disjoint && !owners.has(item)) owners.set(item, owners.size % DEVICES)
          const who = disjoint ? devices[owners.get(item) as number] : device
          if (change.kind === 'state') {
            who.setState(change.list, change.value)
            model.state.set(change.list, change.value)
          } else if (change.kind === 'local') {
            await who.setLocalSongs(change.list, change.words)
            model.local.set(change.list, change.words)
          } else if (change.kind === 'song') {
            who.setSongChoice(change.song, change.value)
            model.song.set(change.song, change.value)
          } else {
            who.setSetting(change.setting, change.value)
            model.setting.set(change.setting, change.value)
          }
        }
      }
      await settle(devices, server)

      const document = (await server.handle('GET', '/api/account/overlays', null)).body as { body: Parameters<typeof serverItems>[1] } // biome-ignore format: one line
      const there = serverItems(server, document.body)
      for (const device of devices) {
        const mine = await device.items()
        expect([...mine.keys()].sort(), `${device.name}'s items`).to.deep.equal(
          [...there.keys()].sort()
        )
        for (const [key, body] of there)
          expect(mine.get(key), `${device.name}'s ${key}`).to.deep.equal(body)
      }
      if (disjoint) {
        // no change lost: each item is what its one device last made it, a deletion and a change that puts it back included
        const expected: Items = new Map()
        for (const id of SETLISTS) {
          const state = model.state.get(id) ?? null
          const local = (model.local.get(id) ?? []).map(each => `mine-${each}`)
          if (state !== null || local.length > 0)
            expected.set(`setlist:${id}`, {
              ...(state === null ? {} : { state: { note: state } }),
              ...(local.length ? { local } : {}),
            })
        }
        for (const uuid of SONGS) {
          const value = model.song.get(uuid) ?? null
          if (value !== null) expected.set(`song:${uuid}`, { note: value })
        }
        for (const setting of SETTINGS) {
          const value = model.setting.get(setting) ?? null
          if (value !== null) expected.set(`setting:${setting}`, { value })
        }
        expect([...there.keys()].sort(), 'the items the server holds').to.deep.equal(
          [...expected.keys()].sort()
        )
        for (const [key, body] of expected)
          expect(there.get(key), `the server's ${key}`).to.deep.equal(body)
      }
    } finally {
      for (const device of devices) await device.close()
    }
  }

  it('settles to the same on every device and the server, with no change lost, when each item is changed by one device', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionsFor(false), { maxLength: 18 }), actions =>
        run(actions, true)
      ),
      params
    )
  })

  it('settles to the same, with no change lost, in a small world where a few steps in a row come up often', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(smallActionArb, { maxLength: 12 }), actions => run(actions, true)),
      params
    )
  })

  it('settles to the same on every device and the server, whoever changed what', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionsFor(false), { maxLength: 18 }), actions =>
        run(actions, false)
      ),
      params
    )
  })

  // (a deletion that took the last thing from an item took the item out of the server's document, which another device that still
  // had it did not take as a deletion: it kept its copy, forgot it was ever sent, and sent it again, so the deleted thing came back
  // everywhere. A deletion is now said in the document: docs/SYNC_ARCHITECTURE.md)
  it('settles to the same, with a deletion kept, in a small world where a deletion is undone often', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(smallDeletionArb, { minLength: 5, maxLength: 12 }), actions =>
        run(actions, true)
      ),
      params
    )
  })

  it('settles to the same, with a deletion kept, when each item is changed by one device', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(fc.array(actionsFor(true), { maxLength: 18 }), actions =>
        run(actions, true)
      ),
      params
    )
  })
})

describe('a write whose answer was lost', () => {
  it('does not undo a change that puts an item back as it was', async () => {
    // The server applied the write and the answer was lost, so the device did not know it had sent it: put back as it was
    // before, the item looked "unchanged here and changed there", and was taken from the server, losing the change.
    const server = new FakeOverlays()
    server.reachableSetlists = new Set(SETLISTS)
    const device = new OverlayDevice('d0', server)
    try {
      await device.open()
      device.setState('L1', 'x')
      await device.sync()
      device.setState('L1', 'y')
      device.fault = 'lose-response'
      await device.sync()
      expect(JSON.stringify((await server.handle('GET', '/api/account/overlays', null)).body), 'the server has y').to.contain('"y"') // biome-ignore format: one line
      device.setState('L1', 'x')
      await device.sync()
      expect(JSON.stringify((await server.handle('GET', '/api/account/overlays', null)).body), 'and x again').to.contain('"x"') // biome-ignore format: one line
      expect([...(await device.items())], 'on the device').to.deep.equal([
        ['setlist:L1', { state: { note: 'x' } }],
      ])
    } finally {
      await device.close()
    }
  })
})

describe('an item that is deleted on one device', () => {
  // (found by the model: the deletion took the item out of the server's document, which the other device did not take as a
  // deletion; it kept its copy, forgot it was ever sent, and sent it again, and the first device took it back)
  it('stays deleted on the other devices', async () => {
    const server = new FakeOverlays()
    server.reachableSetlists = new Set(SETLISTS)
    const [one, other] = [new OverlayDevice('d0', server), new OverlayDevice('d1', server)]
    try {
      await one.open()
      await other.open()
      await one.setLocalSongs('L1', ['x'])
      await one.sync()
      await other.sync()
      await other.setLocalSongs('L1', [])
      for (let round = 0; round < 6; round++) {
        await other.sync()
        await one.sync()
      }
      expect([...(await one.items())], 'on the device that had it').to.deep.equal([])
      expect([...(await other.items())], 'on the device that deleted it').to.deep.equal([])
    } finally {
      await one.close()
      await other.close()
    }
  })
})

describe('settings changed on two devices before either has synced', () => {
  // Each setting is an item of its own, so a change to another setting on another device does not take it: they end alike with both
  // (they were one item, which the second device to sync replaced whole, and the first kept its setting here and not on the server)
  it('end alike, with both', async () => {
    const server = new FakeOverlays()
    const [one, other] = [new OverlayDevice('d0', server), new OverlayDevice('d1', server)]
    try {
      await one.open()
      await other.open()
      other.setSetting(SETTINGS[0], '1')
      one.setSetting(SETTINGS[1], 'plain')
      await other.sync()
      other.setSetting(SETTINGS[0], '0')
      for (let round = 0; round < 4; round++) {
        await one.sync()
        await other.sync()
      }
      expect([...(await one.items())]).to.deep.equal([...(await other.items())])
      expect(Object.fromEntries([...(await one.items())])).to.deep.equal({
        [`setting:${SETTINGS[0]}`]: { value: '0' },
        [`setting:${SETTINGS[1]}`]: { value: 'plain' },
      })
    } finally {
      await one.close()
      await other.close()
    }
  })

  it('leave the server’s document when the device that sent one removes it', async () => {
    const server = new FakeOverlays()
    const device = new OverlayDevice('d0', server)
    try {
      await device.open()
      device.setSetting(SETTINGS[0], '1')
      device.setSetting(SETTINGS[1], 'plain')
      await device.sync()
      device.setSetting(SETTINGS[0], null)
      await device.sync()
      const document = (await server.handle('GET', '/api/account/overlays', null)).body as { body: { settings: Record<string, string> } } // biome-ignore format: one line
      expect(document.body.settings).to.deep.equal({ [SETTINGS[0]]: null, [SETTINGS[1]]: 'plain' })
    } finally {
      await device.close()
    }
  })

  it('are not taken for deleted by a device that last synced when they were one item', async () => {
    // A device that synced before each setting was an item kept a record of one item, `preferences`. With the settings kept here
    // and no such item, that record would read as a deletion of every setting.
    const server = new FakeOverlays()
    const [old, other] = [new OverlayDevice('d0', server), new OverlayDevice('d1', server)]
    try {
      await old.open()
      await other.open()
      other.setSetting(SETTINGS[0], '1')
      other.setSetting(SETTINGS[1], 'plain')
      await other.sync()
      old.setSetting(SETTINGS[0], '1')
      old.storage.setItem(
        `overlay-sync-${old.db.spaceId}`,
        JSON.stringify({ preferences: 'a hash of the one item' })
      )
      await old.sync()
      await other.sync()
      const document = (await server.handle('GET', '/api/account/overlays', null)).body as { body: { settings: Record<string, string> } } // biome-ignore format: one line
      expect(document.body.settings).to.deep.equal({ [SETTINGS[0]]: '1', [SETTINGS[1]]: 'plain' })
      expect([...(await old.items())]).to.deep.equal([...(await other.items())])
    } finally {
      await old.close()
      await other.close()
    }
  })
})
