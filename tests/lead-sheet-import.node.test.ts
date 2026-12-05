import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { settleLeadSheet } from '../src/js/lead-sheet-import.ts'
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
    async getChordPro() {
      return undefined as ChordProRecord | undefined
    },
    async getAllSetlists() {
      return []
    },
    async deleteSong() {},
    async saveLibraryBundle(s: SongRecord, _c: ChordProRecord, sc: ScoreRecord | null) {
      songs.set(s.uuid, s)
      if (sc) scores.set(sc.uuid, sc)
    },
  } as unknown as ChordlessDB
  return { db, scores, songs }
}

const CHART = '{key: C}\n{comment: Verse 1}\n[C]Holy is the Lord God Almighty'

describe('settleLeadSheet', () => {
  it('puts a lead sheet that agrees on the song’s own row', async () => {
    const { db, scores } = database()
    const settled = await settleLeadSheet(db, song(), CHART, score(), undefined)
    assert.deepEqual(settled, { choice: 'one-row', saved: true, differing: [], otherKey: false })
    assert.equal(scores.has('chart'), true)
  })

  it('makes a version of its own for one in another key, and says it is the key', async () => {
    const { db, songs, scores } = database()
    const settled = await settleLeadSheet(db, song(), CHART, score(2))
    assert.equal(settled.choice, 'two-rows')
    assert.equal(settled.otherKey, true)
    assert.equal(songs.size, 2)
    assert.equal(scores.has('chart'), false)
  })

  it('is one version where the person says so, whatever the detector found', async () => {
    const { db, songs, scores } = database()
    const settled = await settleLeadSheet(db, song(), CHART, score(2), 'one-row')
    assert.equal(settled.choice, 'one-row')
    assert.equal(songs.size, 1)
    assert.equal(scores.has('chart'), true)
  })

  it('names the sections that differ', async () => {
    const { db } = database()
    const chart = `${CHART}\nWorthy is the Lamb who was slain for us all today\n${CHART.split('\n')[2]}\n${CHART.split('\n')[2]}\n${CHART.split('\n')[2]}\n${CHART.split('\n')[2]}`
    const settled = await settleLeadSheet(db, song(), chart, score())
    assert.deepEqual(settled.differing, ['Verse 1'])
    assert.equal(settled.choice, 'two-rows')
  })

  it('has nothing to say of a chart with no content, and is one version', async () => {
    const { db } = database()
    const settled = await settleLeadSheet(db, song(), '{title: x}', score())
    assert.deepEqual(settled, { choice: 'one-row', saved: true, differing: [], otherKey: false })
  })

  it('says it could not be kept when the database cannot, and uses the song it was given when it is not there', async () => {
    const failing = database({ fail: true })
    const failed = await settleLeadSheet(failing.db, song(), CHART, score())
    assert.equal(failed.saved, false)
    const gone = database({ missing: true })
    const settled = await settleLeadSheet(gone.db, song(), CHART, score())
    assert.equal(settled.saved, true)
  })
})
