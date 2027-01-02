/**
 * Several devices and the server's song library, run through random chart edits, edits of a song's details, deletions
 * and restores, syncs, lost requests and answers, and going offline, then settled (a model-based test: see "Property
 * tests" in docs/TESTING.md). The real code runs on each device (`ChordlessDB` on IndexedDB, `overwriteSong`,
 * `syncPersonalLibrarySongs`); the server is `library-server-fake.ts`, which is checked against the Worker's own handler
 * by `library-server-contract.node.test.ts`.
 *
 * What must hold, however the edits and the faults fall:
 * - **When each song is changed by one device only**, every device ends holding what the server holds, and the server
 *   holds the last thing its device did to it: no edit lost, no conflict.
 * - **When devices change the same songs**, a device is never left different from the server without having been told
 *   of a conflict (`LibrarySongSyncConflict`): nothing diverges silently, and a song a device made is on the server.
 * - A chart on the server is one that a device wrote.
 *
 * Seeded; `?runs=` and `?seed=` on the test page look further.
 */
import { expect } from '@open-wc/testing'
import * as fc from 'fast-check'
import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import type { SongRecord } from '../src/js/data-types.ts'
import { ChordlessDB, NO_CHANGE } from '../src/js/db.ts'
import { libraryRoot } from '../src/js/library/library-root.ts'
import { overwriteSong } from '../src/js/library/song-change.ts'
import {
  LibraryClashChanged,
  LibrarySongSyncConflict,
  legacyMetadataHash,
  metadata,
  resolvePersonalSongClash,
  songsChangedHere,
  syncPersonalLibrarySongs,
  viewSongClash,
} from '../src/js/sync/library-song-sync.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { makeSong } from './builders.ts'
import { FakeLibrary } from './library-server-fake.ts'
import { modelParams } from './model-params.ts'
import { must } from './must.ts'
import {
  type GeneratedSong,
  generateLibrary,
  installLibrary,
  PAST_BUILDS,
} from './realistic-library.ts'
import { deleteDatabase, prepareDevices } from './test-helpers.ts'

const { describe, it } = window

const params = modelParams(20261208, 300)

/** How many songs of a realistic library the random runs choose among (more than a device has to itself) */
const POOL = 5
const DEVICES = 3
const KEYS = ['G', 'D', 'A']
const WORDS = ['x', 'y', 'z']
type Fault = 'drop' | 'lose-response'
/** What goes wrong with a write: it never arrives, or it arrives and its answer is lost */
const FAULTS = ['drop', 'lose-response'] as const

/** The text of a chart: the same head for a song, and something that changes */
const chartOf = (uuid: string, word: string) => `{title: Song ${uuid}}\n{key: G}\n${word}`

class LibraryDevice {
  online = true
  fault: Fault | null = null
  /** Whether the last sync said that a song is changed here and there, and kept this device's */
  conflicted = false
  readonly name: string
  readonly db: ChordlessDB
  readonly connection: WorkerConnection

