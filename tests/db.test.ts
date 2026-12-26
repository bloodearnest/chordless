import { expect } from '@open-wc/testing'
import { deleteDatabase, suppressConsoleLogs, uniqueName } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

import { ChordlessDB, createSetlist, determineSetlistType, parseTempo } from '../src/js/db.ts'
import { transactionDone, transactionError } from '../src/js/utils/idb.ts'
import { makeSong } from './builders.ts'
import { must } from './must.ts'

describe('ChordlessDB', () => {
  let db

  afterEach(async () => {
    if (db?.dbName) {
      await deleteDatabase(db.dbName)
      db = null
    }
  })

  it('records who made a setlist, apart from its leader, only when it is known', () => {
    const made = createSetlist({ leaderId: 'leader-1', createdBy: 'me@example.com' })
    expect(made.createdBy).to.equal('me@example.com')
    expect(made.leaderId).to.equal('leader-1')
    expect('createdBy' in createSetlist({ leaderId: 'leader-1' })).to.equal(false)
  })

  it('creates a setlist led by a name in words, never beside a person', () => {
    const named = createSetlist({ leaderId: '', leaderName: ' Visiting Vic ' })
    expect(named.leaderName).to.equal('Visiting Vic')
    expect('leaderId' in named).to.equal(false)
    const both = createSetlist({ leaderId: 'leader-1', leaderName: 'Visiting Vic' })
    expect(both.leaderId).to.equal('leader-1')
    expect('leaderName' in both).to.equal(false)
    expect('leaderName' in createSetlist({ leaderName: '  ' })).to.equal(false)
  })

  it('saves and retrieves setlist', async () => {
    const spaceName = `TEST-${uniqueName()}`
    db = new ChordlessDB(spaceName)
    await db.init()

    const setlist = createSetlist({
      date: '2024-09-01',
      time: '09:30',
      type: 'Church Service',
      name: 'Morning Service',
      leaderId: 'alice',
    })

    setlist.songs.push({
      order: 0,
      songId: 'song-1',
      songUuid: 'uuid-1',
      key: null,
      tempo: null,
      notes: '',
    })

    await db.saveSetlist(setlist)

    const loaded = await db.getSetlist(setlist.id)
    expect(loaded.name).to.equal('Morning Service')
    expect(loaded.leaderId).to.equal('alice')
    expect(loaded.songs).to.have.lengthOf(1)
  })
})

describe('ChordlessDB saving a setlist', () => {
  it('copies the title and CCLI number of each song into its entries, so the setlist reads without the songs', async () => {
    const db = new ChordlessDB(`test-entries-${uniqueName()}`)
    await db.init()
    try {
      const song = await db.saveSong(
        makeSong({ uuid: 'song-1', id: 'title-real', title: 'Real Title', ccliNumber: '123' })
      )
      const setlist = createSetlist({ date: '2026-12-01' })
      setlist.songs.push({
        order: 0,
        songId: song.id,
        songUuid: song.uuid,
        key: null,
        tempo: null,
        notes: '',
        title: 'Stale',
        ccli: null,
      })
      await db.saveSetlist(setlist)
      const [entry] = must(await db.getSetlist(setlist.id)).songs
      expect(entry.title).to.equal('Real Title')
      expect(entry.ccli).to.equal('123')
    } finally {
      db.db?.close()
      await deleteDatabase(db.dbName)
    }
  })
})

describe('ChordlessDB when another window upgrades the database', () => {
  it('lets go of the database, so the upgrade is not left waiting', async () => {
    const name = `TEST-${uniqueName()}`
    const db = new ChordlessDB(name)
    await db.init()

    const upgraded = await new Promise<IDBDatabase | 'blocked'>((resolve, reject) => {
      const request = indexedDB.open(name, 99)
      request.onblocked = () => resolve('blocked')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })

    expect(upgraded).to.not.equal('blocked')
    ;(upgraded as IDBDatabase).close()
    indexedDB.deleteDatabase(name)
  })
})

