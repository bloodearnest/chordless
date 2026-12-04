import { expect } from '@open-wc/testing'
import { DataChangeEvent } from '../src/js/data-changes.ts'
import { ChordlessDB } from '../src/js/db.ts'
import type { Score } from '../src/js/score.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { scoreRecord } from '../src/js/score-record.ts'
import { oldDatabase, SCHEMA_V14 } from './old-database.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

const melody: Score = {
  title: 'T',
  notice: [],
  measures: [
    {
      number: 1,
      voices: [[]],
      chords: [],
      section: null,
      barline: 'single',
      directions: [],
      repeatStart: false,
      ending: null,
      length: 4,
      full: true,
      fifths: 0,
      beats: 4,
      beatType: 4,
      tempo: null,
    },
  ],
}

const xml = writeMusicXml(melody)
const xmlOfT2 = writeMusicXml({ ...melody, title: 'T2' })

describe('the melodies store', () => {
  let db: ChordlessDB
  const heard: DataChangeEvent[] = []
  const listener = (event: Event) => heard.push(event as DataChangeEvent)

  beforeEach(async () => {
    db = new ChordlessDB(`test-melodies-${crypto.randomUUID()}`)
    await db.init()
    heard.length = 0
    window.addEventListener(DataChangeEvent.type, listener)
  })
  afterEach(async () => {
    window.removeEventListener(DataChangeEvent.type, listener)
    db.db?.close()
    await deleteDatabase(db.dbName)
  })

  it('keeps a melody by its song, and says so when it is written or deleted', async () => {
    await db.saveScore(scoreRecord('song-1', xml, 'G'))
    expect((await db.getScore('song-1'))?.key).to.equal('G')
    expect(await db.getAllScores()).to.have.length(1)
    expect((await db.getScore('song-1'))?.contentHash).to.be.a('string')
    await db.deleteScore('song-1')
    expect(await db.getScore('song-1')).to.equal(undefined)
    expect(heard.filter(e => e.change.kind === 'score').map(e => e.change.ids)).to.deep.equal([
      ['song-1'],
      ['song-1'],
    ])
    // (deleting what is not there says nothing)
    heard.length = 0
    await db.deleteScore('nothing')
    expect(heard).to.have.length(0)
  })

  it('makes a melody with its first and last time of writing, and a hash that follows its score', async () => {
    const first = scoreRecord('song-1', xml, null)
    const again = scoreRecord('song-1', xmlOfT2, 'D', first)
    expect(again.createdDate).to.equal(first.createdDate)
    expect(again.key).to.equal('D')
    expect(again.contentHash).to.equal(scoreRecord('x', xmlOfT2, null).contentHash)
    expect(again.contentHash).to.not.equal(first.contentHash)
  })

  async function upgraded<T>(name: string, then: (db: ChordlessDB) => Promise<T>): Promise<T> {
    const db = new ChordlessDB(name)
    await db.init()
    try {
      return await then(db)
    } finally {
      db.db?.close()
      await deleteDatabase(name)
    }
  }

  it('moves the melodies of version 14 to the scores store, and marks those with a file as having an old one', async () => {
    const synced = { ...scoreRecord('song-1', xml, 'G'), fileRef: 'file-1', syncedContentHash: 'h' }
    const local = scoreRecord('song-2', xml, null)
    const name = await oldDatabase(14, SCHEMA_V14, { melodies: [synced, local] })
    await upgraded(name, async db => {
      const all = await db.getAllScores()
      expect(all.map(record => record.uuid).sort()).to.deep.equal(['song-1', 'song-2'])
      expect(await db.getScore('song-1')).to.deep.equal({ ...synced, legacyFile: true })
      // (one never sent has no file to rename)
      expect(await db.getScore('song-2')).to.deep.equal(local)
      expect(db.db?.objectStoreNames.contains('melodies')).to.equal(false)
    })
  })
})
