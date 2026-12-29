/** Importing an export into a library (library-import.ts): who may, which team a church's setlists go to, and that what is there is left alone */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import { importIntoLibrary, importPlanOf, type TeamAdder } from '../src/js/spaces/library-import.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import {
  createExport,
  type ExportChurch,
  readExport,
  type SpaceExport,
} from '../src/js/spaces/space-export.ts'
import { SpaceDataStore } from '../src/js/sync/space-data-store.ts'
import { makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

const churchOf = (teams: ExportChurch['teams']): ExportChurch => ({
  name: 'Source Church',
  country: 'GB',
  city: 'York',
  postcode: null,
  ccliLicence: null,
  teams,
  members: [],
})
const fileTeam = (id: string, name: string, colour: string | null = null, archived = false) => ({
  id,
  name,
  colour,
  archived,
  people: [],
})

describe('importing into a library', () => {
  const databases: string[] = []
  const spaces: string[] = []
  afterEach(async () => {
    for (const id of spaces.splice(0)) await deleteSpace(id).catch(() => {})
    for (const name of databases.splice(0)) await deleteDatabase(name)
  })

  /** An export of a space with one song and the setlists given (each of a team of the file, or of none) */
  async function anExport(
    setlists: { id: string; teamId?: string }[],
    church?: ExportChurch
  ): Promise<SpaceExport> {
    const name = `source-${crypto.randomUUID().slice(0, 8)}`
    databases.push(name)
    const db = new ChordlessDB(name)
    await db.init()
    await addSong({ db }, { uuid: 'song-1', title: 'One', content: '{title: One}\n[G]one' })
    for (const { id, teamId } of setlists)
      await db.saveSetlist({ ...makeSetlist({ id }), ...(teamId ? { teamId } : {}) })
    const blob = await createExport(db, 'Source', [], new Date(), false, church ?? null)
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
  async function stored(library: string) {
    const db = new ChordlessDB(`old-${library}`, 'local', { library })
    await db.init()
    try {
      return { songs: await db.getAllSongs(), setlists: await db.getAllSetlists() }
    } finally {
      db.db?.close()
    }
  }
  /** The server, for adding teams and saying who the church's people are: each team is given an id from its name, and what was asked is kept */
  function server(current: { id: string; email?: string | null }[] = []) {
    const asked: string[] = []
    const api: TeamAdder = {
      addTeam: async (_church, name) => {
        asked.push(`add ${name}`)
        return { id: `new-${name}` }
      },
      setTeamColour: async (_church, id, colour) => void asked.push(`colour ${id} ${colour}`),
      members: async () =>
        current.map(each => ({ name: null, role: 'writer', joinedAt: 'x', ...each })) as never,
    }
    return { api, asked }
  }
  const teamsOf = async (library: string) =>
    Object.fromEntries(
      (await stored(library)).setlists.map(setlist => [setlist.id, setlist.teamId])
    )

  it('adds what a Personal library lacks, and a second time adds nothing', async () => {
    const registered = await registry([{ id: 'personal', kind: 'personal' }])
    const exported = await anExport([{ id: 's1' }, { id: 's2' }])
    expect(await importPlanOf('personal', exported, registered)).to.deep.equal({
      team: null,
      teamsToAdd: [],
    })
    const first = await importIntoLibrary('personal', exported, registered)
    expect([first.songsAdded, first.setlistsAdded, first.teamsAdded]).to.deep.equal([1, 2, []])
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

  it('imports into a Personal library when the device has an ordinary space too, which is no team of anything', async () => {
    const plain = await createSpace(`Plain ${crypto.randomUUID().slice(0, 6)}`)
    spaces.push(plain.id)
    const registered = await registry([{ id: 'personal', kind: 'personal' }])
    const exported = await anExport([{ id: 's1' }], churchOf([fileTeam('f1', 'Youth')]))
    const result = await importIntoLibrary('personal', exported, registered)
    expect([result.setlistsAdded, result.teamsAdded]).to.deep.equal([1, []])
  })

  it('puts the setlists of an export with no church in it in the default team, and leaves one that another team has where it is', async () => {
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
    const exported = await anExport([{ id: 's1' }, { id: 's2' }])

    // (the first team made is the default, until another is chosen)
    const plan = await importPlanOf('church-c1', exported, registered, null)
    expect(plan.team?.id).to.equal(mine.teamId)
    expect(plan.teamsToAdd).to.deep.equal([])
    const report = await importIntoLibrary('church-c1', exported, registered, null)
    expect([report.setlistsAdded, report.setlistsSkipped]).to.deep.equal([1, 1])
    const { setlists } = await stored('church-c1')
    const byId = Object.fromEntries(setlists.map(setlist => [setlist.id, setlist]))
    expect(byId.s2.teamId).to.equal(mine.teamId)
    expect(byId.s1.teamId, 'a setlist of another team is not moved').to.equal(other.teamId)
    expect(byId.s1.name).to.equal('Youth’s own')

    // (the default team the device chose is the one that is used)
    expect(
      (await importPlanOf('church-c1', exported, registered, other.space.id)).team?.id
    ).to.equal(other.teamId)
  })

  it('puts each setlist of a church’s export in the team of its name, and any other in the default team', async () => {
    const sunday = await team('c4', 'admin', 'Sunday')
    const youth = await team('c4', 'admin', 'Youth')
    const registered = await registry([{ id: 'church-c4', kind: 'church', churchId: 'c4' }])
    const exported = await anExport(
      [
        { id: 'a', teamId: 'f-sunday' },
        { id: 'b', teamId: 'f-youth' },
        { id: 'c', teamId: 'f-old' },
        { id: 'd' },
      ],
      // (the names are matched without regard to case; a team that is archived in the file has none to go to)
      churchOf([
        fileTeam('f-sunday', 'SUNDAY'),
        fileTeam('f-youth', ' youth '),
        fileTeam('f-old', 'Old', null, true),
      ])
    )
    const plan = await importPlanOf('church-c4', exported, registered, sunday.space.id)
    expect(plan).to.deep.equal({
      team: { id: sunday.teamId, name: sunday.space.name },
      teamsToAdd: [],
    })
    const { api, asked } = server()
    const result = await importIntoLibrary('church-c4', exported, registered, sunday.space.id, api)
    expect(result.teamsAdded).to.deep.equal([])
    expect(asked).to.deep.equal([])
    expect(await teamsOf('church-c4')).to.deep.equal({
      a: sunday.teamId,
      b: youth.teamId,
      c: sunday.teamId,
      d: sunday.teamId,
    })
    for (const team of [sunday, youth]) {
      const db = new ChordlessDB(team.space.id, 'local', {
        library: 'church-c4',
        teamId: team.teamId,
      })
      await db.init()
      try {
        const pending = await new SpaceDataStore(db).pending()
        expect(pending.map(entry => entry.change.id).sort()).to.deep.equal(
          (await db.getAllSetlists()).map(list => list.id).sort()
        )
      } finally {
        db.db?.close()
      }
    }
  })

  it('leaves a setlist that arrives on another team while the import prepares to write', async () => {
    const sunday = await team('c1', 'admin', 'Sunday')
    const youth = await team('c1', 'admin', 'Youth')
    const registered = await registry([{ id: 'church-c1', kind: 'church', churchId: 'c1' }])
    const exported = await anExport([{ id: 's1' }])
    const otherTeam = new ChordlessDB(youth.space.id, 'sync', {
      library: 'church-c1',
      teamId: youth.teamId,
    })
    await otherTeam.init()
    const probe = SpaceDataStore.prototype.probe
    SpaceDataStore.prototype.probe = async function (options) {
      await otherTeam.saveSetlist(makeSetlist({ id: 's1', name: 'Youth’s own' }))
      return probe.call(this, options)
    }
    try {
      const report = await importIntoLibrary('church-c1', exported, registered, sunday.space.id)
      expect([report.setlistsAdded, report.setlistsSkipped]).to.deep.equal([0, 1])
      const { setlists } = await stored('church-c1')
      expect(setlists.map(({ id, teamId, name }) => [id, teamId, name])).to.deep.equal([
        ['s1', youth.teamId, 'Youth’s own'],
      ])
    } finally {
      SpaceDataStore.prototype.probe = probe
      otherTeam.db?.close()
    }
  })

  it('adds the teams of the file that the church lacks, with their colours, and puts their setlists in them', async () => {
    const sunday = await team('c5', 'admin', 'Sunday')
    const registered = await registry([{ id: 'church-c5', kind: 'church', churchId: 'c5' }])
    const exported = await anExport(
      [
        { id: 'a', teamId: 'f-sunday' },
        { id: 'b', teamId: 'f-youth' },
        { id: 'c', teamId: 'f-kids' },
      ],
      churchOf([
        fileTeam('f-sunday', 'Sunday'),
        fileTeam('f-youth', 'Youth', '#2f8f5b'),
        fileTeam('f-kids', 'Kids'),
      ])
    )
    expect(
      (await importPlanOf('church-c5', exported, registered, sunday.space.id)).teamsToAdd
    ).to.deep.equal(['Youth', 'Kids'])
    const { api, asked } = server()
    const result = await importIntoLibrary('church-c5', exported, registered, sunday.space.id, api)
    expect(result.teamsAdded).to.deep.equal(['Youth', 'Kids'])
    // (a colour is set only where the file has one)
    expect(asked).to.deep.equal(['add Youth', 'colour new-Youth #2f8f5b', 'add Kids'])
    expect(await teamsOf('church-c5')).to.deep.equal({
      a: sunday.teamId,
      b: 'new-Youth',
      c: 'new-Kids',
    })
  })

  it('keeps a setlist out of the whole library when the server returns no destination team id', async () => {
    await team('cx', 'admin', 'Unfollowed', false)
    const registered = await registry([{ id: 'church-cx', kind: 'church', churchId: 'cx' }])
    const exported = await anExport([{ id: 's' }], churchOf([fileTeam('one', 'New')]))
    const result = await importIntoLibrary('church-cx', exported, registered, null, {
      ...server().api,
      addTeam: async () => ({ id: '' }),
    }).catch(error => error.message)
    expect(result).to.contain('no team')
    expect((await stored('church-cx')).setlists).to.be.empty
  })

  it('adds nothing, and says it needs the network, when a team of the file cannot be added', async () => {
    const sunday = await team('c6', 'admin', 'Sunday')
    const registered = await registry([{ id: 'church-c6', kind: 'church', churchId: 'c6' }])
    const exported = await anExport(
      [{ id: 'a', teamId: 'f-youth' }],
      churchOf([fileTeam('f-youth', 'Youth')])
    )
    let said = ''
    try {
      await importIntoLibrary('church-c6', exported, registered, sunday.space.id, {
        addTeam: async () => {
          throw new Error('Failed to fetch')
        },
        setTeamColour: async () => {},
        members: async () => [],
      })
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('online')
    expect((await stored('church-c6')).songs).to.have.length(0)
    expect((await stored('church-c6')).setlists).to.have.length(0)
  })

  describe('and the people in the file', () => {
    const person = (
      id: string,
      email: string | null,
      name: string | null = null,
      role: 'admin' | 'writer' | 'reader' = 'writer'
    ) => ({ id, name, email, role })

    async function listed(
      members: ReturnType<typeof person>[],
      current: { id: string; email?: string | null }[],
      teams = [fileTeam('f-sunday', 'Sunday'), fileTeam('f-youth', 'Youth')],
      on: Record<string, string[]> = { 'f-sunday': ['p1', 'p2', 'p3'], 'f-youth': ['p1'] }
    ) {
      const sunday = await team('cp', 'admin', 'Sunday')
      const registered = await registry([{ id: 'church-cp', kind: 'church', churchId: 'cp' }])
      const exported = await anExport([], {
        ...churchOf(teams.map(each => ({ ...each, people: on[each.id] ?? [] }))),
        members,
      })
      const { api } = server(current)
      return {
        sunday,
        result: await importIntoLibrary('church-cp', exported, registered, sunday.space.id, api),
      }
    }

    it('lists those the church lacks, for the teams they were on, with the role they had, and leaves out those it has', async () => {
      const { sunday, result } = await listed(
        [
          person('p1', 'Pat@Example.com', 'Pat', 'admin'),
          person('p2', 'already@example.com', 'Already'),
          person('p3', 'again@example.com', 'Again'),
          person('p4', null, 'No address'),
        ],
        // (one is a member by address, in other capitals; one by id, with another address)
        [
          { id: 'x', email: 'ALREADY@example.com' },
          { id: 'p3', email: 'other@example.com' },
        ]
      )
      expect(result.peopleChecked).to.equal(true)
      expect(result.toInvite).to.deep.equal([
        {
          email: 'pat@example.com',
          name: 'Pat',
          role: 'admin',
          // (Sunday is a team here; Youth was added by the import)
          teamIds: [sunday.teamId, 'new-Youth'],
          teamNames: ['Sunday', 'Youth'],
        },
      ])
    })

    it('gives a person none of whose teams is a team here the default team', async () => {
      const { sunday, result } = await listed(
        [person('p9', 'new@example.com', null, 'reader')],
        [],
        [fileTeam('f-sunday', 'Sunday', null, true)],
        { 'f-sunday': ['p9'] }
      )
      expect(result.toInvite.map(each => [each.email, each.teamIds])).to.deep.equal([
        ['new@example.com', [sunday.teamId]],
      ])
    })

    it('leaves out a person who is on no team here when there is no default team to give them', async () => {
      // (the admin follows none of the church's teams here, so there is no default; the file's team is added)
      await team('cs', 'admin', 'Not followed', false)
      const registered = await registry([{ id: 'church-cs', kind: 'church', churchId: 'cs' }])
      const exported = await anExport([], {
        ...churchOf([{ ...fileTeam('f-youth', 'Youth'), people: ['p1'] }]),
        members: [person('p1', 'on@example.com'), person('p2', 'off@example.com')],
      })
      const result = await importIntoLibrary('church-cs', exported, registered, null, server().api)
      expect(result.toInvite.map(each => [each.email, each.teamIds])).to.deep.equal([
        ['on@example.com', ['new-Youth']],
      ])
    })

    it('lists nobody, and says the people were not checked, when the church’s own could not be read', async () => {
      const sunday = await team('cq', 'admin', 'Sunday')
      const registered = await registry([{ id: 'church-cq', kind: 'church', churchId: 'cq' }])
      const exported = await anExport([], {
        ...churchOf([fileTeam('f1', 'Sunday')]),
        members: [person('p1', 'a@example.com')],
      })
      const { api } = server()
      const result = await importIntoLibrary('church-cq', exported, registered, sunday.space.id, {
        ...api,
        members: async () => {
          throw new Error('offline')
        },
      })
      expect([result.toInvite, result.peopleChecked]).to.deep.equal([[], false])
      // (the library was imported all the same)
      expect(result.songsAdded).to.equal(1)
    })

    it('is nobody for a file that has no church or no people, and for a Personal library', async () => {
      const sunday = await team('cr', 'admin', 'Sunday')
      const registered = await registry([
        { id: 'church-cr', kind: 'church', churchId: 'cr' },
        { id: 'personal', kind: 'personal' },
      ])
      for (const exported of [
        await anExport([]),
        await anExport([], churchOf([fileTeam('f1', 'Sunday')])),
      ]) {
        const result = await importIntoLibrary(
          'church-cr',
          exported,
          registered,
          sunday.space.id,
          server().api
        )
        expect([result.toInvite, result.peopleChecked]).to.deep.equal([[], true])
      }
      const withPeople = await anExport([], {
        ...churchOf([fileTeam('f1', 'Sunday')]),
        members: [person('p1', 'a@example.com')],
      })
      const personal = await importIntoLibrary('personal', withPeople, registered)
      expect([personal.toInvite, personal.peopleChecked]).to.deep.equal([[], true])
    })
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
        () => importPlanOf(id, exported, registered),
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

  it('has nowhere to put setlists when the admin is on none of the church’s teams here, unless the file gives it teams', async () => {
    await team('c3', 'admin', 'Not followed', false)
    const registered = await registry([{ id: 'church-c3', kind: 'church', churchId: 'c3' }])
    let said = ''
    try {
      await importIntoLibrary('church-c3', await anExport([]), registered)
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('no team')

    // (teams the file adds are somewhere to put them)
    const exported = await anExport(
      [{ id: 'a', teamId: 'f-youth' }, { id: 'b' }],
      churchOf([fileTeam('f-youth', 'Youth')])
    )
    const { api } = server()
    const result = await importIntoLibrary('church-c3', exported, registered, null, api)
    expect(result.teamsAdded).to.deep.equal(['Youth'])
    expect(await teamsOf('church-c3')).to.deep.equal({ a: 'new-Youth', b: 'new-Youth' })
  })

  it('uses the device’s own registry when it is not given one, and closes it', async () => {
    const exported = await anExport([])
    // (the page's own registry holds no library of this name)
    for (const attempt of [
      () => importPlanOf('church-none-here', exported),
      () => importIntoLibrary('church-none-here', exported),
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
      await importPlanOf('church-gone', await anExport([]), registered)
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('church-gone')
  })
})
