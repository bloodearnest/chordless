/**
 * Two teams of a church syncing their setlists into one library's local IndexedDB database (docs/DEVICE_LIBRARIES.md): each
 * stream keeps its own place (`team:<id>`), replaces only its own team's setlists, and sends only its own team's edits.
 */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { type SpaceRecord, sharedRecord } from '../src/js/sync/space-data-records.ts'
import { SpaceDataStore, stateKey } from '../src/js/sync/space-data-store.ts'
import type { SpaceData, SpaceSetlist } from '../src/js/sync/space-data-types.ts'
import { makeSetlist } from './builders.ts'
import { must } from './must.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

const remote = (id: string): SpaceSetlist => ({
  ...(sharedRecord('setlist', makeSetlist({ id })) as SpaceSetlist),
  version: 1,
})
const data = (...ids: string[]): SpaceData => ({
  songs: [],
  setlists: ids.map(remote),
  people: [],
  padSets: [],
  from: null,
})
const KINDS: ConstructorParameters<typeof SpaceDataStore>[1] = {
  readKinds: ['setlist', 'person'],
  writeKinds: ['setlist'],
}

describe('two teams syncing into one library', () => {
  let library: string
  let sunday: ChordlessDB
  let youth: ChordlessDB
  let sundayStore: SpaceDataStore
  let youthStore: SpaceDataStore

  beforeEach(async () => {
    library = `church-${crypto.randomUUID().slice(0, 8)}`
    sunday = new ChordlessDB('sunday', 'local', { library, teamId: 'team-sunday' })
    youth = new ChordlessDB('youth', 'local', { library, teamId: 'team-youth' })
    await sunday.init()
    await youth.init()
    sundayStore = new SpaceDataStore(sunday, KINDS)
    youthStore = new SpaceDataStore(youth, KINDS)
  })

  afterEach(async () => {
    sunday.db?.close()
    youth.db?.close()
    await deleteDatabase(library)
  })

  it('keeps each team’s place in its own row', async () => {
    expect(stateKey()).to.equal('state')
    expect(stateKey('t')).to.equal('team:t')
    await sundayStore.apply(data('a'), 'etag-sunday')
    expect((await sundayStore.state()).etag).to.equal('etag-sunday')
    expect((await youthStore.state()).etag).to.equal(null)
    await youthStore.apply(data('b'), 'etag-youth')
    expect((await sundayStore.state()).etag).to.equal('etag-sunday')
    expect((await youthStore.state()).etag).to.equal('etag-youth')
  })

  it('recovers older unqueued and library-queued imports once, respecting each team and its remote copy', async () => {
    const whole = new ChordlessDB('old', 'local', { library })
    await whole.init()
    try {
      const unscoped = new SpaceDataStore(whole)
      await whole.saveSetlist(makeSetlist({ id: 'unqueued', teamId: sunday.teamId }))
      await unscoped.probe()
      for (const id of ['existing', 'missing'])
        await whole.saveSetlist(makeSetlist({ id, teamId: sunday.teamId, name: 'Imported' }))
      await whole.saveSetlist(makeSetlist({ id: 'other', teamId: youth.teamId }))
      await sundayStore.apply(data('existing'), 'new')
      expect((await sundayStore.pending()).map(entry => entry.change.id).sort()).to.deep.equal([
        'missing',
        'unqueued',
      ])
      expect((await unscoped.pending()).map(entry => entry.change.id)).to.deep.equal(['other'])
      expect(must(await sunday.getSetlist('existing')).version).to.equal(1)
      expect(must(await sunday.getSetlist('existing')).name).not.to.equal('Imported')
      expect((await sundayStore.state()).importsChecked).to.equal(true)
      await youthStore.apply(data(), 'next')
      expect((await youthStore.pending()).map(entry => entry.change.id)).to.deep.equal(['other'])
    } finally {
      whole.db?.close()
    }
  })

  it('queues a shared song remap for every affected team', async () => {
    await sundayStore.apply(data(), null)
    await youthStore.apply(data(), null)
    for (const handle of [sunday, youth]) {
      await handle.saveSetlist(makeSetlist({ id: handle.spaceId }))
    }
    const changed = await sunday.updateLibrarySetlists(setlist => {
      setlist.name = 'Remapped'
      return true
    })
    expect(changed).to.equal(2)
    for (const [handle, store] of [
      [sunday, sundayStore],
      [youth, youthStore],
    ] as const) {
      expect((await handle.getSetlist(handle.spaceId))?.name).to.equal('Remapped')
      const [operation] = await store.pending()
      expect(operation.teamId).to.equal(handle.teamId)
      expect(operation.change.record).to.include({ name: 'Remapped' })
    }
  })

  it('replaces only its own team’s setlists, and marks what it writes', async () => {
    await sundayStore.apply(data('a', 'a2'), 'e1')
    await youthStore.apply(data('b'), 'e2')
    // (the Sunday team's setlist a2 is gone from the server, and a is still there)
    await sundayStore.apply(data('a'), 'e3')

    expect((await sunday.getAllSetlists()).map(s => s.id)).to.deep.equal(['a'])
    expect((await youth.getAllSetlists()).map(s => s.id)).to.deep.equal(['b'])
    expect(must(await sunday.getSetlist('a')).teamId).to.equal('team-sunday')
  })

  it('sends only its own team’s edits, and keeps the others for their own sync', async () => {
    await sundayStore.apply(data('a'), 'e1')
    await youthStore.apply(data('b'), 'e2')
    await sunday.updateSetlist('a', setlist => {
      setlist.name = 'Sunday edit'
    })
    await youth.updateSetlist('b', setlist => {
      setlist.name = 'Youth edit'
    })

    expect(
      (await sundayStore.pending()).map(entry => [entry.change.id, entry.teamId])
    ).to.deep.equal([['a', 'team-sunday']])
    expect(
      (await youthStore.pending()).map(entry => [entry.change.id, entry.teamId])
    ).to.deep.equal([['b', 'team-youth']])
    // (the other team's edit is not undone by this team's read: it is protected by its id as ever)
    await sundayStore.apply(data('a'), 'e4')
    expect(must(await youth.getSetlist('b')).name).to.equal('Youth edit')
  })

  it('forgets only its own team’s waiting edits when told it is not moved, and retries only its own', async () => {
    await sundayStore.apply(data('a'), 'e1')
    await youthStore.apply(data('b'), 'e2')
    await sunday.updateSetlist('a', setlist => {
      setlist.name = 'Sunday edit'
    })
    await youth.updateSetlist('b', setlist => {
      setlist.name = 'Youth edit'
    })

    const both = [...(await youthStore.pending()), ...(await sundayStore.pending())]
    await youthStore.retryRefused(both.map(entry => entry.id))
    await sundayStore.forgetServer()

    expect(await sundayStore.pending()).to.have.length(0)
    expect((await youthStore.pending()).map(entry => entry.change.id)).to.deep.equal(['b'])
  })

  it('is as it was for a whole database with no team', async () => {
    const own = new ChordlessDB(`own-${crypto.randomUUID().slice(0, 8)}`)
    await own.init()
    try {
      const store = new SpaceDataStore(own)
      await store.apply(data('x'), 'etag')
      expect((await store.state()).id).to.equal('state')
      expect(must(await own.getSetlist('x')).teamId).to.equal(undefined)
      const record = sharedRecord('setlist', must(await own.getSetlist('x'))) as SpaceRecord
      expect(record).to.not.equal(null)
    } finally {
      own.db?.close()
      await deleteDatabase(own.dbName)
    }
  })
})
