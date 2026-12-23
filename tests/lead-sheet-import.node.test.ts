import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { importLeadSheet } from '../src/js/lead-sheet-import.ts'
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
function database(options: { fail?: boolean } = {}) {
  const scores = new Map<string, ScoreRecord>()
  const songs = new Map<string, SongRecord>([['chart', song()]])
  const charts = new Map<string, ChordProRecord>([
    ['chart-file', { id: 'chart-file', content: '{key: C}', contentHash: 'h' } as ChordProRecord],
  ])
  const db = {
    async getSong(uuid: string) {
      return songs.get(uuid)
    },
    async getSongVariants() {
      return [...songs.values()]
    },
    async getScore(uuid: string) {
      return scores.get(uuid)
    },
    async deleteScore(uuid: string) {
      scores.delete(uuid)
    },
    async saveSong(row: SongRecord) {
      songs.set(row.uuid, row)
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
      if (options.fail) throw new Error('disk full')
      songs.set(s.uuid, s)
      charts.set(c.id, c)
      if (sc) scores.set(sc.uuid, sc)
    },
  } as unknown as ChordlessDB
  return { db, scores, songs, charts }
}

const CHART = '{key: C}\n{comment: Verse 1}\n[C]Holy is the Lord God Almighty'

describe('importLeadSheet', () => {
  it('makes two versions of a song whose lead sheet agrees with its chart', async () => {
    const { db, scores, songs } = database()
    const { version, made, ...found } = await importLeadSheet(db, song(), CHART, score())
    assert.deepEqual(found, {
      saved: true,
      matches: true,
      differing: [],
      otherKey: false,
      unchanged: false,
      had: false,
      // (the chart is kept, and not listed)
      both: false,
    })
    assert.equal(version?.uuid, 'chart')
    assert.equal(made.length, 1)
    assert.equal(songs.size, 2)
    assert.equal(scores.has('chart'), true)
  })

  it('makes them where it does not agree too, and says where: another key, or the sections', async () => {
    const { db, songs } = database()
    const key = await importLeadSheet(db, song(), CHART, score(2))
    assert.equal(key.matches, false)
    assert.equal(key.otherKey, true)
    assert.equal(key.both, true)
    assert.equal(key.version?.variantOf, 'chart')
    assert.equal(key.version?.isDefault, true)
    assert.equal(key.version?.key, 'D')
    assert.equal(songs.size, 2)
    const line = CHART.split('\n')[2]
    const longer = [
      CHART,
      'Worthy is the Lamb who was slain for us all today',
      line,
      line,
      line,
      line,
    ].join('\n')
    const words = await importLeadSheet(database().db, song(), longer, score())
    assert.deepEqual(words.differing, ['Verse 1'])
  })

  it('says the song has the lead sheet already', async () => {
    const { db, songs } = database()
    await importLeadSheet(db, song(), CHART, score(2))
    const again = await importLeadSheet(db, songs.get('chart') as SongRecord, CHART, score(2))
    assert.equal(again.unchanged, true)
    assert.equal(again.had, true)
    assert.deepEqual(again.made, [])
  })

  it('has nothing to say of a chart with no content', async () => {
    const { matches, differing } = await importLeadSheet(
      database().db,
      song(),
      '{title: x}',
      score()
    )
    assert.equal(matches, true)
    assert.deepEqual(differing, [])
  })

  it('says it could not be kept when the local IndexedDB database cannot', async () => {
    const failed = await importLeadSheet(database({ fail: true }).db, song(), CHART, score())
    assert.equal(failed.saved, false)
    assert.equal(failed.version, undefined)
  })
})