  constructor(name: string, server: FakeLibrary) {
    this.name = name
    this.db = new ChordlessDB(`library-model-${name}-${crypto.randomUUID()}`)
    this.connection = {
      origin: 'https://library.test',
      fetch: async (input, init) => {
        if (!this.online) throw new Error('offline')
        const writes = init?.method === 'PUT' || init?.method === 'PATCH'
        const fault = writes ? this.fault : null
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
  }

  /** Whether the last sync ran to the end */
  synced = false

  /** A sync as the app runs it: a failure is for the next one to put right, and a conflict is told */
  async sync() {
    try {
      await syncPersonalLibrarySongs('lib1', this.db, this.connection)
      this.conflicted = false
      this.synced = true
    } catch (error) {
      this.conflicted = error instanceof LibrarySongSyncConflict
      this.synced = false
    }
  }

  /**
   * The device is updated to a build that hashes a song's details differently than the one that last agreed with the library:
   * what it remembers of each song is what the details hashed as then (`legacyMetadataHash`), and it starts afresh, as an
   * app that has been reloaded does. A device with songs it has not agreed on yet has nothing of that to remember.
   */
  async updateBuild() {
    await this.sync()
    if (!this.synced) return
    for (const song of await this.db.getAllSongs({ includeDeleted: true })) {
      const was = await legacyMetadataHash(metadata(song))
      await this.db.updateSong(song.uuid, current => {
        if (current.libraryMetadataHash === undefined) return NO_CHANGE
        current.libraryMetadataHash = was
      })
    }
    this.#changed()
  }

  /** A lead sheet is imported, or removed: where the song came from is not what it was, and goes to the library with the rest */
  async changeOrigin(uuid: string, origin: 'manual' | 'songselect') {
    await this.db.updateSong(uuid, song => {
      song.importSource = origin
    })
    this.#changed()
  }

  async close() {
    this.db.db?.close()
    await deleteDatabase(this.db.dbName)
  }

  /** (the app tells the song sync of every change made on the device: space-data-runtime.ts) */
  #changed() {
    songsChangedHere()
  }

  /** A person adds a song with a chart (as the import does: from SongSelect, which is a real origin, one that the details hash has) */
  async create(uuid: string, word: string) {
    if (await this.db.getSong(uuid)) return
    const content = chartOf(uuid, word)
    const chordproFileId = `chart-${uuid}`
    await this.db.saveChordPro({
      id: chordproFileId,
      content,
      contentHash: hashText(content),
    } as never)
    await this.db.saveSong(
      makeSong({ uuid, id: `title-${uuid}`, title: `Song ${uuid}`, chordproFileId, key: 'G', originalKey: 'G', importSource: 'songselect', contentHash: hashText(content) }) // biome-ignore format: one line
    )
    this.#changed()
  }

  /** The songs this device has been told clash with the library's (docs/SONG_CLASH.md) */
  async clashed(): Promise<SongRecord[]> {
    return (await this.db.getAllSongs({ includeDeleted: true })).filter(song => song.libraryClash)
  }

  /** The person chooses, over what the library has now */
  async resolve(uuid: string, choice: 'device' | 'library', keepDevice: boolean) {
    await resolvePersonalSongClash('lib1', this.db, this.connection, uuid, { choice, keepDevice })
  }

  /** A person adds a song of a realistic library (`realistic-library.ts`): with its origin, lead sheet and the rest of what one has */
  async createFrom({ song, chart, score }: GeneratedSong) {
    await this.db.saveChordPro({ id: song.chordproFileId, content: chart, contentHash: hashText(chart) } as never) // biome-ignore format: one line
    if (score) await this.db.saveScore(score)
    // (deleting is an action of its own: a song is not made deleted)
    const { deletedAt: _deleted, ...alive } = song
    await this.db.saveSong(alive)
    this.#changed()
  }

  async editChart(uuid: string, word: string) {
    await this.editChartText(uuid, chartOf(uuid, word))
  }

  /** A chart edited to this text (the random runs edit the chart of a realistic song) */
  async editChartText(uuid: string, text: string) {
    await overwriteSong(uuid, text, this.db)
    this.#changed()
  }

  async editKey(uuid: string, key: string) {
    await this.db.updateSong(uuid, song => {
      song.key = key
    })
    this.#changed()
  }

  async setDeleted(uuid: string, deleted: boolean) {
    await this.db.setSongDeleted(uuid, deleted)
    this.#changed()
  }

  async chartText(song: SongRecord) {
    return (await this.db.getChordPro(song.chordproFileId))?.content
  }
}

// ---- what a person does ----

type Action =
  | { do: 'create'; device: number; song: number; word: string }
  | { do: 'edit-chart'; device: number; song: number; word: string }
  | { do: 'edit-key'; device: number; song: number; key: string }
  | { do: 'delete'; device: number; song: number; deleted: boolean }
  | { do: 'change-origin'; device: number; song: number }
  | { do: 'update-build'; device: number }
  | { do: 'sync'; device: number }
  | { do: 'sync-with-fault'; device: number; fault: Fault }
  | { do: 'offline'; device: number; on: boolean }

const dev = fc.nat(DEVICES - 1)
const song = fc.nat(POOL - 1)
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ do: fc.constant('create' as const), device: dev, song, word: fc.constantFrom(...WORDS) }) }, // biome-ignore format: one line
  { weight: 4, arbitrary: fc.record({ do: fc.constant('edit-chart' as const), device: dev, song, word: fc.constantFrom(...WORDS) }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constant('edit-key' as const), device: dev, song, key: fc.constantFrom(...KEYS) }) }, // biome-ignore format: one line
  { weight: 1, arbitrary: fc.record({ do: fc.constant('delete' as const), device: dev, song, deleted: fc.boolean() }) }, // biome-ignore format: one line
  { weight: 3, arbitrary: fc.record({ do: fc.constant('change-origin' as const), device: dev, song }) }, // biome-ignore format: one line
  { weight: 3, arbitrary: fc.record({ do: fc.constant('update-build' as const), device: dev }) }, // biome-ignore format: one line
  { weight: 4, arbitrary: fc.record({ do: fc.constant('sync' as const), device: dev }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('sync-with-fault' as const), device: dev, fault: fc.constantFrom(...FAULTS) as fc.Arbitrary<Fault> }) }, // biome-ignore format: one line
  { weight: 1, arbitrary: fc.record({ do: fc.constant('offline' as const), device: dev, on: fc.boolean() }) } // biome-ignore format: one line
)

/** What the person chooses over each song that clashes, in turn */
const picksArb = fc.array(
  fc.record({
    choice: fc.constantFrom('device' as const, 'library' as const),
    keepDevice: fc.boolean(),
  }),
  { minLength: 1, maxLength: 6 }
)

/** How much of the church's library is already on the devices, and by which build each device last agreed with it */
const startArb: fc.Arbitrary<{ installed: number; builds: number[] }> = fc.record({
  installed: fc.nat(POOL),
  builds: fc.array(fc.nat(PAST_BUILDS.length), { minLength: DEVICES, maxLength: DEVICES }),
})

