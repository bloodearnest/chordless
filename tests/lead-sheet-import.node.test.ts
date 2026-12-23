import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { GENERATOR_VERSION } from '../src/js/derived-chart.ts'
import { analyseLeadSheet, settleLeadSheet } from '../src/js/lead-sheet-import.ts'
import { measure, melodyOf } from './score-build.ts'

const score = (fifths = 0) =>
  melodyOf(null, [
    measure(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'F4:1:the'], {
      section: 'VERSE',
      chords: [[0, 'C']],
      fifths,
    }),
    measure(2, ['G4:1:Lord', 'A4:1:God', 'B4:1:Al-', 'C5:1:mighty'], { fifths }),
  ])

const song = (): SongRecord =>
  ({
    uuid: 'chart',
    id: 'ccli-1',
    variantOf: null,
    isDefault: true,
    variantLabel: 'Original',
    chordproFileId: 'chart-file',
    ccliNumber: '1',
    title: 'Holy',
    titleNormalized: 'holy',
    author: null,
    copyright: null,
    key: 'C',
    originalKey: 'C',
    tempo: null,
    originalTempo: null,
    time: null,
    importDate: 'd',
    importUser: null,
    importSource: 'songselect',
    sourceUrl: null,
    modifiedDate: 'd',
    contentHash: 'h',
  }) as SongRecord

/** A database with one song: what is written to it, and whether writing fails */
function database(options: { fail?: boolean; missing?: boolean } = {}) {
  const scores = new Map<string, ScoreRecord>()
  const songs = new Map<string, SongRecord>([['chart', song()]])
  const charts = new Map<string, ChordProRecord>([
    ['chart-file', { id: 'chart-file', content: '{key: C}', contentHash: 'h' } as ChordProRecord],
  ])
  const db = {
    async getSong(uuid: string) {
      return options.missing ? undefined : songs.get(uuid)
    },
    async getAllSongs() {
      return [...songs.values()]
    },
    async getScore(uuid: string) {
      return scores.get(uuid)
    },
    async saveScore(record: ScoreRecord) {
      if (options.fail) throw new Error('disk full')
      scores.set(record.uuid, record)
    },
    async deleteScore(uuid: string) {
      scores.delete(uuid)
    },
    async updateSong(uuid: string, change: (s: SongRecord) => unknown) {
      const draft = { ...(songs.get(uuid) as SongRecord) }
      change(draft)
      songs.set(uuid, draft)
      return draft
    },
    async getChordPro(id: string) {
      return charts.get(id)
    },
    async getAllSetlists() {
      return []
    },
    async deleteSong() {},
    async saveLibraryBundle(s: SongRecord, c: ChordProRecord, sc: ScoreRecord | null) {
      songs.set(s.uuid, s)
      charts.set(c.id, c)
      if (sc) scores.set(sc.uuid, sc)
    },
  } as unknown as ChordlessDB
  return { db, scores, songs, charts }
}

const CHART = '{key: C}\n{comment: Verse 1}\n[C]Holy is the Lord God Almighty'

const analyse = (db: ChordlessDB, text: string, sheet = score()) =>
  analyseLeadSheet(db, song(), text, sheet)

