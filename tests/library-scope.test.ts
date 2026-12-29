/**
 * Which local IndexedDB database a space is opened in (library-scope.ts): its own unless the flag is on and the registry says
 * the space has moved into a library.
 */
import { expect } from '@open-wc/testing'
import { ChordlessDB, openSpace } from '../src/js/db.ts'
import { LibraryRegistry } from '../src/js/spaces/libraries-db.ts'
import {
  databaseNameOf,
  forgetLibraries,
  holdLibraries,
  libraryScopeOf,
  onePerLibrary,
  releaseLibraries,
  removeFromLibrary,
} from '../src/js/spaces/library-scope.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/spaces/space.ts'
import { removeSpaceFromDevice } from '../src/js/spaces/space-deletion.ts'
import { makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('which database a space is opened in', () => {
  let registryName: string
  let registry: LibraryRegistry
  const spaces: string[] = []
  const databases: string[] = []
  const unique = () => crypto.randomUUID().slice(0, 8)

  beforeEach(async () => {
    registryName = `registry-${unique()}`
    registry = new LibraryRegistry(registryName)
    await registry.init()
    forgetLibraries(registry)
    localStorage.setItem('libraries', '0')
  })

  afterEach(async () => {
    localStorage.removeItem('libraries')
    registry.db?.close()
    forgetLibraries(new LibraryRegistry(`unused-${unique()}`))
    for (const id of spaces.splice(0)) await deleteSpace(id).catch(() => {})
    for (const name of [registryName, ...databases.splice(0)]) await deleteDatabase(name)
  })

  async function made(updates = {}) {
    const space = await createSpace(`Space ${unique()}`)
    spaces.push(space.id)
    databases.push(space.id)
    return Object.keys(updates).length ? updateSpace(space.id, updates) : space
  }

  async function moved(id: string, library: string, kind: 'personal' | 'church', from: string[]) {
    databases.push(library)
    await registry.putLibrary({
      id: library,
      kind,
      name: library,
      movedFrom: from,
      movedAt: 'NOW',
      syncAfter: 'pending',
    })
    forgetLibraries(registry)
    return id
  }

  it('is the space’s own while the flag is off, whatever the registry says', async () => {
    const space = await made()
    await moved(space.id, 'personal', 'personal', [space.id])

    const db = await openSpace(space.id)
    try {
      expect(db.dbName).to.equal(space.id)
      expect(await libraryScopeOf(space.id)).to.deep.equal({})
      expect(await databaseNameOf(space.id)).to.equal(space.id)
    } finally {
      db.db?.close()
    }
  })

  it('is the Personal library for the space it was made from, when the flag is on', async () => {
    localStorage.setItem('libraries', '1')
    const space = await made()
    await moved(space.id, 'personal', 'personal', [space.id])

    const db = await openSpace(space.id)
    try {
      expect(db.dbName).to.equal('personal')
      expect(db.spaceId).to.equal(space.id)
      expect(db.teamId).to.equal(undefined)
    } finally {
      db.db?.close()
    }
  })

  it('is the church’s library with its team for a team of a church', async () => {
    localStorage.setItem('libraries', '1')
    const team = await made({ team: { id: 'team-x', role: 'writer', churchId: 'c1' } })
    const other = await made({ team: { id: 'team-y', role: 'writer', churchId: 'c1' } })
    await moved(team.id, 'church-c1', 'church', [team.id, other.id])

    const db = await openSpace(team.id)
    try {
      expect(db.dbName).to.equal('church-c1')
      expect(db.teamId).to.equal('team-x')
    } finally {
      db.db?.close()
    }
    expect(await libraryScopeOf(other.id)).to.deep.equal({ library: 'church-c1', teamId: 'team-y' })
  })

  it('is the space’s own when it has not moved into a library', async () => {
    localStorage.setItem('libraries', '1')
    const space = await made()
    expect(await libraryScopeOf(space.id)).to.deep.equal({})
    expect(await databaseNameOf(space.id)).to.equal(space.id)
  })

  it('waits while the move is being made, and then reads the library it made', async () => {
    localStorage.setItem('libraries', '1')
    const space = await made()
    holdLibraries()
    holdLibraries() // (twice is once)
    try {
      let answered = false
      const scope = libraryScopeOf(space.id).then(each => {
        answered = true
        return each
      })
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(answered, 'a space opened mid-move would be written to its old database').to.equal(
        false
      )
      await moved(space.id, 'personal', 'personal', [space.id])
      releaseLibraries()
      expect(await scope).to.deep.equal({ library: 'personal' })
    } finally {
      releaseLibraries()
    }
  })

  it('keeps a failed registry lookup from opening a stale space, and retries on the next open', async () => {
    localStorage.setItem('libraries', '1')
    const space = await made()
    await moved(space.id, 'personal', 'personal', [space.id])
    let failed = false
    forgetLibraries({
      init: async () => {},
      listLibraries: async () => {
        if (failed) return registry.listLibraries()
        failed = true
        throw new Error('no registry')
      },
    } as unknown as LibraryRegistry)
    expect(await libraryScopeOf(space.id).catch(error => error.message)).to.equal('no registry')
    expect(await libraryScopeOf(space.id)).to.deep.equal({ library: 'personal' })
  })
})

describe('libraries on, for a church with two teams', () => {
  let registry: LibraryRegistry
  let registryName: string
  const spaces: string[] = []
  const databases: string[] = []
  const unique = () => crypto.randomUUID().slice(0, 8)

  beforeEach(async () => {
    registryName = `registry-${unique()}`
    registry = new LibraryRegistry(registryName)
    await registry.init()
    forgetLibraries(registry)
    localStorage.setItem('libraries', '1')
  })

  afterEach(async () => {
    localStorage.removeItem('libraries')
    registry.db?.close()
    forgetLibraries(new LibraryRegistry(`unused-${unique()}`))
    for (const id of spaces.splice(0)) await deleteSpace(id).catch(() => {})
    for (const name of [registryName, ...databases.splice(0)]) await deleteDatabase(name)
  })

  async function team(name: string, teamId: string) {
    const space = await createSpace(`${name} ${unique()}`)
    spaces.push(space.id)
    databases.push(space.id)
    return updateSpace(space.id, { team: { id: teamId, role: 'writer', churchId: 'c1' } })
  }
  async function libraryOf(from: string[]) {
    databases.push('church-c1')
    await registry.putLibrary({
      id: 'church-c1',
      kind: 'church',
      churchId: 'c1',
      name: 'Church',
      movedFrom: from,
      movedAt: 'NOW',
      syncAfter: 'done',
    })
    forgetLibraries(registry)
  }
  const handle = async (space: { id: string }, teamId: string) => {
    const db = new ChordlessDB(space.id, 'local', { library: 'church-c1', teamId })
    await db.init()
    return db
  }

  it('puts a team joined after the move in the church’s library, with its own team', async () => {
    const first = await team('Sunday', 't1')
    await libraryOf([first.id])
    const later = await team('Youth', 't2')
    expect(await libraryScopeOf(later.id)).to.deep.equal({ library: 'church-c1', teamId: 't2' })
  })

  it('lists a library once, whichever of its teams reads it', async () => {
    const first = await team('Sunday', 't1')
    const second = await team('Youth', 't2')
    const own = await createSpace(`Own ${unique()}`)
    spaces.push(own.id)
    databases.push(own.id)
    await libraryOf([first.id, second.id])
    const kept = await onePerLibrary([own, first, second])
    expect(kept.map(space => space.id)).to.deep.equal([own.id, first.id])
  })

  it('takes a team off the device with its own setlists only: the church’s songs and its other teams stay', async () => {
    const first = await team('Sunday', 't1')
    const second = await team('Youth', 't2')
    await libraryOf([first.id, second.id])
    const one = await handle(first, 't1')
    const two = await handle(second, 't2')
    await addSong({ db: one }, { uuid: 'u1', title: 'One', content: '{title: One}\n[G]x' })
    await one.saveSetlist(makeSetlist({ id: 'a' }))
    await two.saveSetlist(makeSetlist({ id: 'b' }))
    await one.saveLocalState({
      setlistId: 'a',
      padsEnabled: true,
      padSound: null,
      clickEnabled: true,
      sectionVisibility: {},
      lastUsedDate: 'x',
    })
    const state = (db: ChordlessDB, id: string) =>
      db.db
        ?.transaction(['space_data'], 'readwrite')
        .objectStore('space_data')
        .put({ id, enabled: true, etag: 'e', complete: true })
    state(one, 'team:t1')
    state(two, 'team:t2')
    one.db?.close()
    two.db?.close()

    await removeSpaceFromDevice(first)

    const after = await handle(second, 't2')
    expect((await after.getAllSetlists()).map(setlist => setlist.id)).to.deep.equal(['b'])
    expect((await after.getAllSongs()).map(song => song.uuid)).to.deep.equal(['u1'])
    const keys = await new Promise<string[]>(resolve => {
      const request = after.db
        ?.transaction(['space_data'])
        .objectStore('space_data')
        .getAllKeys() as IDBRequest
      request.onsuccess = () => resolve(request.result.map(String))
    })
    expect(keys).to.deep.equal(['team:t2'])
    const whole = await handle(first, 't1')
    expect(await whole.getAllSetlists()).to.deep.equal([])
    after.db?.close()
    whole.db?.close()
  })

  it('takes the Personal library’s contents with it, and leaves a space that is not in a library alone', async () => {
    const own = await createSpace(`Own ${unique()}`)
    spaces.push(own.id)
    databases.push(own.id, 'personal')
    await registry.putLibrary({
      id: 'personal',
      kind: 'personal',
      name: 'Personal',
      movedFrom: [own.id],
      movedAt: 'NOW',
      syncAfter: 'done',
    })
    forgetLibraries(registry)
    const db = new ChordlessDB(own.id, 'local', { library: 'personal' })
    await db.init()
    await db.saveSetlist(makeSetlist({ id: 'mine' }))
    db.db?.close()

    await removeFromLibrary(own.id)

    const after = new ChordlessDB(own.id, 'local', { library: 'personal' })
    await after.init()
    expect(await after.getAllSetlists()).to.deep.equal([])
    after.db?.close()
    // (a space with no library: nothing is done, its own database goes with it)
    const loose = await createSpace(`Loose ${unique()}`)
    spaces.push(loose.id)
    await removeFromLibrary(loose.id)
  })

  it('does nothing to a handle that has no team', async () => {
    const db = new ChordlessDB(`own-${unique()}`)
    databases.push(db.dbName)
    await db.init()
    await db.saveSetlist(makeSetlist({ id: 'kept' }))
    await db.removeTeamData()
    expect((await db.getAllSetlists()).map(setlist => setlist.id)).to.deep.equal(['kept'])
    db.db?.close()
  })
})