describe('devices and the song library, run through random edits and faults', () => {
  async function snapshot(device: LibraryDevice) {
    const songs = await device.db.getAllSongs({ includeDeleted: true })
    const entries = await Promise.all(
      songs.map(async song => [song.uuid, { song, text: await device.chartText(song) }] as const)
    )
    return { device, local: new Map(entries) }
  }

  type Snapshot = Awaited<ReturnType<typeof snapshot>>

  /** Every device online and synced until nothing changes */
  async function settle(server: FakeLibrary, devices: LibraryDevice[]) {
    for (const device of devices) {
      device.online = true
      device.fault = null
    }
    let previous = ''
    for (let round = 0; round < 12; round++) {
      for (const device of devices) await device.sync()
      // Use the last read for the assertions too. Any further choices require a new round.
      const states = await Promise.all(devices.map(snapshot))
      const now = JSON.stringify([
        [...server.songs.values()].map(row => [row.songUuid, row.version]),
        states.map(({ local }) =>
          Array.from(local, ([uuid, { song, text }]) => [
            uuid,
            text,
            song.key,
            Boolean(song.deletedAt),
          ])
        ),
      ])
      if (now === previous) return states
      previous = now
    }
    throw new Error(`never settled: ${previous}`)
  }

  /** A chart edit: the song's own chart, with a word more (the key and title are the chart's, as `overwriteSong` takes them) */
  const edited = (entry: GeneratedSong, word: string) => `${entry.chart}\n{comment: ${word}}`

  /** A choice over a song that clashes: whose version, and whether the device's chart is kept as another version when it is not */
  type Pick = { choice: 'device' | 'library'; keepDevice: boolean }

  /**
   * Every song that clashes is chosen over, one pick after another, and the devices settle: nothing clashes after, and every device
   * holds what the library holds. Each choice does what it says: the device's version is what the library has, or the library's is
   * what the device has, and where the device's chart differed and it was asked to keep it, it is still there, as a version of
   * the song of its own.
   */
  async function resolveAll(server: FakeLibrary, initial: Snapshot[], picks: Pick[]) {
    let states = initial
    const devices = states.map(({ device }) => device)
    let made = 0
    for (let round = 0; round < 6; round++) {
      let any = false
      for (const { device, local } of states) {
        for (const { song } of local.values()) {
          if (!song.libraryClash) continue
          any = true
          const pick = picks[made++ % picks.length]
          // Earlier choices in this round can change what is available.
          const mine = await device.chartText(song)
          const key = song.key
          const library = server.songs.get(song.uuid)
          const differed = mine !== library?.bundle.chordpro
          await device.resolve(song.uuid, pick.choice, pick.keepDevice)
          const said = `${device.name} chose ${JSON.stringify(pick)} over ${song.uuid}`
          const after = must(await device.db.getSong(song.uuid))
          expect(after.libraryClash, `${said}: it still clashes`).to.equal(undefined)
          if (pick.choice === 'device') {
            expect(server.songs.get(song.uuid)?.bundle.chordpro, `${said}: the library has this device's chart`).to.equal(mine) // biome-ignore format: one line
            expect(server.songs.get(song.uuid)?.key, `${said}: and its key`).to.equal(key)
          } else {
            const now = server.songs.get(song.uuid)
            expect(await device.chartText(after), `${said}: this device has the library's chart`).to.equal(now?.bundle.chordpro) // biome-ignore format: one line
            const kept = (await device.db.getAllSongs({ includeDeleted: true })).filter(s => s.versionOf === song.uuid) // biome-ignore format: one line
            const texts = await Promise.all(kept.map(s => device.chartText(s)))
            if (pick.keepDevice && differed) expect(texts, `${said}: this device's chart is kept as another version`).to.include(mine) // biome-ignore format: one line
            if (!pick.keepDevice || !differed) expect(texts, `${said}: nothing is kept that was not asked for`).to.not.include(mine) // biome-ignore format: one line
          }
        }
      }
      if (!any) break
      states = await settle(server, devices)
    }
    for (const { device, local } of states) {
      const clashes = [...local.values()].filter(({ song }) => song.libraryClash)
      expect(clashes, `${device.name} still has a clash after the choices`).to.deep.equal([])
      for (const [uuid, there] of server.songs) {
        const mine = local.get(uuid)
        expect(mine, `${device.name} lacks ${uuid} after the choices`).to.not.equal(undefined)
        if (!mine) continue
        expect(mine.text, `${device.name}'s chart of ${uuid} after the choices`).to.equal(there.bundle.chordpro) // biome-ignore format: one line
        expect(mine.song.key, `${device.name}'s key of ${uuid} after the choices`).to.equal(
          there.key
        )
      }
    }
  }

  /**
   * Where the devices begin: the first `installed` songs of the pool are the church's already, on the library and on every
   * device, which remembers them as the build it had when it last agreed with the library left them (0: the current build,
   * and n the nth of `PAST_BUILDS`). The rest are made by the actions.
   */
  interface Start {
    installed: number
    builds: number[]
  }
  const noStart: Start = { installed: 0, builds: [] }

  async function run(
    actions: Action[],
    disjoint: boolean,
    pool: GeneratedSong[],
    start: Start = noStart,
    picks: Pick[] = []
  ) {
    const server = new FakeLibrary()
    const devices = Array.from({ length: DEVICES }, (_, i) => new LibraryDevice(`d${i}`, server))
    try {
      await prepareDevices(devices, device => device.open())
      const church = { seed: 0, songs: pool.slice(0, start.installed), setlists: [] }
      await installLibrary(
        devices.map(({ db }, index) => {
          const build = start.builds[index] ?? 0
          return { db, as: build ? PAST_BUILDS[build - 1] : undefined }
        }),
        church,
        server
      )
      // (the app has been opened since: nothing held in memory is kept)
      if (start.installed) songsChangedHere()
      /** Who looks after a song, when each is looked after by one device */
      const owner = (index: number) => devices[index % DEVICES]
      const written = new Set<string>()
      /** The last thing the owner did to each song */
      const last = new Map<
        string,
        { text?: string; key?: string; deleted?: boolean; origin?: string }
      >()
      for (const { song, chart } of church.songs) {
        written.add(chart)
        const origin = song.importSource && song.importSource !== 'central-library' ? song.importSource : undefined // biome-ignore format: one line
        last.set(song.uuid, { text: chart, key: song.key ?? undefined, deleted: Boolean(song.deletedAt), origin }) // biome-ignore format: one line
      }
      for (const action of actions) {
        const device = devices[action.device]
        if (action.do === 'sync') await device.sync()
        else if (action.do === 'sync-with-fault') {
          device.fault = action.fault
          await device.sync()
          device.fault = null
        } else if (action.do === 'offline') device.online = !action.on
        else if (action.do === 'update-build') await device.updateBuild()
        else {
          const who = disjoint ? owner(action.song) : device
          const entry = pool[action.song]
          const uuid = entry.song.uuid
          const key = entry.song.key ?? undefined
          // An action on a missing song is a no-op unless it creates it.
          const before = await who.db.getSong(uuid)
          if (action.do === 'create') {
            if (before) continue
            await who.createFrom(entry)
            written.add(entry.chart)
            last.set(uuid, { text: entry.chart, key, deleted: false })
          } else if (!before) continue
          else if (action.do === 'edit-chart') {
            const text = edited(entry, action.word)
            await who.editChartText(uuid, text)
            written.add(text)
            // (a chart edit takes the song's key back from the chart: overwriteSong)
            last.set(uuid, { ...last.get(uuid), text, key })
          } else if (action.do === 'change-origin') {
            const origin = before.importSource === 'manual' ? 'songselect' : 'manual'
            await who.changeOrigin(uuid, origin)
            last.set(uuid, { ...last.get(uuid), origin })
          } else if (action.do === 'edit-key') {
            await who.editKey(uuid, action.key)
            last.set(uuid, { ...last.get(uuid), key: action.key })
          } else {
            await who.setDeleted(uuid, action.deleted)
            last.set(uuid, { ...last.get(uuid), deleted: action.deleted })
          }
        }
      }
      const states = await settle(server, devices)
      for (const { device, local } of states) {
        for (const [uuid, { song: mine, text }] of local) {
          const there = server.songs.get(uuid)
          expect(there, `${device.name}'s ${uuid} is not on the server`).to.not.equal(undefined)
          if (!there) continue
          const same = text === there.bundle.chordpro && mine.key === there.key && Boolean(mine.deletedAt) === Boolean(there.deletedAt) // biome-ignore format: one line
          if (!same) {
            expect(device.conflicted, `${device.name} differs on ${uuid} with no conflict told: ${JSON.stringify([text, mine.key, mine.deletedAt])} / ${JSON.stringify([there.bundle.chordpro, there.key, there.deletedAt])}`).to.equal(true) // biome-ignore format: one line
            // (and the song says so, so that the person can be shown it, and can choose)
            expect(mine.libraryClash, `${device.name} differs on ${uuid}, and the song does not clash`).to.not.equal(undefined) // biome-ignore format: one line
          }
        }
        if (disjoint) {
          // (each song changed by one device: every device has every song the server has, as the server has it)
          for (const [uuid, there] of server.songs) {
            const mine = local.get(uuid)
            expect(mine, `${device.name} lacks ${uuid}`).to.not.equal(undefined)
            if (!mine) continue
            expect(mine.text, `${device.name}'s chart of ${uuid}`).to.equal(there.bundle.chordpro) // biome-ignore format: one line
            expect(mine.song.key, `${device.name}'s key of ${uuid}`).to.equal(there.key)
            expect(Boolean(mine.song.deletedAt), `${device.name}'s deletion of ${uuid}`).to.equal(Boolean(there.deletedAt)) // biome-ignore format: one line
          }
          expect(device.conflicted, `${device.name} was told of a conflict, with one device to each song`).to.equal(false) // biome-ignore format: one line
        }
      }
      for (const [uuid, there] of server.songs) {
        expect(written.has(there.bundle.chordpro), `${uuid} has a chart no device wrote: ${there.bundle.chordpro}`).to.equal(true) // biome-ignore format: one line
        if (disjoint) {
          const want = last.get(uuid)
          if (want?.text !== undefined) expect(there.bundle.chordpro, `the last chart of ${uuid}`).to.equal(want.text) // biome-ignore format: one line
          if (want?.key !== undefined)
            expect(there.key, `the last key of ${uuid}`).to.equal(want.key)
          if (want?.origin !== undefined) expect(there.importSource, `the last origin of ${uuid}`).to.equal(want.origin) // biome-ignore format: one line
          if (want?.deleted !== undefined) expect(Boolean(there.deletedAt), `the last deletion of ${uuid}`).to.equal(want.deleted) // biome-ignore format: one line
        }
      }
      // (what was left clashing is chosen, and everything comes to the same)
      if (!disjoint) await resolveAll(server, states, picks)
    } finally {
      for (const device of devices) await device.close()
    }
  }

  it('settles to the same, with no edit lost and no conflict, when each song is changed by one device', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(
        fc.nat(99999),
        startArb,
        fc.array(actionArb, { maxLength: 18 }),
        (seed, start, actions) =>
          run(actions, true, generateLibrary(seed, { songs: POOL, weeks: 0 }).songs, start)
      ),
      params
    )
  })

  it('leaves no device different from the server without telling of a conflict, whoever changed what', async function () {
    this.timeout(120000)
    await fc.assert(
      fc.asyncProperty(
        fc.nat(99999),
        startArb,
        fc.array(actionArb, { maxLength: 18 }),
        picksArb,
        (seed, start, actions, picks) =>
          run(actions, false, generateLibrary(seed, { songs: POOL, weeks: 0 }).songs, start, picks)
      ),
      params
    )
  })
})