describe('analyseLeadSheet', () => {
  it('finds a lead sheet that agrees, and writes nothing', async () => {
    const { db, scores } = database()
    const found = await analyse(db, CHART)
    assert.equal(found.differs, false)
    assert.equal(found.unchanged, false)
    assert.equal(found.had, false)
    assert.match(found.musicxml, /<score-partwise/)
    assert.equal(scores.size, 0)
  })

  it('finds one in another key, and names the sections that differ, and has the ChordPro made from it to show', async () => {
    const { db } = database()
    const key = await analyse(db, CHART, score(2))
    assert.equal(key.differs, true)
    assert.equal(key.otherKey, true)
    assert.match(key.preview, /^\{title: Holy\}\n\{key: D\}/)
    const chart = `${CHART}\nWorthy is the Lamb who was slain for us all today\n${CHART.split('\n')[2]}\n${CHART.split('\n')[2]}\n${CHART.split('\n')[2]}\n${CHART.split('\n')[2]}`
    assert.deepEqual((await analyse(db, chart)).differing, ['Verse 1'])
  })

  it('says the song has the lead sheet already: on its own row, or on the version made from it', async () => {
    const own = database()
    await settleLeadSheet(own.db, song(), await analyse(own.db, CHART))
    const again = await analyse(own.db, CHART)
    assert.equal(again.unchanged, true)
    assert.equal(again.had, true)
    const split = database()
    await settleLeadSheet(split.db, song(), await analyse(split.db, CHART, score(2)), 'both')
    const twice = await analyse(split.db, CHART, score(2))
    assert.equal(twice.unchanged, true)
    assert.equal(twice.had, true)
  })
})

describe('settleLeadSheet', () => {
  it('puts a lead sheet that agrees on the song’s own row', async () => {
    const { db, scores } = database()
    const settled = await settleLeadSheet(db, song(), await analyse(db, CHART))
    assert.deepEqual(settled, {
      outcome: 'matched',
      saved: true,
      differing: [],
      otherKey: false,
      unchanged: false,
      had: false,
    })
    assert.equal(scores.has('chart'), true)
  })

  it('keeps both as two versions where the person says so, and gives the version made from the sheet', async () => {
    const { db, songs, scores } = database()
    const settled = await settleLeadSheet(db, song(), await analyse(db, CHART, score(2)), 'both')
    assert.equal(settled.outcome, 'both')
    assert.equal(settled.otherKey, true)
    assert.equal(songs.size, 2)
    assert.equal(scores.has('chart'), false)
    const version = settled.version as { uuid: string; key: string }
    assert.equal(songs.get(version.uuid)?.variantOf, 'chart')
    assert.equal(version.key, 'D')
  })

  it('keeps only the ChordPro chart: no lead sheet on the song, and none made', async () => {
    const { db, songs, scores } = database()
    await settleLeadSheet(db, song(), await analyse(db, CHART))
    const settled = await settleLeadSheet(
      db,
      song(),
      await analyse(db, CHART, score(2)),
      'chordpro'
    )
    assert.equal(settled.outcome, 'chordpro')
    assert.equal(songs.size, 1)
    assert.equal(scores.has('chart'), false)
    assert.equal(settled.version, undefined)
  })

  it('keeps only the lead sheet’s version: on the song’s own row, so setlists keep working', async () => {
    const { db, songs, scores, charts } = database()
    const settled = await settleLeadSheet(db, song(), await analyse(db, CHART, score(2)), 'sheet')
    assert.equal(settled.outcome, 'sheet')
    assert.equal(songs.size, 1)
    assert.match(charts.get('chart-file')?.content ?? '', /^\{title: Holy\}\n\{key: D\}/)
    assert.equal(songs.get('chart')?.key, 'D')
    assert.equal(songs.get('chart')?.generator, GENERATOR_VERSION)
    assert.equal(scores.has('chart'), true)
  })

  it('has nothing to say of a chart with no content, and is one row', async () => {
    const { db } = database()
    const settled = await settleLeadSheet(db, song(), await analyse(db, '{title: x}'))
    assert.equal(settled.outcome, 'matched')
    assert.deepEqual(settled.differing, [])
  })

  it('says it could not be kept when the database cannot, and uses the song it was given when it is not there', async () => {
    const failing = database({ fail: true })
    const failed = await settleLeadSheet(failing.db, song(), await analyse(failing.db, CHART))
    assert.equal(failed.saved, false)
    const gone = database({ missing: true })
    const settled = await settleLeadSheet(gone.db, song(), await analyse(gone.db, CHART))
    assert.equal(settled.saved, true)
  })
})