describe('ChordlessDB stores tempos as numbers', () => {
  let db

  afterEach(async () => {
    db.db.close()
    await deleteDatabase(db.dbName)
  })

  it('whatever its save methods are given, and returns what it stored', async () => {
    db = new ChordlessDB(`TEST-${uniqueName()}`)
    await db.init()

    const saved = await db.saveSong(
      makeSong({ uuid: 'a', id: 'a', tempo: '72', originalTempo: '150 (1/8)' })
    )
    expect([saved.tempo, saved.originalTempo]).to.deep.equal([72, 150])
    expect((await db.getSong('a')).tempo).to.equal(72)
    await db.saveSongsBatch([makeSong({ uuid: 'b', id: 'b', tempo: '96', originalTempo: null })])
    expect((await db.getSong('b')).tempo).to.equal(96)
    expect((await db.getSong('b')).originalTempo).to.equal(null)

    const entries = tempo => [{ order: 0, songId: 'a', songUuid: 'a', key: 'G', tempo }]
    const setlist = await db.saveSetlist({ id: 's1', songs: entries('80') })
    expect(setlist.songs[0].tempo).to.equal(80)
    expect((await db.getSetlist('s1')).songs[0].tempo).to.equal(80)
    await db.saveSetlistsBatch([
      { id: 's2', songs: entries('120 bpm') },
      { id: 's3', songs: entries(null) },
    ])
    expect((await db.getSetlist('s2')).songs[0].tempo).to.equal(120)
    expect((await db.getSetlist('s3')).songs[0].tempo).to.equal(null)
  })
})

describe('transactionError', () => {
  it("is the failed request's error, not the transaction's null", async () => {
    const name = `idb-test-${crypto.randomUUID()}`
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(name, 1)
      open.onupgradeneeded = () => {
        open.result.createObjectStore('things', { keyPath: 'id' }).createIndex('name', 'name', {
          unique: true,
        })
      }
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })

    const tx = db.transaction('things', 'readwrite')
    tx.objectStore('things').put({ id: 1, name: 'same' })
    tx.objectStore('things').put({ id: 2, name: 'same' })
    const error = await new Promise<unknown>(resolve => {
      tx.onerror = event => resolve(transactionError(event, tx))
    })

    db.close()
    indexedDB.deleteDatabase(name)
    expect(error).to.be.instanceOf(DOMException)
    expect((error as DOMException).name).to.equal('ConstraintError')
  })
})

describe('ChordlessDB usage aggregation', () => {
  let db

  afterEach(async () => {
    if (db?.dbName) {
      await deleteDatabase(db.dbName)
      db = null
    }
  })

  it('aggregates song appearances across setlists', async () => {
    const spaceName = `TEST-${uniqueName()}`
    db = new ChordlessDB(spaceName)
    await db.init()

    const setlists = [
      {
        id: crypto.randomUUID(),
        date: '2024-01-01',
        name: 'New Year',
        leaderId: 'leader-a',
        songs: [
          { order: 0, songId: 'song-1', songUuid: 'uuid-1', key: 'C', tempo: null, notes: '' },
          { order: 1, songId: 'song-2', songUuid: 'uuid-2', key: 'G', tempo: null, notes: '' },
        ],
        createdDate: new Date().toISOString(),
        modifiedDate: new Date().toISOString(),
      },
      {
        id: crypto.randomUUID(),
        date: '2024-02-01',
        name: 'February',
        leaderId: 'leader-b',
        songs: [
          { order: 0, songId: 'song-1', songUuid: 'uuid-1', key: 'D', tempo: null, notes: '' },
        ],
        createdDate: new Date().toISOString(),
        modifiedDate: new Date().toISOString(),
      },
    ]

    for (const setlist of setlists) {
      await db.saveSetlist(setlist)
    }
    const now = new Date().toISOString()
    await db.savePeople([
      { id: 'leader-a', name: 'Leader A', emails: [], modifiedDate: now },
      { id: 'leader-b', name: 'Leader B', emails: [], modifiedDate: now },
    ])

    const usage = await db.getSongUsageFromSetlists('song-1')
    expect(usage).to.have.lengthOf(2)
    expect(usage[0].leader).to.equal('Leader B') // sorted by date desc
    expect(usage[1].leader).to.equal('Leader A')
  })
})