describe('a device updated to a build that hashes the details differently', () => {
  // What a device remembers of a song, from when it last agreed with the library, was made by the build it had then. A
  // song it has not touched is not changed here because the new build hashes it differently (5 Dec 2026: the origin
  // was added to the details' hash, and a song from SongSelect, which has one, began to clash for good).
  it("takes the library's details for a song it has not edited", async () => {
    const server = new FakeLibrary()
    const owner = new LibraryDevice('d0', server)
    const other = new LibraryDevice('d1', server)
    try {
      await owner.open()
      await other.open()
      await owner.create('s1', 'x')
      await owner.sync()
      await other.sync()
      await other.updateBuild()
      await owner.changeOrigin('s1', 'manual')
      await owner.sync()
      await other.sync()
      expect(other.conflicted, 'no conflict: this device did not touch the song').to.equal(false)
      expect((await other.db.getSong('s1'))?.importSource, "the library's origin").to.equal(
        'manual'
      )
    } finally {
      await owner.close()
      await other.close()
    }
  })
})

describe('a device updated to a build that hashes the details differently, and then edited the song', () => {
  // The old hash does not see where a song came from, so what a device remembers cannot tell a song it has not touched from one
  // whose origin it changed. With the library as it was when they agreed, the difference can only be the device's.
  it('sends its own change of where a song came from, when the library has not changed', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    try {
      await device.open()
      await device.create('s1', 'x')
      await device.updateBuild()
      const origin = 'manual'
      await device.changeOrigin('s1', origin)
      await device.sync()
      expect(device.conflicted, 'no conflict').to.equal(false)
      expect(server.songs.get('s1')?.importSource, 'the library has the origin set here').to.equal(origin) // biome-ignore format: one line
      expect((await device.db.getSong('s1'))?.importSource, 'and the device keeps it').to.equal(origin) // biome-ignore format: one line
    } finally {
      await device.close()
    }
  })
})

