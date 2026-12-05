import { expect } from '@open-wc/testing'
import type { SongRecord, SpaceOutboxRecord } from '../src/js/data-types.ts'
import { ChordlessDB } from '../src/js/db.ts'
import { ulid } from '../src/js/ulid.ts'
import { requestResult, transactionDone } from '../src/js/utils/idb.ts'
import { makeEntry, makeLocalState, makeSetlist, makeSong } from './builders.ts'
import { must } from './must.ts'
import { oldDatabase, SCHEMA_V15 } from './old-database.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, afterEach } = window
let db: ChordlessDB

afterEach(async () => {
  if (!db) return
  db.db?.close()
  await deleteDatabase(db.dbName)
})

async function open(): Promise<ChordlessDB> {
  db = new ChordlessDB(`test-space-data-${crypto.randomUUID()}`)
  await db.init()
  return db
}

describe('device space data', () => {
  it('applies a central bundle and optional MusicXML in one local transaction', async () => {
    await open()
    const song = makeSong({ uuid: 'library-song', chordproFileId: 'old-chart' }) as SongRecord
    const oldChart = {
      id: song.chordproFileId,
      content: '{title: Old}\n[C]Old',
      contentHash: 'old',
    }
    await db.saveChordPro(oldChart)
    await db.saveSong(song)
    await db.saveScore({
      uuid: song.uuid,
      xml: '<score-partwise/>',
      key: 'G',
      createdDate: song.importDate,
      modifiedDate: song.modifiedDate,
      contentHash: 'score',
    })

    const updated = { ...song, chordproFileId: 'new-chart', version: 2, libraryHash: 'bundle' }
    const chart = {
      id: updated.chordproFileId,
      content: '{title: New}\n[D]New',
      contentHash: 'chart',
    }
    await db.saveLibraryBundle(updated, chart, {
      uuid: song.uuid,
      xml: '<score-partwise><part-list/></score-partwise>',
      key: 'D',
      createdDate: song.importDate,
      modifiedDate: song.modifiedDate,
      contentHash: 'new-score',
    })
    expect(await db.getChordPro(oldChart.id)).to.equal(undefined)
    expect(await db.getChordPro(chart.id)).to.deep.equal(chart)
    expect(await db.getSong(song.uuid)).to.include({ version: 2, libraryHash: 'bundle' })
    expect(await db.getSongIndex(song.uuid)).to.include({ version: 2, title: song.title })
    expect(await db.getScore(song.uuid)).to.include({
      xml: '<score-partwise><part-list/></score-partwise>',
    })

    await db.saveLibraryBundle({ ...updated, version: 3 }, chart, null)
    expect(await db.getScore(song.uuid)).to.equal(undefined)
    await db.saveLibraryBundle(updated, { ...chart, id: 'wrong-chart' }, null).then(
      () => expect.fail('a chart with a different id should be rejected'),
      error => expect(error.message).to.contain('chordproFileId')
    )
  })

  it('rejects a downloaded bundle if its local chart, score or song changed before the write', async () => {
    await open()
    const song = await db.saveSong(makeSong({ uuid: 'song', chordproFileId: 'chart' }))
    const chart = { id: 'chart', content: 'first', contentHash: 'hash' }
    const pulled = { ...song, version: 2 }
    await db.saveChordPro(chart)
    const score = {
      uuid: song.uuid,
      xml: 'edited',
      key: null,
      createdDate: song.importDate,
      modifiedDate: song.modifiedDate,
      contentHash: 'edited',
    }
    await db.saveScore(score)
    for (const expected of [
      { song, chart },
      { song, chart: { ...chart, content: 'older' }, score },
      { song: { ...song, key: 'older' }, chart, score },
      {},
    ]) {
      expect(await db.saveLibraryBundle(pulled, chart, null, expected)).to.equal(false)
      expect(await db.getScore(song.uuid)).to.deep.equal(score)
    }
    expect(await db.saveLibraryBundle(pulled, chart, null, { song, chart, score })).to.equal(true)
    expect(await db.getScore(song.uuid)).to.equal(undefined)
    const newChart = { ...chart, id: 'downloaded-chart' }
    expect(
      await db.saveLibraryBundle(
        { ...pulled, uuid: 'downloaded', chordproFileId: newChart.id },
        newChart,
        null,
        {}
      )
    ).to.equal(true)
  })

  it('upgrades existing metadata without losing charts, identities or local state', async () => {
    const song = makeSong({ ccliNumber: '123' })
    const setlist = makeSetlist({ songs: [makeEntry({ key: 'D', tempo: 90, notes: 'Twice' })] })
    const local = makeLocalState(setlist.id)
    const chart = {
      id: song.chordproFileId,
      content: '{title: Song}\n{ccli_license: 456}\n[C]Words',
    }
    const name = await oldDatabase(15, SCHEMA_V15, {
      songs: [song],
      setlists: [setlist],
      chordpro: [chart],
      setlist_local: [local],
      people: [{ id: 'person', name: 'Leader', emails: [], modifiedDate: song.modifiedDate }],
    })
    db = new ChordlessDB(name)
    await db.init()
    expect(await db.getSong(song.uuid)).to.deep.equal({ ...song, version: null })
    expect(await db.getChordPro(chart.id)).to.deep.equal(chart)
    expect(await db.getLocalState(setlist.id)).to.deep.equal(local)
    expect((await db.getAllPeople())[0].version).to.equal(null)
    expect(must(await db.getSetlist(setlist.id)).songs).to.deep.equal([
      { ...setlist.songs[0], title: 'Song', ccli: '123' },
    ])
    const indexed = must(await db.getSongIndex(song.uuid))
    expect(indexed.licence).to.equal('456')
    expect(indexed.version).to.equal(null)
    expect(indexed).not.to.have.property('copyright')
    expect(indexed).not.to.have.property('chordproFileId')
  })

  it('seeds no outbox edits during upgrade and preserves labels for songs already missing', async () => {
    const entry = makeEntry({ title: 'Missing song', ccli: '789' })
    db = new ChordlessDB(
      await oldDatabase(15, SCHEMA_V15, {
        setlists: [makeSetlist({ songs: [entry] })],
      })
    )
    await db.init()
    expect(must(await db.getSetlist('setlist-1')).songs).to.deep.equal([entry])
    const tx = must(db.db).transaction('space_outbox')
    expect(await requestResult(tx.objectStore('space_outbox').count())).to.equal(0)
  })

  it('keeps the index readable independently of a chart and preserves its D1 revision', async () => {
    await open()
    const song = await db.saveSong(makeSong())
    const indexed = must(await db.getSongIndex(song.uuid))
    const tx = must(db.db).transaction('song_index', 'readwrite')
    tx.objectStore('song_index').put({ ...indexed, version: 7, licence: '123' })
    await transactionDone(tx)
    await db.updateSong(song.uuid, song => {
      song.title = 'Changed'
    })
    expect(await db.getChordPro(song.chordproFileId)).to.equal(undefined)
    expect(must(await db.getSongIndex(song.uuid))).to.include({
      title: 'Changed',
      version: 7,
      licence: '123',
    })
  })

  it('fills and refreshes entry labels, keeping keys, tempos, notes and missing-song labels', async () => {
    await open()
    await db.saveSong(makeSong({ ccliNumber: '123' }))
    const missing = makeEntry({
      songId: 'title-absent',
      songUuid: 'missing',
      title: 'Absent',
      ccli: '456',
    })
    const saved = await db.saveSetlist(
      makeSetlist({ songs: [makeEntry({ key: 'E', tempo: 120, notes: 'Repeat' }), missing] })
    )
    expect(saved.songs[0]).to.include({ title: 'Song', ccli: '123' })
    await db.updateSong('song-uuid', song => {
      song.title = 'New title'
      song.ccliNumber = null
    })
    const refreshed = must(await db.refreshSetlistMetadata(saved.id))
    expect(refreshed.songs[0]).to.include({
      title: 'New title',
      ccli: null,
      key: 'E',
      tempo: 120,
      notes: 'Repeat',
    })
    expect(refreshed.songs[1]).to.deep.equal(missing)
    expect(await db.refreshSetlistMetadata('absent')).to.equal(undefined)
  })

  it('refreshes old entries and missing variants from the default, without changing their references', async () => {
    await open()
    await db.saveSongsBatch([
      makeSong({ uuid: 'variant', isDefault: false, title: 'Other arrangement' }),
      makeSong({ uuid: 'default', title: 'Default arrangement', ccliNumber: '123' }),
    ])
    const entry = makeEntry({ songUuid: 'removed-variant' })
    const saved = await db.saveSetlist(makeSetlist({ songs: [entry] }))
    expect(saved.songs[0]).to.include({
      title: 'Default arrangement',
      ccli: '123',
      songUuid: 'removed-variant',
    })
    expect(must(await db.getSetlist(saved.id, { refreshMetadata: true })).songs).to.deep.equal(
      saved.songs
    )
  })

  it('names an entry that has only the song id by its default variant, which the server needs', async () => {
    await open()
    await db.saveSongsBatch([
      makeSong({ uuid: 'variant', isDefault: false }),
      makeSong({ uuid: 'default', title: 'Default arrangement' }),
    ])
    const saved = await db.saveSetlist(
      makeSetlist({
        songs: [
          makeEntry({ songUuid: undefined }),
          makeEntry({ songId: 'title-absent', songUuid: undefined, title: 'Absent' }),
        ],
      })
    )
    expect(saved.songs[0]).to.include({ songUuid: 'default', title: 'Default arrangement' })
    expect(saved.songs[1].songUuid).to.equal(undefined)
  })

  it('stores ordered outbox changes with their merge base, and clears new stores on a full reset', async () => {
    await open()
    const first: SpaceOutboxRecord = {
      id: ulid(),
      change: { kind: 'song', op: 'delete', id: 'song', baseVersion: 3 },
      base: { title: 'Before', version: 3 },
    }
    const second: SpaceOutboxRecord = { ...first, id: ulid() }
    const tx = must(db.db).transaction(['space_outbox', 'pad_sets'], 'readwrite')
    tx.objectStore('space_outbox').put(second)
    tx.objectStore('space_outbox').put(first)
    tx.objectStore('pad_sets').put({ padSetId: 'pad-set', name: 'Pads', version: null })
    await transactionDone(tx)
    const read = must(db.db).transaction('space_outbox')
    expect(await requestResult(read.objectStore('space_outbox').getAll())).to.deep.equal([
      first,
      second,
    ])
    await db.saveSong(makeSong())
    await db.clearAll()
    for (const name of ['space_outbox', 'pad_sets', 'song_index']) {
      const read = must(db.db).transaction(name)
      expect(await requestResult(read.objectStore(name).count())).to.equal(0)
    }
  })
})
