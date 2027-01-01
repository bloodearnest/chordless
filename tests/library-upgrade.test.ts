/**
 * A device that last agreed with the library on an older build, upgraded, with a realistic library behind it (a church's
 * kind of songs, from `realistic-library.ts`) and other devices having changed the library meanwhile: it must take the
 * changes, with no conflict, and lose nothing. Every past build in `PAST_BUILDS` is tried, over several libraries; a
 * failure names the seed and what was changed, to run again.
 *
 * The song model test (`library-song-model.test.ts`) finds faults by random edits; this one is the other way to look: the
 * data is as it is in a church, and the only thing that varies is which build left it. See docs/TESTING.md, "Realistic data".
 */
import { expect } from '@open-wc/testing'
import type { WorkerConnection } from '../src/js/account/worker-call.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { songsChangedHere, syncPersonalLibrarySongs } from '../src/js/sync/library-song-sync.ts'
import { FakeLibrary } from './library-server-fake.ts'
import {
  generateLibrary,
  installLibrary,
  moveServerOn,
  PAST_BUILDS,
  type PastBuild,
} from './realistic-library.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it } = window

const SEEDS = [1, 7, 42, 2026]

/** A song that knows no origin is `central-library` on the device that downloaded it, and none on the library */
const unknownOrigin = (source: string | null | undefined) =>
  !source || source === 'central-library' ? null : source

async function upgradeFrom(build: PastBuild | undefined, seed: number) {
  const server = new FakeLibrary()
  const db = new ChordlessDB(`library-upgrade-${seed}-${crypto.randomUUID()}`)
  const connection: WorkerConnection = { origin: 'https://library.test', fetch: server.fetch }
  const where = `seed ${seed}, from ${build?.name ?? 'the current build'}`
  try {
    await db.init()
    const library = generateLibrary(seed, { songs: 30, weeks: 8 })
    await installLibrary([{ db, as: build }], library, server)

    // Other devices and people change the library, and this one is upgraded and syncs for the first time since: the first sync
    // is what finds the details hashed as the old build did, so the library must have moved on before it
    const changes = await moveServerOn(server, seed)
    songsChangedHere()
    await syncPersonalLibrarySongs('lib1', db, connection)

    const mine = new Map((await db.getAllSongs({ includeDeleted: true })).map(song => [song.uuid, song])) // biome-ignore format: one line
    for (const [uuid, row] of server.songs) {
      const song = mine.get(uuid)
      expect(song, `${where}: ${uuid} is on the device (${JSON.stringify(changes)})`).to.not.equal(undefined) // biome-ignore format: one line
      if (!song) continue
      const chart = (await db.getChordPro(song.chordproFileId))?.content
      const said = `${where}: ${uuid} (${JSON.stringify(changes.filter(change => change.uuid === uuid))})`
      expect(chart, `${said} chart`).to.equal(row.bundle.chordpro)
      expect(song.key, `${said} key`).to.equal(row.key)
      expect(unknownOrigin(song.importSource), `${said} origin`).to.equal(
        unknownOrigin(row.importSource)
      )
      expect(Boolean(song.deletedAt), `${said} deleted`).to.equal(Boolean(row.deletedAt))
    }

    // What the library does not hold is the device's own, and it is where it was
    const setlists = await db.getAllSetlists()
    expect(setlists.map(setlist => setlist.id).sort(), `${where}: the setlists`).to.deep.equal(library.setlists.map(setlist => setlist.id).sort()) // biome-ignore format: one line
    for (const setlist of library.setlists) {
      const now = setlists.find(candidate => candidate.id === setlist.id)
      expect(now?.songs.map(entry => entry.songUuid), `${where}: ${setlist.id}'s songs`).to.deep.equal(setlist.songs.map(entry => entry.songUuid)) // biome-ignore format: one line
    }
  } finally {
    db.db?.close()
    await deleteDatabase(db.dbName)
  }
}

describe('a device upgraded from an older build, with a realistic library', () => {
  it('is a library of a church’s kind', () => {
    const library = generateLibrary(1, { songs: 30, weeks: 8 })
    const origins = new Set(library.songs.map(entry => entry.song.importSource))
    expect(origins.size, 'songs came in several ways').to.be.greaterThan(2)
    expect(
      library.songs.some(entry => entry.song.variantOf),
      'there are versions'
    ).to.equal(true)
    expect(
      library.songs.some(entry => entry.score),
      'some have a lead sheet'
    ).to.equal(true)
    expect(
      library.songs.some(entry => entry.song.deletedAt),
      'some were deleted'
    ).to.equal(true)
    expect(JSON.stringify(generateLibrary(1, { songs: 30, weeks: 8 })), 'the same seed, the same library').to.equal(JSON.stringify(library)) // biome-ignore format: one line
  })

  for (const build of PAST_BUILDS) {
    it(`sends nothing, and changes nothing, when the library has not changed since ${build.name}`, async function () {
      this.timeout(60000)
      const server = new FakeLibrary()
      const db = new ChordlessDB(`library-upgrade-quiet-${crypto.randomUUID()}`)
      const connection: WorkerConnection = { origin: 'https://library.test', fetch: server.fetch }
      try {
        await db.init()
        await installLibrary([{ db, as: build }], generateLibrary(3, { songs: 30 }), server)
        songsChangedHere()
        await syncPersonalLibrarySongs('lib1', db, connection)
        const versions = [...server.songs.values()].map(row => row.version)
        expect(versions.every(version => version === 1), 'nothing is sent for songs that are as they were').to.equal(true) // biome-ignore format: one line
      } finally {
        db.db?.close()
        await deleteDatabase(db.dbName)
      }
    })
  }

  for (const build of [undefined, ...PAST_BUILDS]) {
    for (const seed of SEEDS) {
      it(`takes the library's changes, with no conflict, from ${build?.name ?? 'the current build'} (seed ${seed})`, async function () {
        this.timeout(60000)
        await upgradeFrom(build, seed)
      })
    }
  }
})
