/**
 * Moving a device's spaces into libraries (library-move.ts): the real local IndexedDB databases, old and new, and a registry
 * of its own for each test.
 */
import { expect } from '@open-wc/testing'
import type { ChordProRecord, Person, Setlist, SongRecord, Space } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { LibraryRegistry } from '../src/js/libraries-db.ts'
import { churchLibraryName, moveToLibraries, PERSONAL_LIBRARY } from '../src/js/library-move.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { makeEntry, makeLocalState, makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { must } from './must.ts'
import { deleteDatabase, suppressConsoleLogs } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

describe('moving spaces into libraries', () => {
  const unique = () => crypto.randomUUID().slice(0, 8)
  const names: string[] = []
  let registryName: string
  let registry: LibraryRegistry
  let church: string

  beforeEach(async () => {
    registryName = `registry-${unique()}`
    registry = new LibraryRegistry(registryName)
    await registry.init()
    church = `c${unique()}`
    names.push(PERSONAL_LIBRARY, churchLibraryName(church))
  })

  afterEach(async () => {
    registry.db?.close()
    for (const name of [registryName, ...names.splice(0)]) await deleteDatabase(name)
  })

  /** A space (not in the spaces database: the move is given them) with a local IndexedDB database of its own */
  async function space(updates: Partial<Space> = {}) {
    const id = `space-${unique()}`
    names.push(id)
    const made: Space = {
      id,
      name: `Space ${id}`,
      createdDate: '2026-01-01T00:00:00.000Z',
      modifiedDate: '2026-01-01T00:00:00.000Z',
      ...updates,
    }
    const db = new ChordlessDB(id)
    await db.init()
    return { space: made, db }
  }
  const team = async (id: string, extra: Partial<Space> = {}) =>
    space({ team: { id, role: 'writer', churchId: church }, ...extra })

  const song = (uuid: string, content = `{title: ${uuid}}\n[G]${uuid}`) => ({
    uuid,
    title: uuid,
    content,
  })

  /** An edit waiting to be sent, as the outbox keeps it */
  async function wait(db: ChordlessDB, kind: 'song' | 'setlist', id: string, entryId: string) {
    const tx = (db.db as IDBDatabase).transaction(['space_outbox'], 'readwrite')
    tx.objectStore('space_outbox').put({
      id: entryId,
      base: null,
      change: { kind, id, op: 'put', baseVersion: null },
    })
    await new Promise(resolve => {
      tx.oncomplete = resolve
    })
  }

  async function read<T>(name: string, store: string): Promise<T[]> {
    const db = new ChordlessDB(name)
    await db.init()
    try {
      const request = (db.db as IDBDatabase).transaction([store]).objectStore(store).getAll()
      return await new Promise<T[]>(resolve => {
        request.onsuccess = () => resolve(request.result as T[])
      })
    } finally {
      db.db?.close()
    }
  }

  const person = (id: string, modifiedDate = '2026-01-01T00:00:00.000Z'): Person => ({
    id,
    name: id,
    emails: [],
    modifiedDate,
  })

  it('makes the Personal library from the Personal space, and leaves the old database as it was', async () => {
    const { space: own, db } = await space({ name: 'Personal' })
    await addSong({ db }, song('alpha'))
    const setlist = makeSetlist({ id: 'set-1', songs: [makeEntry({ songUuid: 'alpha' })] })
    await db.saveSetlist(setlist)
    await db.savePeople([person('lead-1')])

    const report = await moveToLibraries([own], registry, () => 'NOW')

    expect(report.moved).to.deep.equal([PERSONAL_LIBRARY])
    expect(
      (await read<{ uuid: string }>(PERSONAL_LIBRARY, 'songs')).map(s => s.uuid)
    ).to.deep.equal(['alpha'])
    expect(await read<{ id: string }>(PERSONAL_LIBRARY, 'chordpro')).to.have.length(1)
    expect((await read<Setlist>(PERSONAL_LIBRARY, 'setlists')).map(s => s.id)).to.deep.equal([
      'set-1',
    ])
    expect((await read<Person>(PERSONAL_LIBRARY, 'people')).map(p => p.id)).to.deep.equal([
      'lead-1',
    ])
    // (the old one is untouched)
    expect((await read<Setlist>(own.id, 'setlists')).map(s => s.id)).to.deep.equal(['set-1'])
    expect(await registry.getLibrary(PERSONAL_LIBRARY)).to.deep.equal({
      id: PERSONAL_LIBRARY,
      kind: 'personal',
      name: 'Personal',
      movedFrom: [own.id],
      movedAt: 'NOW',
      syncAfter: 'pending',
    })
  })

  it('copies a song and its chart from the same snapshot during a concurrent replacement', async () => {
    const { space: own, db } = await space({ name: 'Personal' })
    await addSong({ db }, song('alpha'))
    const original = must(await db.getSong('alpha'))
    const chart = must(await db.getChordPro(original.chordproFileId))
    const content = '{title: alpha}\n[A]Replacement'
    const replacement = { id: 'replacement', content, contentHash: hashText(content) }

    const transaction = IDBDatabase.prototype.transaction
    let write: Promise<boolean> | undefined
    IDBDatabase.prototype.transaction = function (
      this: IDBDatabase,
      ...args: Parameters<typeof transaction>
    ) {
      const tx = transaction.apply(this, args)
      if (
        this.name === own.id &&
        tx.mode === 'readonly' &&
        tx.objectStoreNames.contains('songs') &&
        !write
      ) {
        write = db.saveLibraryBundle(
          { ...original, chordproFileId: replacement.id, contentHash: replacement.contentHash },
          replacement,
          null
        )
      }
      return tx
    }
    try {
      await moveToLibraries([own], registry)
    } finally {
      IDBDatabase.prototype.transaction = transaction
      db.db?.close()
    }

    expect(await write).to.equal(true)
    const [copied] = await read<SongRecord>(PERSONAL_LIBRARY, 'songs')
    const [copiedChart] = await read<ChordProRecord>(PERSONAL_LIBRARY, 'chordpro')
    expect(copied?.chordproFileId).to.equal(chart.id)
    expect(copiedChart).to.deep.equal(chart)
  })

  it('carries the server’s library id of a Personal space that has moved, and no word of what was synced', async () => {
    const { space: own, db } = await space({
      server: { libraryId: 'lib-1', movedAt: '2026-11-25T10:00:00.000Z' },
    })
    const tx = (db.db as IDBDatabase).transaction(['space_data'], 'readwrite')
    tx.objectStore('space_data').put({ id: 'state', enabled: true, etag: 'old', complete: true })
    await new Promise(resolve => {
      tx.oncomplete = resolve
    })

    await moveToLibraries([own], registry)

    expect((await registry.getLibrary(PERSONAL_LIBRARY))?.libraryId).to.equal('lib-1')
    expect(await read(PERSONAL_LIBRARY, 'space_data')).to.deep.equal([])
  })

  it('makes one library of a church’s teams, with each setlist marked with its team and the songs once', async () => {
    const a = await team('team-a', { name: 'Sunday' })
    const b = await team('team-b', { name: 'Youth' })
    for (const each of [a, b]) await addSong(each, song('shared'))
    await addSong(b, song('only-b'))
    await a.db.saveSetlist(makeSetlist({ id: 'set-a' }))
    await b.db.saveSetlist(makeSetlist({ id: 'set-b' }))
    await a.db.saveLocalState(makeLocalState('set-a'))
    await a.db.savePeople([person('lead-1'), person('lead-2')])
    await b.db.savePeople([person('lead-2', '2027-01-01T00:00:00.000Z'), person('old-name')])

    const report = await moveToLibraries([a.space, b.space], registry)

    const library = churchLibraryName(church)
    expect(report.moved).to.deep.equal([library])
    expect(report.duplicateSongs).to.equal(1)
    expect((await read<{ uuid: string }>(library, 'songs')).map(s => s.uuid).sort()).to.deep.equal([
      'only-b',
      'shared',
    ])
    const setlists = await read<Setlist & { teamId?: string }>(library, 'setlists')
    expect(setlists.map(s => [s.id, s.teamId]).sort()).to.deep.equal([
      ['set-a', 'team-a'],
      ['set-b', 'team-b'],
    ])
    expect(
      (await read<{ setlistId: string }>(library, 'setlist_local')).map(l => l.setlistId)
    ).to.deep.equal(['set-a'])
    const people = await read<Person>(library, 'people')
    expect(people.map(p => p.id).sort()).to.deep.equal(['lead-1', 'lead-2', 'old-name'])
    expect(must(people.find(p => p.id === 'lead-2')).modifiedDate).to.equal(
      '2027-01-01T00:00:00.000Z'
    )
    expect(await registry.listTeams(church)).to.have.length(2)
    expect(must(await registry.getLibrary(library)).movedFrom).to.deep.equal([
      a.space.id,
      b.space.id,
    ])
  })

  it('keeps the copy of a song that has a waiting edit, and drops the other copy’s edit and the older one', async () => {
    const a = await team('team-a')
    const b = await team('team-b')
    await addSong(a, song('shared', '{title: shared}\n[G]newer, no edit'))
    await addSong(b, song('shared', '{title: shared}\n[G]older, with an edit'))
    await wait(b.db, 'song', 'shared', '01B')
    await wait(a.db, 'setlist', 'set-a', '01A')

    const report = await moveToLibraries([a.space, b.space], registry)

    const library = churchLibraryName(church)
    const charts = await read<{ content: string }>(library, 'chordpro')
    expect(charts.map(c => c.content)).to.deep.equal(['{title: shared}\n[G]older, with an edit'])
    const outbox = await read<{ id: string; teamId?: string }>(library, 'space_outbox')
    expect(outbox.map(e => [e.id, e.teamId]).sort()).to.deep.equal([
      ['01A', 'team-a'],
      ['01B', undefined],
    ])
    expect(report.droppedEdits).to.equal(0)
  })

  it('carries scores and pad sets, and takes the newer of a setlist two teams both have', async () => {
    const a = await team('team-a')
    const b = await team('team-b')
    await addSong(a, song('scored'))
    for (const each of [a, b]) {
      const tx = (each.db.db as IDBDatabase).transaction(['scores', 'pad_sets'], 'readwrite')
      if (each === a) tx.objectStore('scores').put({ uuid: 'scored', key: 'G' })
      tx.objectStore('pad_sets').put({ padSetId: 'pads-1', name: 'Warm' })
      await new Promise(resolve => {
        tx.oncomplete = resolve
      })
    }
    await a.db.saveSetlist(
      makeSetlist({ id: 'both', name: 'older', modifiedDate: '2026-01-01T00:00:00.000Z' })
    )
    await b.db.saveSetlist(
      makeSetlist({ id: 'both', name: 'newer', modifiedDate: '2027-01-01T00:00:00.000Z' })
    )

    await moveToLibraries([a.space, b.space], registry)

    const library = churchLibraryName(church)
    expect((await read<{ uuid: string }>(library, 'scores')).map(r => r.uuid)).to.deep.equal([
      'scored',
    ])
    expect(await read(library, 'pad_sets')).to.have.length(1)
    const setlists = await read<Setlist & { teamId?: string }>(library, 'setlists')
    expect(setlists.map(s => [s.name, s.teamId])).to.deep.equal([['newer', 'team-b']])
  })

  it('keeps one waiting edit for a record that two copies each have, the later', async () => {
    const a = await team('team-a')
    const b = await team('team-b')
    await addSong(a, song('shared'))
    await addSong(b, song('shared'))
    await wait(a.db, 'song', 'shared', '01A')
    await wait(b.db, 'song', 'shared', '01B')

    const report = await moveToLibraries([a.space, b.space], registry)

    const outbox = await read<{ id: string }>(churchLibraryName(church), 'space_outbox')
    expect(outbox).to.have.length(1)
    expect(report.droppedEdits).to.equal(1)
  })

  it('keeps the later of two waiting edits of a setlist that two teams both have, whichever comes first', async () => {
    const a = await team('team-a')
    const b = await team('team-b')
    await wait(a.db, 'setlist', 'both', '01Z')
    await wait(b.db, 'setlist', 'both', '01A')
    const c = await team('team-c')
    await wait(c.db, 'setlist', 'both', '01M')

    const report = await moveToLibraries([a.space, b.space, c.space], registry)

    const outbox = await read<{ id: string; teamId?: string }>(
      churchLibraryName(church),
      'space_outbox'
    )
    expect(outbox.map(e => [e.id, e.teamId])).to.deep.equal([['01Z', 'team-a']])
    expect(report.droppedEdits).to.equal(2)
  })

  it('leaves a library already made as it is', async () => {
    const own = await space({ name: 'Personal' })
    await moveToLibraries([own.space], registry, () => 'FIRST')
    await own.db.saveSetlist(makeSetlist({ id: 'later' }))

    const report = await moveToLibraries([own.space], registry, () => 'SECOND')

    expect(report).to.deep.include({ moved: [], already: [PERSONAL_LIBRARY] })
    expect(await read(PERSONAL_LIBRARY, 'setlists')).to.have.length(0)
    expect((await registry.getLibrary(PERSONAL_LIBRARY))?.movedAt).to.equal('FIRST')
  })

  it('starts again from nothing when an earlier move was cut off before it was recorded', async () => {
    const own = await space({ name: 'Personal' })
    await own.db.saveSetlist(makeSetlist({ id: 'real' }))
    const leftover = new ChordlessDB(PERSONAL_LIBRARY)
    await leftover.init()
    await leftover.saveSetlist(makeSetlist({ id: 'half-copied' }))
    leftover.db?.close()

    await moveToLibraries([own.space], registry)

    expect((await read<Setlist>(PERSONAL_LIBRARY, 'setlists')).map(s => s.id)).to.deep.equal([
      'real',
    ])
  })

  it('leaves out what is in neither library, and says so', async () => {
    const own = await space({ name: 'Personal' })
    const second = await space({ name: 'Another' })
    const drive = await space({ team: { id: 'drive-team', role: 'owner' } })

    const report = await moveToLibraries([own.space, second.space, drive.space], registry)

    expect(report.moved).to.deep.equal([PERSONAL_LIBRARY])
    expect(report.skipped.map(s => s.space).sort()).to.deep.equal(
      [drive.space.id, second.space.id].sort()
    )
  })

  it('chooses the Personal space that has moved to the server, when there are several', async () => {
    const plain = await space({ name: 'Personal' })
    const moved = await space({
      name: 'Other',
      server: { libraryId: 'lib-2', movedAt: '2026-11-25T10:00:00.000Z' },
    })

    await moveToLibraries([plain.space, moved.space], registry)

    expect(must(await registry.getLibrary(PERSONAL_LIBRARY)).movedFrom).to.deep.equal([
      moved.space.id,
    ])
  })
})