describe('transactionDone', () => {
  const open = (name: string) =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('things', { keyPath: 'id' }).createIndex('name', 'name', {
          unique: true,
        })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })

  it('resolves with what it is given once the transaction has committed', async () => {
    const name = `idb-test-${crypto.randomUUID()}`
    const db = await open(name)
    const tx = db.transaction('things', 'readwrite')
    tx.objectStore('things').put({ id: 1, name: 'one' })
    expect(await transactionDone(tx, 'kept')).to.equal('kept')
    const again = db.transaction('things', 'readwrite')
    again.objectStore('things').put({ id: 2, name: 'two' })
    expect(await transactionDone(again)).to.equal(undefined)
    db.close()
    await deleteDatabase(name)
  })

  it('rejects with why the transaction failed', async () => {
    const name = `idb-test-${crypto.randomUUID()}`
    const db = await open(name)
    const tx = db.transaction('things', 'readwrite')
    tx.objectStore('things').put({ id: 1, name: 'same' })
    tx.objectStore('things').put({ id: 2, name: 'same' })
    let error: unknown
    try {
      await transactionDone(tx)
    } catch (caught) {
      error = caught
    }
    db.close()
    await deleteDatabase(name)
    expect((error as DOMException).name).to.equal('ConstraintError')
  })
})

describe('ChordlessDB opening', () => {
  it('fails when the database is newer than the code, which cannot downgrade it', async () => {
    const name = `TEST-${uniqueName()}`
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name, 99)
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
      request.onerror = () => reject(request.error)
    })
    let name_ = ''
    try {
      await new ChordlessDB(name).init()
    } catch (error) {
      name_ = (error as Error).name
    }
    await deleteDatabase(name)
    expect(name_).to.equal('DatabaseNewerError')
  })

  it('needs a space, and to be opened before it is used', async () => {
    expect(() => new ChordlessDB('')).to.throw('spaceId is required')
    let message = ''
    try {
      await new ChordlessDB('never-opened').getSetlist('x')
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).to.contain('not initialised')
  })
})

describe('ChordlessDB storing what IndexedDB cannot', () => {
  let db: ChordlessDB
  afterEach(async () => {
    db.db?.close()
    await deleteDatabase(db.dbName)
  })

  it('stores dates as text, and leaves out functions, promises and symbols', async () => {
    db = new ChordlessDB(`TEST-${uniqueName()}`)
    await db.init()
    const setlist = {
      ...createSetlist({ date: '2026-10-11' }),
      id: 'odd',
      extras: {
        when: new Date('2026-10-11T10:00:00Z'),
        later: Promise.resolve(1),
        run: () => 1,
        mark: Symbol('s'),
        big: 10n,
        list: [new Date('2026-01-01T00:00:00Z'), { fine: true }, () => 1],
        nothing: undefined,
        zero: null,
      },
    }
    await db.saveSetlist(setlist as never)
    const stored = must(await db.getSetlist('odd')) as unknown as {
      extras: Record<string, unknown>
    }
    expect(stored.extras).to.deep.equal({
      when: '2026-10-11T10:00:00.000Z',
      later: null,
      big: '10',
      list: ['2026-01-01T00:00:00.000Z', { fine: true }, undefined],
      zero: null,
    })
  })
})

describe('parseTempo', () => {
  it('takes the beats per minute, with a quarter note unless it says otherwise', () => {
    expect(parseTempo(null)).to.deep.equal({ bpm: null, note: '1/4' })
    expect(parseTempo('')).to.deep.equal({ bpm: null, note: '1/4' })
    expect(parseTempo(150)).to.deep.equal({ bpm: 150, note: '1/4' })
    expect(parseTempo('61 bpm')).to.deep.equal({ bpm: 61, note: '1/4' })
    expect(parseTempo('fast')).to.deep.equal({ bpm: null, note: '1/4' })
  })

  it('reads the note it is counted in, as a fraction or in words', () => {
    expect(parseTempo('150 (1/8)').note).to.equal('1/8')
    expect(parseTempo('150 (8th note)').note).to.equal('1/8')
    expect(parseTempo('150 (Eighth)').note).to.equal('1/8')
    expect(parseTempo('90 (16th)').note).to.equal('1/16')
    expect(parseTempo('90 (sixteenth notes)').note).to.equal('1/16')
    expect(parseTempo('60 (half note)').note).to.equal('1/2')
    expect(parseTempo('30 (whole note)').note).to.equal('1/1')
    expect(parseTempo('120 (swung)').note).to.equal('1/4')
  })
})

describe('determineSetlistType', () => {
  it('goes by the day of the week', () => {
    expect(determineSetlistType('2026-12-27', '')).to.equal('Church Service')
    expect(determineSetlistType('2026-12-30', '')).to.equal('Prayer Meeting')
    expect(determineSetlistType('2027-01-01', '')).to.equal('Event')
  })
})