describe('a device updated to a build that hashes the details differently, then edited and deleted the song', () => {
  // Sending the deletion raises the library's version: that is the device's own change, and not the library having moved on
  it('keeps its own change of where a song came from when it also deletes the song', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    try {
      await device.open()
      await device.create('s1', 'x')
      await device.updateBuild()
      const origin = 'manual'
      await device.changeOrigin('s1', origin)
      await device.setDeleted('s1', true)
      await device.sync()
      expect(device.conflicted, 'no conflict').to.equal(false)
      expect(Boolean(server.songs.get('s1')?.deletedAt), 'the library has it deleted').to.equal(
        true
      )
      expect(server.songs.get('s1')?.importSource, 'with the origin set here').to.equal(origin)
      expect((await device.db.getSong('s1'))?.importSource, 'and the device keeps it').to.equal(origin) // biome-ignore format: one line
    } finally {
      await device.close()
    }
  })
})

describe('a song deleted in the library, and edited here', () => {
  // Found by the random runs (2 Jan 2027): the library's version is a deleted one, and this device's chart could not be kept beside it,
  // as it was taken for a chart that is in Deleted songs already, which was the very song it was a copy of
  it("takes the library's version and keeps this device's chart as a version that is not deleted", async () => {
    const server = new FakeLibrary()
    const other = new LibraryDevice('d0', server)
    const device = new LibraryDevice('d1', server)
    try {
      await other.open()
      await device.open()
      await other.create('s1', 'x')
      await other.sync()
      await device.sync()
      await other.editChart('s1', 'y')
      await other.setDeleted('s1', true)
      await other.sync()
      await device.editChart('s1', 'z')
      await device.sync()
      expect(device.conflicted, 'the chart was changed in both').to.equal(true)
      await device.resolve('s1', 'library', true)
      const song = must(await device.db.getSong('s1'))
      expect(song.libraryClash, 'it no longer clashes').to.equal(undefined)
      expect(Boolean(song.deletedAt), "and is deleted, as the library's is").to.equal(true)
      expect(await device.chartText(song), "with the library's chart").to.equal(chartOf('s1', 'y'))
      const [kept, ...more] = (await device.db.getAllSongs()).filter(({ uuid }) => uuid !== 's1')
      expect(more).to.deep.equal([])
      expect(kept.versionOf).to.equal('s1')
      expect(await device.chartText(kept), "this device's chart").to.equal(chartOf('s1', 'z'))
      await device.sync()
      expect(device.synced, 'the next sync has nothing in its way').to.equal(true)
      expect(server.songs.get(kept.uuid)?.bundle.chordpro).to.equal(chartOf('s1', 'z'))
    } finally {
      await other.close()
      await device.close()
    }
  })
})

describe('a deletion that does not reach the library', () => {
  // The request is lost: the sync fails (it is not told as a conflict), the deletion stays to be sent, and the next sync sends it
  it('is kept, and sent by the next sync', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    try {
      await device.open()
      await device.create('s1', 'x')
      await device.sync()
      await device.setDeleted('s1', true)
      device.fault = 'drop'
      await device.sync()
      expect(device.conflicted, 'a lost request is not a conflict').to.equal(false)
      expect(device.synced, 'the sync did not finish').to.equal(false)
      expect(Boolean(server.songs.get('s1')?.deletedAt), 'the library does not have it deleted yet').to.equal(false) // biome-ignore format: one line
      expect((await device.db.getSong('s1'))?.deletionChange, 'the deletion waits to be sent').to.not.equal(undefined) // biome-ignore format: one line
      await device.sync()
      expect(Boolean(server.songs.get('s1')?.deletedAt), 'and the next sync sends it').to.equal(
        true
      )
    } finally {
      await device.close()
    }
  })
})

describe('a deletion that the library refuses because the song has changed', () => {
  // Between the device reading the library's index and sending the deletion, another device changes the song: the library answers
  // 409. The sync fails (not as a conflict), the deletion stays, and the next sync sends it, with the other device's change kept.
  it('is sent again by the next sync, and the other change is kept', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    try {
      await device.open()
      await device.create('s1', 'x')
      await device.sync()
      await device.setDeleted('s1', true)
      const send = device.connection.fetch
      let changed = false
      device.connection.fetch = async (input, init) => {
        if (init?.method === 'PATCH' && !changed) {
          changed = true
          const row = must(server.songs.get('s1'))
          await server.handle('PUT', '/api/v2/libraries/lib1/songs/s1', null, {
            baseVersion: row.version,
            song: { songId: row.songId, title: row.title, ccli: row.ccli, key: 'D', licence: row.licence, isDefault: row.isDefault, versionOf: row.versionOf, versionLabel: row.versionLabel, importSource: row.importSource }, // biome-ignore format: one line
            bundle: row.bundle,
          })
        }
        return send(input, init)
      }
      await device.sync()
      expect(changed, 'the other device changed the song in between').to.equal(true)
      expect(device.synced, 'the sync did not finish').to.equal(false)
      expect(Boolean(server.songs.get('s1')?.deletedAt), 'the deletion was refused').to.equal(false)
      await device.sync()
      expect(Boolean(server.songs.get('s1')?.deletedAt), 'and is sent by the next sync').to.equal(true) // biome-ignore format: one line
      expect(server.songs.get('s1')?.key, "with the other device's change kept").to.equal('D')
    } finally {
      await device.close()
    }
  })
})

