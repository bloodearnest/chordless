/** Reading a song that has arrived to be imported (read-import.ts), which writes nothing, and saving it (save-import.ts) */
import { expect } from '@open-wc/testing'
import { ChordlessDB } from '../src/js/db.ts'
import { readSong } from '../src/js/read-import.ts'
import { saveDuplicate, saveNew } from '../src/js/save-import.ts'
import type { Score } from '../src/js/score.ts'
import { LEAD_SHEET_SOURCE, SONGSELECT } from '../src/js/song-source.ts'
import { createSong } from '../src/js/song-utils.ts'
import { must } from './must.ts'
import { bar, melodyOf, note } from './score-build.ts'
import { chart, whileScoresCannotBeSaved } from './song-import-helpers.ts'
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

  const read = (song: { chordproText: string; score?: Score; source?: string }) =>
    readSong({ title: '', ccliNumber: null, source: 'file', score: null, ...song }, db)

  it('writes nothing to the library until it is saved', async () => {
    const song = {
      chordproText: chart('New Song'),
      score: sheet,
      source: SONGSELECT,
    }
    const found = await read(song)
    expect(writes).to.deep.equal([])
    expect(await db.getAllSongs()).to.deep.equal([])
    expect(found).to.include({ title: 'New Song', origin: SONGSELECT })
    expect(found.existing).to.equal(undefined)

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
    const found = await read({ chordproText: chart('Only a sheet'), score: sheet })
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

  /** Update the library's song with another chart, as a person chose */
  const update = async (found: Awaited<ReturnType<typeof read>>) => {
    const { song, chart: mine, text: existingText, comparison } = must(found.existing)
    const { chordproText, sheet: sheetScore, notes } = found
    const item = { song, chart: mine, chordproText, existingText, comparison, sheetScore, notes }
    return saveDuplicate(db, item, 'update')
  }

  it('gives a song that has only its lead sheet’s version the chart, as a version of its own', async () => {
    const options = { importSource: LEAD_SHEET_SOURCE }
    const only = await createSong(chart('Sheet alone', '[C]From the sheet'), options, db)
    const saved = await update(await read({ chordproText: chart('Sheet alone') }))
    expect(saved.song.uuid).to.equal(only.uuid)
    expect(saved.chart.uuid).to.not.equal(only.uuid)
    expect(saved.chart.variantLabel).to.equal('Original')
    const kept = must(await db.getChordPro(must(await db.getSong(only.uuid)).chordproFileId))
    expect(kept.content, 'what the lead sheet made is not written over').to.contain(
      'From the sheet'
    )
  })

  it('forgets what the detector found of a chart that is replaced', async () => {
    const { uuid } = await createSong(chart('Detected'), {}, db)
    const detected = (words: string) => read({ chordproText: chart('Detected', words) })
    const found = { detector: 1 }
    await db.updateSong(uuid, song => {
      song.detection = found
    })
    await update(await detected('[C]Quite other words'))
    expect(must(await db.getSong(uuid)).detection).to.equal(null)
  })

  it('keeps the melody of a sheet with nothing sung with the song, and makes no version of it', async () => {
    const quiet = melodyOf('T', [bar([note('C', 4, { cue: true })])])
    const ranged = '{title: Quiet}\n{key: C}\n{x_chordless_range: D4-E5}\n\n[C]Hello'
    const saved = must(
      await saveNew(db, await read({ chordproText: ranged, score: quiet }), undefined)
    )
    expect(saved.sheet).to.equal(undefined)
    expect(saved.melodySaved).to.equal(true)
    expect(Boolean(await db.getScore(saved.song.uuid))).to.equal(true)

    // (and says so when it could not be)
    await whileScoresCannotBeSaved(async () => {
      const other = await read({ chordproText: ranged.replace('Quiet', 'Loud'), score: quiet })
      expect(must(await saveNew(db, other, undefined)).melodySaved).to.equal(false)
    })
  })

  it('goes by what is known of a song where its chart does not say, and compares with nothing where the library’s is not here', async () => {
    const found = await readSong(
      { chordproText: '[C]Hello', title: 'Told', ccliNumber: '12', source: 'file', score: null },
      db
    )
    expect(found).to.include({ title: 'Told', ccliNumber: '12' })
    await createSong(chart('Elsewhere'), {}, db)
    const { getChordPro } = db
    db.getChordPro = async () => undefined
    try {
      expect((await read({ chordproText: chart('Elsewhere') })).existing?.text).to.equal('')
    } finally {
      db.getChordPro = getChordPro
    }
  })
})
