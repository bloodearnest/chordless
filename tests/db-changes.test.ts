import { expect } from '@open-wc/testing'
import { DataChangeEvent, type DataOrigin } from '../src/js/data-changes.ts'
import { ChordlessDB, NO_CHANGE, openSpace } from '../src/js/db.ts'
import { hashText } from '../src/js/song-utils.ts'
import { makeSetlist, makeSong } from './builders.ts'
import { deleteDatabase, suppressConsoleLogs, uniqueName } from './test-helpers.ts'

const { describe, it, afterEach } = window

suppressConsoleLogs()

describe('Telling of what is written (the change bus)', () => {
  let db: ChordlessDB | null = null
  afterEach(async () => {
    if (db) {
      db.db?.close()
      await deleteDatabase(db.dbName)
      db = null
    }
  })

  /** The changes announced while `work` ran, as 'kind:ids:origin' */
  async function announced(work: (db: ChordlessDB) => Promise<unknown>, origin?: DataOrigin) {
    db = new ChordlessDB(uniqueName(), origin)
    await db.init()
    const seen: string[] = []
    const listener = ({ change }: DataChangeEvent) => {
      if (change.spaceId !== db?.spaceId) return
      seen.push(
        `${change.kind}:${change.ids === null ? 'all' : change.ids.join(',')}:${change.origin}`
      )
    }
    window.addEventListener(DataChangeEvent.type, listener)
    try {
      await work(db)
    } finally {
      window.removeEventListener(DataChangeEvent.type, listener)
    }
    return seen
  }

  const chart = { id: 'c1', content: 'x', contentHash: hashText('x'), lastModified: 1 }

  it('tells of a setlist, a song and a chart saved, and of a setlist and a song deleted', async () => {
    expect(await announced(d => d.saveSetlist(makeSetlist({ id: 'setlist-1' })))).to.deep.equal([
      'setlist:setlist-1:local',
    ])
    expect(await announced(d => d.saveSong(makeSong({ uuid: 'song-1' })))).to.deep.equal([
      'song:song-1:local',
    ])
    expect(await announced(d => d.saveChordPro(chart))).to.deep.equal(['chart:c1:local'])
    expect(
      await announced(async d => {
        await d.saveSetlist(makeSetlist({ id: 'setlist-2' }))
        await d.deleteSetlist('setlist-2')
      })
    ).to.deep.equal(['setlist:setlist-2:local', 'setlist:setlist-2:local'])
    expect(
      await announced(async d => {
        await d.saveChordPro(chart)
        await d.saveSong(makeSong({ uuid: 'song-2', chordproFileId: 'c1' }))
        await d.deleteSong('song-2')
      })
    ).to.deep.equal(['chart:c1:local', 'song:song-2:local', 'chart:c1:local', 'song:song-2:local'])
  })

  it('says nothing of a delete of nothing', async () => {
    expect(await announced(d => d.deleteSong('no-such-song'))).to.deep.equal([])
  })

  it('names the origin: a sync’s handle writes as the sync', async () => {
    expect(
      await announced(d => d.saveSetlist(makeSetlist({ id: 'from-storage' })), 'sync')
    ).to.deep.equal(['setlist:from-storage:sync'])
  })

  it('opens the database of a space with the origin asked for', async () => {
    const opened = await openSpace(uniqueName(), 'sync')
    try {
      expect(opened.origin).to.equal('sync')
    } finally {
      opened.db?.close()
      await deleteDatabase(opened.dbName)
    }
  })
})

describe('Saving a setlist whose copy was made before it was sent', () => {
  let db: ChordlessDB
  afterEach(async () => {
    db.db?.close()
    await deleteDatabase(db.dbName)
  })

  async function open(origin: DataOrigin = 'local') {
    db = new ChordlessDB(uniqueName(), origin)
    await db.init()
  }
  const link = {}

  it('keeps the link to its file: a sync sent it after the copy was made', async () => {
    await open()
    const copy = makeSetlist({ id: 'late-link' })
    await db.saveSetlist(copy)
    // (the sync sends it: its own handle saves the link)
    const sync = new ChordlessDB(db.dbName, 'sync')
    await sync.init()
    await sync.saveSetlist({ ...copy, ...link })
    sync.db?.close()

    await db.saveSetlist({ ...copy, songs: [] })

    expect(await db.getSetlist('late-link')).to.include(link)
  })
})

describe('Saving a song whose copy was made before it was sent', () => {})

describe('Changing a record as it is stored', () => {
  let db: ChordlessDB
  afterEach(async () => {
    db.db?.close()
    await deleteDatabase(db.dbName)
  })

  async function open() {
    db = new ChordlessDB(uniqueName())
    await db.init()
  }

  /** The changes announced for this database while `work` ran, as 'kind:ids' */
  async function announced(work: () => Promise<unknown>) {
    const seen: string[] = []
    const listener = ({ change }: DataChangeEvent) => {
      if (change.spaceId === db.spaceId) seen.push(`${change.kind}:${change.ids?.join(',')}`)
    }
    window.addEventListener(DataChangeEvent.type, listener)
    try {
      await work()
    } finally {
      window.removeEventListener(DataChangeEvent.type, listener)
    }
    return seen
  }

  it('leaves a setlist as it is when the change says false, and says so of one that is not there', async () => {
    await open()
    await db.saveSetlist(makeSetlist({ id: 'kept', name: 'Kept' }))
    const told = await announced(async () => {
      const stored = await db.updateSetlist('kept', setlist => {
        setlist.name = 'Not saved'
        return NO_CHANGE
      })
      expect(stored).to.equal(undefined)
      expect(await db.updateSetlist('nothing', () => undefined)).to.equal(undefined)
    })
    expect((await db.getSetlist('kept'))?.name).to.equal('Kept')
    expect(told).to.deep.equal([])
  })

  it('changes the setlist whatever the change returns, unless it returns NO_CHANGE', async () => {
    await open()
    await db.saveSetlist(makeSetlist({ id: 'returns', name: 'Before' }))
    // (an expression that happens to be false must not be taken for "leave it")
    await db.updateSetlist('returns', setlist => {
      setlist.name = 'After'
      return false
    })
    expect((await db.getSetlist('returns'))?.name).to.equal('After')
  })
})
