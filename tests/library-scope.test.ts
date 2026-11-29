/**
 * Which local IndexedDB database a space is opened in (library-scope.ts): its own unless the flag is on and the registry says
 * the space has moved into a library.
 */
import { expect } from '@open-wc/testing'
import { openSpace } from '../src/js/db.ts'
import { LibraryRegistry } from '../src/js/libraries-db.ts'
import { databaseNameOf, forgetLibraries, libraryScopeOf } from '../src/js/library-scope.ts'
import { createSpace, deleteSpace, updateSpace } from '../src/js/space.ts'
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
    localStorage.removeItem('libraries')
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

  it('is the space’s own when the libraries cannot be read', async () => {
    localStorage.setItem('libraries', '1')
    const space = await made()
    forgetLibraries({
      init: async () => {},
      listLibraries: async () => {
        throw new Error('no registry')
      },
    } as unknown as LibraryRegistry)
    expect(await libraryScopeOf(space.id)).to.deep.equal({})
  })
})