describe('a deletion by someone who may only read the library', () => {
  // The library refuses it (403): the song is as the library has it, the person is told by the sync failing, and it is not a conflict
  it('is undone, and the sync says it was refused', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    try {
      await device.open()
      await device.create('s1', 'x')
      await device.sync()
      await device.setDeleted('s1', true)
      server.readOnly = true
      await device.sync()
      expect(device.conflicted, 'a refusal is not a conflict').to.equal(false)
      expect(device.synced, 'the sync failed').to.equal(false)
      const song = must(await device.db.getSong('s1'))
      expect(Boolean(song.deletedAt), 'the song is as the library has it').to.equal(false)
      expect(song.deletionChange, 'and nothing is left to send').to.equal(undefined)
      expect(Boolean(server.songs.get('s1')?.deletedAt)).to.equal(false)
    } finally {
      await device.close()
    }
  })
})

describe('a song changed in two places', () => {
  // docs/SONG_CLASH.md: the song says so, nothing is overwritten meanwhile, and the person chooses
  async function clashOfCharts() {
    const server = new FakeLibrary()
    const here = new LibraryDevice('d0', server)
    const there = new LibraryDevice('d1', server)
    await here.open()
    await there.open()
    await here.create('s1', 'x')
    await here.sync()
    await there.sync()
    await here.editChart('s1', 'y')
    await there.editChart('s1', 'z')
    await there.sync()
    await here.sync()
    return { server, here, there }
  }
  const close = async (...devices: LibraryDevice[]) => {
    for (const device of devices) await device.close()
  }

  it("is recorded on the song, with the library's version, and this device's chart is kept meanwhile", async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      expect(here.conflicted).to.equal(true)
      const [song] = await here.clashed()
      expect(song.libraryClash?.kind).to.equal('chart')
      expect(song.libraryClash?.version, "the library's version").to.equal(server.songs.get('s1')?.version) // biome-ignore format: one line
      expect(await here.chartText(song), 'nothing is overwritten').to.contain('y')
      expect(server.songs.get('s1')?.bundle.chordpro, "and the library keeps the other's").to.contain('z') // biome-ignore format: one line
    } finally {
      await close(here, there)
    }
  })

  it("sends this device's version, when that is chosen", async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      await here.resolve('s1', 'device', true)
      expect(server.songs.get('s1')?.bundle.chordpro, 'the library has it').to.contain('y')
      expect(await here.clashed()).to.deep.equal([])
      await there.sync()
      expect(await there.chartText(must(await there.db.getSong('s1')))).to.contain('y')
      expect(there.conflicted, 'and the other device takes it').to.equal(false)
    } finally {
      await close(here, there)
    }
  })

  it("takes the library's, and keeps this device's chart as another version, when that is chosen", async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      await here.resolve('s1', 'library', true)
      expect(await here.chartText(must(await here.db.getSong('s1')))).to.contain('z')
      const [kept] = (await here.db.getAllSongs()).filter(song => song.versionOf === 's1')
      expect(kept, "this device's chart is a version of the song").to.not.equal(undefined)
      expect(await here.chartText(kept)).to.contain('y')
      expect(kept.versionLabel).to.equal('From this device')
      await here.sync()
      expect(server.songs.get(kept.uuid)?.bundle.chordpro, 'and the library has it too').to.contain('y') // biome-ignore format: one line
      expect(server.songs.get('s1')?.bundle.chordpro, 'the song is as it was there').to.contain('z')
    } finally {
      await close(here, there)
    }
  })

  it("takes the library's, and drops this device's changes, when that is chosen", async () => {
    const { here, there } = await clashOfCharts()
    try {
      await here.resolve('s1', 'library', false)
      expect(await here.chartText(must(await here.db.getSong('s1')))).to.contain('z')
      expect((await here.db.getAllSongs()).filter(song => song.versionOf === 's1'), 'nothing is kept').to.deep.equal([]) // biome-ignore format: one line
      expect(await here.clashed()).to.deep.equal([])
    } finally {
      await close(here, there)
    }
  })

  it('is not decided over a version the person was not shown', async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      const shown = server.songs.get('s1')?.version as number
      // (the library changes again while the person is choosing)
      await there.editChart('s1', 'w')
      await there.sync()
      const refused = await resolvePersonalSongClash('lib1', here.db, here.connection, 's1', {
        choice: 'device',
        shownVersion: shown,
      }).then(
        () => undefined,
        error => error
      )
      expect(refused, 'it is refused').to.be.instanceOf(LibraryClashChanged)
      expect(server.songs.get('s1')?.bundle.chordpro, "and the library is as the other device left it").to.contain('w') // biome-ignore format: one line
      expect(await here.clashed(), 'the song still clashes').to.have.length(1)
      expect(await here.chartText(must(await here.db.getSong('s1'))), "and this device keeps its chart").to.contain('y') // biome-ignore format: one line
    } finally {
      await close(here, there)
    }
  })

  it('is a clash of the details when the chart is the same, and nothing is kept of the chart', async () => {
    const server = new FakeLibrary()
    const here = new LibraryDevice('d0', server)
    const there = new LibraryDevice('d1', server)
    try {
      await here.open()
      await there.open()
      await here.create('s1', 'x')
      await here.sync()
      await there.sync()
      await here.editKey('s1', 'D')
      await there.editKey('s1', 'A')
      await there.sync()
      await here.sync()
      const [song] = await here.clashed()
      expect(song.libraryClash?.kind).to.equal('details')
      await here.resolve('s1', 'library', true)
      expect(must(await here.db.getSong('s1')).key, "the library's key").to.equal('A')
      expect((await here.db.getAllSongs()).filter(candidate => candidate.versionOf === 's1'), 'no chart to keep').to.deep.equal([]) // biome-ignore format: one line
    } finally {
      await close(here, there)
    }
  })

  it('is not decided when the library changes while the choice is being sent', async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      const send = here.connection.fetch
      let changed = false
      here.connection.fetch = async (input, init) => {
        if (init?.method === 'PUT' && !changed) {
          changed = true
          const row = must(server.songs.get('s1'))
          await server.handle('PUT', '/api/v2/libraries/lib1/songs/s1', null, {
            baseVersion: row.version,
            song: { songId: row.songId, title: row.title, ccli: row.ccli, key: row.key, licence: row.licence, isDefault: row.isDefault, versionOf: row.versionOf, versionLabel: row.versionLabel, importSource: row.importSource }, // biome-ignore format: one line
            bundle: { ...row.bundle, chordpro: `${row.bundle.chordpro}\n{comment: w}` },
          })
        }
        return send(input, init)
      }
      const refused = await here.resolve('s1', 'device', true).then(() => undefined, error => error) // biome-ignore format: one line
      expect(changed, 'the library changed in between').to.equal(true)
      expect(refused, 'the choice is refused').to.be.instanceOf(LibraryClashChanged)
      expect(server.songs.get('s1')?.bundle.chordpro, "and the library keeps the other's").to.contain('{comment: w}') // biome-ignore format: one line
      expect(await here.clashed(), 'the song still clashes').to.have.length(1)
    } finally {
      await close(here, there)
    }
  })

  it('is not decided by a request that is lost, and can be chosen again', async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      here.fault = 'drop'
      const refused = await here.resolve('s1', 'device', true).then(() => undefined, error => error) // biome-ignore format: one line
      expect(refused, 'it failed').to.be.instanceOf(Error)
      expect(refused, 'and is not a change of the library').to.not.be.instanceOf(
        LibraryClashChanged
      )
      expect(await here.clashed(), 'the song still clashes').to.have.length(1)
      await here.resolve('s1', 'device', true)
      expect(server.songs.get('s1')?.bundle.chordpro, 'chosen again, it is sent').to.contain('y')
      expect(await here.clashed()).to.deep.equal([])
    } finally {
      await close(here, there)
    }
  })

  it("is shown as this device's version and the library's as it is now, and not at all when there is no clash", async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      const shown = await viewSongClash(
        libraryRoot.personal('lib1'),
        here.db,
        here.connection,
        's1'
      )
      expect(shown?.deviceChart, "this device's chart").to.contain('y')
      expect(shown?.library.chart, "the library's chart").to.contain('z')
      expect(shown?.library.song.version, "the library's version").to.equal(server.songs.get('s1')?.version) // biome-ignore format: one line
      expect(shown?.song.libraryClash?.kind).to.equal('chart')
      // (a song that does not clash has nothing to choose)
      expect(await viewSongClash(libraryRoot.personal('lib1'), there.db, there.connection, 's1')).to.equal(undefined) // biome-ignore format: one line
      expect(await viewSongClash(libraryRoot.personal('lib1'), here.db, here.connection, 'nope')).to.equal(undefined) // biome-ignore format: one line
    } finally {
      await close(here, there)
    }
  })

  it('is no longer one when the two have come to the same', async () => {
    const { server, here, there } = await clashOfCharts()
    try {
      // (the person puts this device's chart back as the library has it)
      await here.editChartText('s1', must(server.songs.get('s1')).bundle.chordpro)
      await here.sync()
      expect(await here.clashed(), 'the song says so no longer').to.deep.equal([])
      expect(here.conflicted).to.equal(false)
    } finally {
      await close(here, there)
    }
  })
})

