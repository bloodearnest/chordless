/**
 * A handle on a church's library that sees one team's setlists (db.ts, `LibraryScope`): two handles on one local IndexedDB
 * database, as the teams of a church are, and the same database with no scope, as the library is.
 */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { makeEntry, makeSetlist } from './builders.ts'
import { addSong } from './device-harness.ts'
import { must } from './must.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

describe('a handle on one team of a church’s library', () => {
  let library: string
  let all: ChordlessDB
  let sunday: ChordlessDB
  let youth: ChordlessDB

  beforeEach(async () => {
    library = `church-${crypto.randomUUID().slice(0, 8)}`
    all = new ChordlessDB('whole', 'local', { library })
    sunday = new ChordlessDB('sunday', 'local', { library, teamId: 'team-sunday' })
    youth = new ChordlessDB('youth', 'local', { library, teamId: 'team-youth' })
    for (const db of [all, sunday, youth]) await db.init()
  })

  afterEach(async () => {
    for (const db of [all, sunday, youth]) db.db?.close()
    await deleteDatabase(library)
  })

  it('opens the library’s database, not one named for the space', () => {
    expect(sunday.dbName).to.equal(library)
    expect(sunday.spaceId).to.equal('sunday')
    expect(sunday.teamId).to.equal('team-sunday')
  })

  it('marks what it saves with its team, and sees only its team’s setlists', async () => {
    await sunday.saveSetlist(makeSetlist({ id: 'a' }))
    await youth.saveSetlist(makeSetlist({ id: 'b' }))
    await youth.saveSetlistsBatch([makeSetlist({ id: 'c' }), makeSetlist({ id: 'd' })])

    expect((await sunday.getAllSetlists()).map(s => s.id)).to.deep.equal(['a'])
    expect((await youth.getAllSetlists()).map(s => s.id).sort()).to.deep.equal(['b', 'c', 'd'])
    const whole = await all.getAllSetlists()
    expect(whole.map(s => [s.id, s.teamId]).sort()).to.deep.equal([
      ['a', 'team-sunday'],
      ['b', 'team-youth'],
      ['c', 'team-youth'],
      ['d', 'team-youth'],
    ])
  })

  it('does not find, change or count in another team’s setlist', async () => {
    await addSong({ db: sunday }, { uuid: 'song', title: 'Song', content: '{title: Song}\n[G]x' })
    await sunday.saveSetlist(
      makeSetlist({ id: 'a', songs: [makeEntry({ songId: 'title-song', songUuid: 'song' })] })
    )

    expect(await youth.getSetlist('a')).to.equal(undefined)
    expect(await youth.getSetlist('a', { refreshMetadata: true })).to.equal(undefined)
    expect(must(await sunday.getSetlist('a')).id).to.equal('a')
    expect(
      await youth.updateSetlist('a', setlist => {
        setlist.name = 'Taken'
      })
    ).to.equal(undefined)
    expect(must(await all.getSetlist('a')).name).to.equal('')
    expect(await youth.getSongUsageFromSetlists('title-song')).to.deep.equal([])
    expect(
      (await sunday.getSongUsageFromSetlists('title-song')).map(use => use.setlistId)
    ).to.deep.equal(['a'])
    // (the songs are the library's: both teams have them)
    expect((await youth.getAllSongs()).map(s => s.uuid)).to.deep.equal(['song'])
  })

  it('keeps its team on a setlist it changes, and on the edit it queues', async () => {
    const tx = must(sunday.db).transaction(['space_data'], 'readwrite')
    tx.objectStore('space_data').put({
      id: 'team:team-sunday',
      enabled: true,
      etag: null,
      complete: true,
    })
    await new Promise(resolve => {
      tx.oncomplete = resolve
    })
    await sunday.saveSetlist(makeSetlist({ id: 'a' }))
    await sunday.updateSetlist('a', setlist => {
      setlist.name = 'Changed'
    })

    expect(must(await sunday.getSetlist('a')).teamId).to.equal('team-sunday')
    const request = must(sunday.db)
      .transaction(['space_outbox'])
      .objectStore('space_outbox')
      .getAll()
    const queued = await new Promise<{ teamId?: string }[]>(resolve => {
      request.onsuccess = () => resolve(request.result)
    })
    expect(queued.map(entry => entry.teamId)).to.deep.equal(['team-sunday'])
  })

  it('is the space’s own database when there is no scope', () => {
    const own = new ChordlessDB('space-1')
    expect(own.dbName).to.equal('space-1')
    expect(own.teamId).to.equal(undefined)
  })
})