describe('the libraries registry', () => {
  let name: string
  let registry: LibraryRegistry
  beforeEach(async () => {
    name = `registry-${crypto.randomUUID().slice(0, 8)}`
    registry = new LibraryRegistry(name)
    await registry.init()
  })
  afterEach(async () => {
    registry.db?.close()
    await deleteDatabase(name)
  })

  it('lists libraries and a church’s teams, and notes that a sync completed', async () => {
    await registry.putLibrary({
      id: 'church-1',
      kind: 'church',
      churchId: '1',
      name: 'St Mark’s',
      movedFrom: [],
      movedAt: 'NOW',
      syncAfter: 'pending',
    })
    await registry.putTeams([
      { id: 't1', churchId: '1', name: 'Sunday' },
      { id: 't2', churchId: '2', name: 'Other' },
    ])
    expect((await registry.listLibraries()).map(l => l.id)).to.deep.equal(['church-1'])
    expect((await registry.listTeams()).map(t => t.id).sort()).to.deep.equal(['t1', 't2'])
    expect((await registry.listTeams('1')).map(t => t.id)).to.deep.equal(['t1'])

    await registry.syncDone('church-1')
    expect((await registry.getLibrary('church-1'))?.syncAfter).to.equal('done')
    await registry.syncDone('church-1')
    await registry.syncDone('no-such-library')
    await registry.init()
    // (another window on a newer build lets go of it)
    registry.db?.onversionchange?.(new Event('versionchange') as IDBVersionChangeEvent)
  })

  it('says when it was not opened', async () => {
    const closed = new LibraryRegistry(`never-${crypto.randomUUID().slice(0, 8)}`)
    let said = ''
    try {
      await closed.listLibraries()
    } catch (error) {
      said = (error as Error).message
    }
    expect(said).to.contain('not initialised')
  })
})