describe('an upload whose answer was lost', () => {
  // The library applied the upload and the device never heard, so it has no record of the version it uploaded: after another
  // edit the library's chart is not the one it began from, and it must still see that the library's chart is its own.
  it("is not taken for another device's edit when the song is edited again", async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    const other = new LibraryDevice('d1', server)
    try {
      await device.open()
      await other.open()
      await device.create('s1', 'x')
      device.fault = 'lose-response'
      await device.sync()
      expect(server.songs.get('s1')?.bundle.chordpro, 'the server has it').to.contain('x')
      await device.editChart('s1', 'z')
      await device.sync()
      expect(device.conflicted, "no conflict: it was this device's own upload").to.equal(false)
      await other.sync()
      expect(server.songs.get('s1')?.bundle.chordpro, 'the server has the new text').to.contain('z')
    } finally {
      await device.close()
      await other.close()
    }
  })

  it('is not taken for another device’s edit when a song that was in the library is edited twice', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    try {
      await device.open()
      await device.create('s1', 'x')
      await device.sync()
      await device.editChart('s1', 'y')
      device.fault = 'lose-response'
      await device.sync()
      await device.editChart('s1', 'z')
      await device.sync()
      expect(device.conflicted, 'no conflict').to.equal(false)
      expect(server.songs.get('s1')?.bundle.chordpro).to.contain('z')
      expect(server.songs.get('s1')?.version, 'x, then y, then z').to.equal(3)
    } finally {
      await device.close()
    }
  })

  it('is not taken for another device’s edit when only the details were uploaded', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    try {
      await device.open()
      await device.create('s1', 'x')
      await device.sync()
      await device.editKey('s1', 'D')
      device.fault = 'lose-response'
      await device.sync()
      expect(server.songs.get('s1')?.key, 'the library has D').to.equal('D')
      await device.editKey('s1', 'A')
      await device.sync()
      expect(device.conflicted, 'no conflict').to.equal(false)
      expect(server.songs.get('s1')?.key).to.equal('A')
    } finally {
      await device.close()
    }
  })

  it('that never arrived is not what the library has when another device puts the details back', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    const other = new LibraryDevice('d1', server)
    try {
      await device.open()
      await other.open()
      await device.create('s1', 'x')
      await device.sync()
      await other.sync()
      await device.editChart('s1', 'y')
      device.fault = 'drop'
      await device.sync()
      await other.editKey('s1', 'D')
      await other.sync()
      // (it takes the other's key, and sends its chart again)
      device.fault = 'drop'
      await device.sync()
      await other.editKey('s1', 'G')
      await other.sync()
      await device.sync()
      await other.sync()
      expect(device.conflicted || other.conflicted, 'no conflict').to.equal(false)
      expect(server.songs.get('s1')?.key, 'the key the other device put back').to.equal('G')
      expect(server.songs.get('s1')?.bundle.chordpro, 'and this one’s chart').to.contain('y')
    } finally {
      await device.close()
      await other.close()
    }
  })

  it('still tells of a conflict when another device did change the chart after the lost upload', async () => {
    const server = new FakeLibrary()
    const device = new LibraryDevice('d0', server)
    const other = new LibraryDevice('d1', server)
    try {
      await device.open()
      await other.open()
      await device.create('s1', 'x')
      await device.sync()
      await other.sync()
      await device.editChart('s1', 'y')
      device.fault = 'lose-response'
      await device.sync()
      await other.sync()
      await other.editChart('s1', 'w')
      await other.sync()
      await device.editChart('s1', 'z')
      await device.sync()
      expect(device.conflicted, 'two devices edited the chart from y: a real conflict').to.equal(
        true
      )
      expect(await device.chartText(must(await device.db.getSong('s1'))), 'and this device keeps its own').to.contain('z') // biome-ignore format: one line
    } finally {
      await device.close()
      await other.close()
    }
  })
})

