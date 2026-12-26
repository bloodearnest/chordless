/** Reading a song that has arrived to be imported (read-import.ts), which writes nothing, and saving it (save-import.ts) */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { chartTextOf, type IncomingSong, readSong } from '../src/js/read-import.ts'
import { saveDuplicate, saveNew } from '../src/js/save-import.ts'
import { LEAD_SHEET_SOURCE, SONGSELECT } from '../src/js/song-source.ts'
import { createSong } from '../src/js/song-utils.ts'
import { must } from './must.ts'
import { bar, melodyOf, note } from './score-build.ts'
import { chart, staging } from './song-import-helpers.ts'
import { deleteDatabase } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

/** A lead sheet in C, of the words of `chart` */
const sheet = melodyOf('T', [bar([note('C', 4, { syllables: ['Hello'] })])])

describe('reading an import, then saving it', () => {
  let db: ChordlessDB
  let writes: string[]
  const { transaction } = IDBDatabase.prototype

  beforeEach(async () => {
    db = new ChordlessDB(`test-read-import-${crypto.randomUUID()}`)
    await db.init()
    writes = []
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      if (mode === 'readwrite') writes.push([stores].flat().join(' '))
      return transaction.call(this, stores, mode, options)
    }
  })

  afterEach(async () => {
    IDBDatabase.prototype.transaction = transaction
    db.db?.close()
    await deleteDatabase(db.dbName)
  })

  const stage = (pdf: ArrayBuffer) => staging({ read: async () => sheet })(undefined, pdf, '')
  const read = (song: IncomingSong) => readSong(song, db, stage)

  it('writes nothing to the library until it is saved', async () => {
    const song = {
      chordproText: chart('New Song'),
      leadSheet: new ArrayBuffer(8),
      source: SONGSELECT,
    }
    const found = await read(song)
    expect(writes).to.deep.equal([])
    expect(await db.getAllSongs()).to.deep.equal([])
    expect(found).to.include({ title: 'New Song', origin: SONGSELECT, outcome: 'read' })
    expect(found.existing).to.equal(undefined)
    expect(found.stageId).to.match(/^stage-/)

    const saved = must(await saveNew(db, found, 'Jo'))
    expect(writes).to.not.deep.equal([])
    expect(saved.made).to.have.length(2) // (the lead sheet's version, and the ChordPro's)
    expect(await db.getAllSongs()).to.have.length(2)
  })

  it('says what the library has, and leaves it as it is until a choice is made', async () => {
    await saveNew(db, await read({ chordproText: chart('Known') }), undefined)
    const [before] = await db.getAllSongs()
    writes.length = 0

    const found = await read({ chordproText: chart('Known', '[C]Other words') })
    expect(found.existing?.comparison.verdict).to.equal('different-words')
    expect(found.existing?.text).to.contain('[C]Hello')
    // (what to do with it is the person's to say)
    expect(await saveNew(db, found, undefined)).to.equal(null)
    expect(writes).to.deep.equal([])
    expect(await db.getAllSongs()).to.deep.equal([before])

    const { song, chart: mine, text: existingText, comparison } = must(found.existing)
    const item = { song, chart: mine, chordproText: found.chordproText, existingText, comparison }
    const saved = await saveDuplicate(db, item, 'as-variant')
    expect(saved.song.uuid).to.not.equal(song.uuid)
    expect(await db.getAllSongs()).to.have.length(2)
  })

  it('leaves a song that has only its lead sheet’s version alone, when the chart is not imported', async () => {
    const only = await createSong(
      chart('Only a sheet', '[C]From the sheet'),
      { importSource: LEAD_SHEET_SOURCE },
      db
    )
    const found = await read({ chordproText: chart('Only a sheet'), leadSheet: new ArrayBuffer(8) })
    const { song, chart: mine, text: existingText, comparison } = must(found.existing)
    writes.length = 0
    const saved = await saveDuplicate(
      db,
      {
        song,
        chart: mine,
        chordproText: found.chordproText,
        existingText,
        comparison,
        sheetScore: found.sheet,
        notes: found.notes,
      },
      'use-existing'
    )
    expect(saved.chart.uuid).to.equal(only.uuid)
    expect(saved.sheet).to.equal(undefined)
    expect(writes).to.deep.equal([])
  })

  it('has no chart for a song that came with none', () => {
    expect(chartTextOf({ name: 'empty.cho' })).to.equal('')
  })
})
