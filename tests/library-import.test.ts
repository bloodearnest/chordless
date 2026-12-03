/** Importing an export into a library (library-import.ts): who may, where a church's setlists go, and that what is there is left alone */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { LibraryRegistry } from '../src/js/libraries-db.ts'
import { importIntoLibrary, importTeamOf } from '../src/js/library-import.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/space.ts'
import { createExport, readExport, type SpaceExport } from '../src/js/space-export.ts'
import { makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { must } from './must.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

describe('importing into a library', () => {
  const databases: string[] = []
  const spaces: string[] = []
  afterEach(async () => {
    for (const id of spaces.splice(0)) await deleteSpace(id).catch(() => {})
    for (const name of databases.splice(0)) await deleteDatabase(name)
  })

  /** An export of a space that has one song and the setlists given */
  async function anExport(setlistIds: string[]): Promise<SpaceExport> {
    const name = `source-${crypto.randomUUID().slice(0, 8)}`
    databases.push(name)
    const db = new ChordlessDB(name)
    await db.init()
    await addSong({ db }, { uuid: 'song-1', title: 'One', content: '{title: One}\n[G]one' })
    for (const id of setlistIds) await db.saveSetlist(makeSetlist({ id }))
    const blob = await createExport(db, 'Source')
    db.db?.close()
    return readExport(blob)
  }
  async function registry(
    libraries: { id: string; kind: 'personal' | 'church'; churchId?: string }[]
  ) {
    const name = `registry-${crypto.randomUUID().slice(0, 8)}`
    databases.push(name)
    const made = new LibraryRegistry(name)
    await made.init()
    for (const library of libraries) {
      databases.push(library.id)
      await made.putLibrary({
        ...library,
        name: library.id,
        movedFrom: [`old-${library.id}`],
        movedAt: 'NOW',
        syncAfter: 'done',
      })
    }
    return made
  }
  async function team(churchId: string, role: 'admin' | 'writer', name: string, followed = true) {
    const space = await createSpace(name)
    spaces.push(space.id)
    await updateSpace(space.id, { team: { id: `team-${space.id}`, role, churchId, followed } })
    return { space, teamId: `team-${space.id}` }
  }
  async function stored(library: string, teamId?: string) {
    const db = new ChordlessDB(`old-${library}`, 'local', {
      library,
      ...(teamId ? { teamId } : {}),
    })
    await db.init()
    try {
      return { songs: await db.getAllSongs(), setlists: await db.getAllSetlists() }
    } finally {
      db.db?.close()
    }
  }

  it('adds what a Personal library lacks, and a second time adds nothing', async () => {
    const registered = await registry([{ id: 'personal', kind: 'personal' }])
    const exported = await anExport(['s1', 's2'])
    expect(await importTeamOf('personal', registered)).to.equal(null)
    const first = await importIntoLibrary('personal', exported, registered)
    expect([first.songsAdded, first.setlistsAdded]).to.deep.equal([1, 2])
    const second = await importIntoLibrary('personal', exported, registered)
    expect([
      second.songsAdded,
      second.setlistsAdded,
      second.songsSkipped,
      second.setlistsSkipped,
    ]).to.deep.equal([0, 0, 1, 2])
    const { songs, setlists } = await stored('personal')
    expect([songs.length, setlists.length]).to.deep.equal([1, 2])
  })

  it('puts a church’s new setlists in its default team, and leaves one that another team has where it is', async () => {
    const mine = await team('c1', 'admin', 'Sunday')
    const other = await team('c1', 'admin', 'Youth')
    const registered = await registry([{ id: 'church-c1', kind: 'church', churchId: 'c1' }])
    // (Youth has a setlist s1 already; the file has it too, and a new one)
    const seeded = new ChordlessDB('old-church-c1', 'local', {
      library: 'church-c1',
      teamId: other.teamId,
    })
    await seeded.init()
    await seeded.saveSetlist(makeSetlist({ id: 's1', name: 'Youth’s own' }))
    seeded.db?.close()
    const exported = await anExport(['s1', 's2'])

    // (the first team made is the default, until another is chosen)
    expect((await importTeamOf('church-c1', registered, null))?.id).to.equal(mine.teamId)
    const report = await importIntoLibrary('church-c1', exported, registered, null)
    expect([report.setlistsAdded, report.setlistsSkipped]).to.deep.equal([1, 1])
    const { setlists } = await stored('church-c1')
    const byId = Object.fromEntries(setlists.map(setlist => [setlist.id, setlist]))
    expect(byId.s2.teamId).to.equal(mine.teamId)
    expect(byId.s1.teamId, 'a setlist of another team is not moved').to.equal(other.teamId)
    expect(byId.s1.name).to.equal('Youth’s own')

    // (the default team the device chose is the one that is used)
    expect((await importTeamOf('church-c1', registered, other.space.id))?.id).to.equal(other.teamId)
  })

  it('is for an admin of the church alone, and says so', async () => {
    await team('c2', 'writer', 'Mine')
    const registered = await registry([
      { id: 'church-c2', kind: 'church', churchId: 'c2' },
      { id: 'church-absent', kind: 'church', churchId: 'absent' },
    ])
    const exported = await anExport([])
    for (const id of ['church-c2', 'church-absent']) {
      for (const attempt of [
        () => importTeamOf(id, registered),
        () => importIntoLibrary(id, exported, registered),
      ]) {
        let said = ''
        try {
          await attempt()
        } catch (error) {
          said = (error as Error).message
        }
        expect(said, id).to.contain('Only an admin')
      }
    }
    expect((await stored('church-c2')).songs).to.have.length(0)
  })

  it('has nowhere to put setlists when the admin is on none of the church’s teams here', async () => {
    await team('c3', 'admin', 'Not followed', false)
    const registered = await registry([{ id: 'church-c3', kind: 'church', churchId: 'c3' }])
    let said = ''
    try {
      await importIntoLibrary('church-c3', await anExport([]), registered)
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('no team')
  })

  it('uses the device’s own registry when it is not given one, and closes it', async () => {
    // (the page's own registry holds no library of this name)
    for (const attempt of [
      () => importTeamOf('church-none-here'),
      async () => importIntoLibrary('church-none-here', await anExport([])),
    ]) {
      let said = ''
      try {
        await attempt()
      } catch (error) {
        said = (error as Error).message
      }
      expect(said).to.contain('church-none-here')
    }
  })

  it('says so when there is no such library on the device', async () => {
    const registered = await registry([])
    let said = ''
    try {
      await importTeamOf('church-gone', registered)
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('church-gone')
    expect(must(await registered.listLibraries()).length).to.equal(0)
  })
})