describe('a song whose details are changed here while its chart is changed elsewhere', () => {
  it('has its details sent by the next sync, and the sync that took the new chart does not say there is nothing to do', async () => {
    // One device changes a song's key; another changes its chart. The first takes the new chart and keeps its key, which the
    // next sync sends: unless the sync that took the chart has told the next that the library is as it was.
    const server = new FakeLibrary()
    const keeper = new LibraryDevice('d0', server)
    const editor = new LibraryDevice('d1', server)
    try {
      await keeper.open()
      await editor.open()
      await keeper.create('s1', 'z')
      await keeper.sync()
      await editor.sync()
      await keeper.editKey('s1', 'D')
      await editor.editChart('s1', 'x')
      await editor.sync()
      await keeper.sync()
      await keeper.sync()
      expect(server.songs.get('s1')?.key, 'the key that was changed here').to.equal('D')
      expect(
        server.songs.get('s1')?.bundle.chordpro,
        'the chart that was changed there'
      ).to.contain('x')
    } finally {
      await keeper.close()
      await editor.close()
    }
  })
})

describe('what the song sync does with an edited chart and with a song made at the same moment', () => {
  it('carries the text a chart was edited from, to the library and to another device', async () => {
    const server = new FakeLibrary()
    const author = new LibraryDevice('d0', server)
    const reader = new LibraryDevice('d1', server)
    try {
      await author.open()
      await reader.open()
      await author.create('s1', 'x')
      // (a chart edited from what came in: the text before, and which text it was)
      const song = must(await author.db.getSong('s1'))
      const chart = must(await author.db.getChordPro(song.chordproFileId))
      await author.db.saveChordPro({
        ...chart,
        base: chartOf('s1', 'before'),
        editedFrom: 'hash-before',
      })
      songsChangedHere()
      await author.sync()
      expect(server.songs.get('s1')?.bundle).to.include({ base: chartOf('s1', 'before'), editedFrom: 'hash-before' }) // biome-ignore format: one line
      await reader.sync()
      const taken = must(
        await reader.db.getChordPro(must(await reader.db.getSong('s1')).chordproFileId)
      )
      expect(taken).to.include({ base: chartOf('s1', 'before'), editedFrom: 'hash-before' })
    } finally {
      await author.close()
      await reader.close()
    }
  })

  it('tells of a conflict when the song it is sending was made by another device in the meantime', async () => {
    const server = new FakeLibrary()
    const first = new LibraryDevice('d0', server)
    const second = new LibraryDevice('d1', server)
    try {
      await first.open()
      await second.open()
      await second.create('s1', 'y')
      // (the second device has listed the library, found no s1 and is about to send its own: the first sends it first)
      let raced = false
      const fetchOf = second.connection.fetch
      second.connection.fetch = async (input, init) => {
        if (init?.method === 'PUT' && !raced) {
          raced = true
          await first.create('s1', 'x')
          await first.sync()
        }
        return fetchOf(input, init)
      }
      await second.sync()
      expect(second.conflicted, 'the second device is told').to.equal(true)
      expect(server.songs.get('s1')?.bundle.chordpro, 'the library keeps the first').to.contain('x')
      expect(await second.chartText(must(await second.db.getSong('s1'))), 'and the second keeps its own').to.contain('y') // biome-ignore format: one line
    } finally {
      await first.close()
      await second.close()
    }
  })
})
