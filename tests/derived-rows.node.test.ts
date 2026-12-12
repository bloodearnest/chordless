import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { type Derived, GENERATOR_VERSION } from '../src/js/derived-chart.ts'
import {
  attachLeadSheet,
  keepOnlyChordPro,
  keepOnlyLeadSheet,
  LEAD_SHEET_SOURCE,
  leadSheetRowOf,
} from '../src/js/derived-rows.ts'
import { hashText } from '../src/js/utils/hash.ts'

const song = (over: Partial<SongRecord> = {}): SongRecord => ({
  uuid: 'chart',
  id: 'ccli-1',
  variantOf: null,
  isDefault: true,
  variantLabel: 'Original',
  chordproFileId: 'chart-file',
  ccliNumber: '1',
  title: 'Holy',
  titleNormalized: 'holy',
  author: 'A. Writer',
  copyright: '© 2020',
  key: 'G',
  originalKey: 'G',
  tempo: 72,
  originalTempo: 72,
  time: '4/4',
  importDate: '2026-12-01T00:00:00.000Z',
  importUser: 'jo',
  importSource: 'songselect',
  sourceUrl: null,
  modifiedDate: '2026-12-01T00:00:00.000Z',
  contentHash: hashText('x'),
  ...over,
})

/** A device's database with the methods the rows are written by, and what is in it */
function database(
  songs: SongRecord[],
  charts: ChordProRecord[] = [],
  scores: ScoreRecord[] = [],
  setlists: { songs: { songUuid: string }[] }[] = []
) {
  const state = {
    songs: new Map(songs.map(s => [s.uuid, s])),
    charts: new Map(charts.map(c => [c.id, c])),
    scores: new Map(scores.map(s => [s.uuid, s])),
    setlists,
  }
  const db = {
    async getAllSongs() {
      return [...state.songs.values()]
    },
    async getSong(uuid: string) {
      return state.songs.get(uuid)
    },
    async updateSong(uuid: string, change: (s: SongRecord) => unknown) {
      const current = state.songs.get(uuid)
      if (!current) return undefined
      const draft = { ...current }
      change(draft)
      state.songs.set(uuid, draft)
      return draft
    },
    async getChordPro(id: string) {
      return state.charts.get(id)
    },
    async getAllSetlists() {
      return state.setlists
    },
    async deleteSong(uuid: string) {
      const gone = state.songs.get(uuid)
      state.songs.delete(uuid)
      if (gone) state.charts.delete(gone.chordproFileId)
      state.scores.delete(uuid)
    },
    async getScore(uuid: string) {
      return state.scores.get(uuid)
    },
    async saveScore(score: ScoreRecord) {
      state.scores.set(score.uuid, score)
    },
    async deleteScore(uuid: string) {
      state.scores.delete(uuid)
    },
    async saveLibraryBundle(s: SongRecord, c: ChordProRecord, sc: ScoreRecord | null) {
      state.songs.set(s.uuid, s)
      state.charts.set(c.id, c)
      if (sc) state.scores.set(sc.uuid, sc)
    },
  } as unknown as ChordlessDB
  return { db, state }
}

const DETECTION = {
  detector: 1,
  generator: 1,
  chart: 'a',
  sheet: 'b',
  key: true,
  sections: [],
  sheetSections: [],
}
const derived = (over: Partial<Derived> = {}): Derived => ({
  generated: '{comment: VERSE}\n[G]Holy is He',
  sheetKey: 'G',
  detection: DETECTION,
  proposal: 'two-rows',
  ...over,
})
const sheet = (over: Partial<Derived> = {}, musicxml = '<score-partwise>new</score-partwise>') => ({
  musicxml,
  derived: derived(over),
})

describe('attachLeadSheet, one row', () => {
  it('puts the lead sheet on the song’s own row, with what the detector found', async () => {
    const { db, state } = database([song()])
    const row = await attachLeadSheet(db, song(), sheet(), 'one-row')
    assert.equal(row.uuid, 'chart')
    assert.equal(state.songs.size, 1)
    assert.equal(state.scores.get('chart')?.xml, '<score-partwise>new</score-partwise>')
    assert.deepEqual(state.songs.get('chart')?.detection, DETECTION)
    assert.equal(state.songs.get('chart')?.generator, undefined)
  })

  it('writes nothing when it is given the same lead sheet again', async () => {
    const { db, state } = database([song()])
    await attachLeadSheet(db, song(), sheet(), 'one-row')
    const writes: string[] = []
    for (const name of ['saveScore', 'updateSong', 'saveLibraryBundle', 'deleteSong'] as const) {
      const real = db[name].bind(db) as (...args: unknown[]) => Promise<unknown>
      ;(db as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
        writes.push(name)
        return real(...args)
      }
    }
    const kept = state.songs.get('chart') as SongRecord
    const row = await attachLeadSheet(db, kept, sheet(), 'one-row')
    assert.deepEqual(writes, [])
    assert.equal(row, kept)
    // (and another sheet, or another finding, is written)
    await attachLeadSheet(db, kept, sheet({}, '<score-partwise>other</score-partwise>'), 'one-row')
    assert.deepEqual(writes, ['saveScore', 'updateSong'])
  })

  it('treats no finding and a missing one as the same, when the same lead sheet comes again', async () => {
    const { db, state } = database([song({ detection: undefined })])
    const none = sheet({ detection: null })
    await attachLeadSheet(db, song(), none, 'one-row')
    const writes: string[] = []
    const real = db.updateSong.bind(db)
    db.updateSong = (...args: Parameters<typeof real>) => {
      writes.push('updateSong')
      return real(...args)
    }
    await attachLeadSheet(db, state.songs.get('chart') as SongRecord, none, 'one-row')
    assert.deepEqual(writes, [])
  })

  it('replaces the lead sheet a row has', async () => {
    const { db, state } = database(
      [song()],
      [],
      [
        {
          uuid: 'chart',
          xml: 'older',
          key: 'G',
          createdDate: 'c',
          modifiedDate: 'm',
          contentHash: hashText('older'),
        },
      ]
    )
    await attachLeadSheet(db, song(), sheet(), 'one-row')
    assert.equal(state.scores.get('chart')?.xml, '<score-partwise>new</score-partwise>')
    assert.equal(state.scores.get('chart')?.createdDate, 'c')
  })

  describe('where the song has a row made from an earlier sheet', () => {
    const made = (over: Partial<SongRecord> = {}) =>
      song({
        uuid: 'old',
        variantOf: 'chart',
        isDefault: false,
        generator: 1,
        chordproFileId: 'old-file',
        ...over,
      })
    const text = { id: 'old-file', content: 'old text', contentHash: hashText('old text') }

    it('takes it away, with its chart and its lead sheet, if nothing is lost', async () => {
      const { db, state } = database(
        [song(), made()],
        [text],
        [{ uuid: 'old', xml: 'x', key: 'G', createdDate: 'c', modifiedDate: 'm', contentHash: 'h' }]
      )
      await attachLeadSheet(db, song(), sheet(), 'one-row')
      assert.equal(state.songs.has('old'), false)
      assert.equal(state.charts.has('old-file'), false)
      assert.equal(state.scores.has('old'), false)
      assert.equal(state.scores.has('chart'), true)
    })

    it('leaves it where it has been edited', async () => {
      const { db, state } = database(
        [song(), made()],
        [{ ...text, base: 'before', editedFrom: 'abc' }]
      )
      await attachLeadSheet(db, song(), sheet(), 'one-row')
      assert.equal(state.songs.has('old'), true)
    })

    it('leaves it where a setlist plays it', async () => {
      const { db, state } = database(
        [song(), made()],
        [text],
        [],
        [{ songs: [{ songUuid: 'other' }, { songUuid: 'old' }] }]
      )
      await attachLeadSheet(db, song(), sheet(), 'one-row')
      assert.equal(state.songs.has('old'), true)
    })

    it('takes it away where a setlist plays another song, and where it has no chart left', async () => {
      const { db, state } = database([song(), made()], [], [], [{ songs: [{ songUuid: 'other' }] }])
      await attachLeadSheet(db, song(), sheet(), 'one-row')
      assert.equal(state.songs.has('old'), false)
    })
  })

  it('records no detection where the sheet has none to give', async () => {
    const { db, state } = database([song({ detection: DETECTION })])
    await attachLeadSheet(db, song(), sheet({ detection: null }), 'one-row')
    assert.equal(state.songs.get('chart')?.detection, null)
  })

  it('answers with the row it was given where the song is no longer there', async () => {
    const { db } = database([])
    assert.equal((await attachLeadSheet(db, song(), sheet(), 'one-row')).uuid, 'chart')
  })
})

describe('attachLeadSheet, two rows', () => {
  it('makes a row of its own for the lead sheet, a variant of the song’s, and keeps what was found on the song’s', async () => {
    const found = { ...DETECTION, key: false }
    const { db, state } = database([song()])
    const row = await attachLeadSheet(
      db,
      song(),
      sheet({ detection: found, sheetKey: 'A' }),
      'two-rows'
    )
    assert.equal(state.songs.size, 2)
    assert.notEqual(row.uuid, 'chart')
    assert.equal(row.variantOf, 'chart')
    assert.equal(row.isDefault, false)
    assert.equal(row.variantLabel, 'SongSelect Lead Sheet')
    // (the chart's version, "Original" until now, is named for what it is next to the other; a name the person gave is kept)
    assert.equal(state.songs.get('chart')?.variantLabel, 'SongSelect ChordPro')
    assert.equal(row.importSource, LEAD_SHEET_SOURCE)
    assert.equal(row.generator, GENERATOR_VERSION)
    assert.equal(row.detection, null)
    assert.equal(row.id, 'ccli-1')
    assert.equal(row.key, 'A')
    assert.equal(row.title, 'Holy')
    assert.equal(row.version, undefined)
    assert.equal(row.libraryHash, undefined)
    assert.equal(
      state.charts.get(row.chordproFileId)?.content,
      '{title: Holy}\n{key: A}\n\n{comment: VERSE}\n[G]Holy is He'
    )
    assert.equal(state.charts.get(row.chordproFileId)?.contentHash, row.contentHash)
    assert.equal(state.scores.get(row.uuid)?.xml, '<score-partwise>new</score-partwise>')
    assert.equal(state.scores.has('chart'), false)
    assert.deepEqual(state.songs.get('chart')?.detection, found)
  })

  it('takes the lead sheet off the song’s own row, where it had one', async () => {
    const { db, state } = database(
      [song()],
      [],
      [
        {
          uuid: 'chart',
          xml: 'older',
          key: 'G',
          createdDate: 'c',
          modifiedDate: 'm',
          contentHash: hashText('older'),
        },
      ]
    )
    await attachLeadSheet(db, song(), sheet(), 'two-rows')
    assert.equal(state.scores.has('chart'), false)
  })

  it('writes nothing when the row is made from the same lead sheet again', async () => {
    const { db, state } = database([song()])
    const first = await attachLeadSheet(db, song(), sheet(), 'two-rows')
    const writes: string[] = []
    for (const name of ['saveScore', 'updateSong', 'saveLibraryBundle', 'deleteScore'] as const) {
      const real = db[name].bind(db) as (...args: unknown[]) => Promise<unknown>
      ;(db as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
        writes.push(name)
        return real(...args)
      }
    }
    const again = await attachLeadSheet(
      db,
      state.songs.get('chart') as SongRecord,
      sheet(),
      'two-rows'
    )
    assert.deepEqual(writes, [])
    assert.equal(again.uuid, first.uuid)
    assert.equal(again.modifiedDate, first.modifiedDate)
  })

  it('makes the row again in place for a new PDF, with the same uuid', async () => {
    const { db, state } = database([song()])
    const first = await attachLeadSheet(db, song(), sheet(), 'two-rows')
    const again = await attachLeadSheet(
      db,
      song(),
      sheet(
        { generated: '{comment: VERSE}\n[A]Holy is He', sheetKey: 'A' },
        '<score-partwise>newer</score-partwise>'
      ),
      'two-rows'
    )
    assert.equal(again.uuid, first.uuid)
    assert.equal(state.songs.size, 2)
    assert.equal(
      state.charts.get(again.chordproFileId)?.content,
      '{title: Holy}\n{key: A}\n\n{comment: VERSE}\n[A]Holy is He'
    )
    assert.equal(state.scores.get(first.uuid)?.xml, '<score-partwise>newer</score-partwise>')
    assert.equal(state.songs.get(first.uuid)?.key, 'A')
    assert.equal((await leadSheetRowOf(db, song()))?.uuid, first.uuid)
  })

  it('keeps an edit of the row when it is made again, and puts the new text beside it', async () => {
    const { db, state } = database([song()])
    const first = await attachLeadSheet(db, song(), sheet(), 'two-rows')
    // (the person fixed a word: the shown text is theirs, and it says which text it was made from)
    const shown = state.charts.get(first.chordproFileId) as ChordProRecord
    state.charts.set(shown.id, {
      ...shown,
      content: 'EDITED',
      contentHash: hashText('EDITED'),
      base: shown.content,
      editedFrom: 'abc',
    })
    state.songs.set(first.uuid, { ...first, key: 'F', contentHash: hashText('EDITED') })
    const again = await attachLeadSheet(
      db,
      song(),
      sheet({ generated: '{comment: VERSE}\n[A]Better', sheetKey: 'A' }),
      'two-rows'
    )
    const kept = state.charts.get(again.chordproFileId)
    assert.equal(kept?.content, 'EDITED')
    assert.equal(kept?.base, '{title: Holy}\n{key: A}\n\n{comment: VERSE}\n[A]Better')
    assert.equal(kept?.editedFrom, 'abc')
    assert.equal(again.key, 'F')
    assert.equal(again.contentHash, hashText('EDITED'))
  })
})

describe('keepOnlyChordPro and keepOnlyLeadSheet', () => {
  const chartOf = (fileId: string, content: string): ChordProRecord => ({
    id: fileId,
    content,
    contentHash: hashText(content),
    createdDate: 'c',
    modifiedDate: 'm',
  })

  it('keeps only the ChordPro chart: the lead sheet comes off the song, and the version made from it goes', async () => {
    const { db, state } = database(
      [song({ detection: { key: true } })],
      [chartOf('chart-file', 'text')],
      [
        {
          uuid: 'chart',
          xml: 'old',
          key: 'G',
          createdDate: 'c',
          modifiedDate: 'm',
          contentHash: 'h',
        },
      ]
    )
    const made = await attachLeadSheet(db, song(), sheet(), 'two-rows')
    assert.equal(state.songs.size, 2)
    const row = await keepOnlyChordPro(db, state.songs.get('chart') as SongRecord)
    assert.equal(state.songs.size, 1)
    assert.equal(state.scores.has('chart'), false)
    assert.equal(state.songs.has(made.uuid), false)
    assert.equal(row.detection, null)
    // (a song that has nothing to take off is as it was)
    assert.deepEqual(await keepOnlyChordPro(db, row), row)
  })

  it('leaves the version made from the lead sheet where it was edited or a setlist plays it', async () => {
    const { db, state } = database([song()], [chartOf('chart-file', 'text')])
    const made = await attachLeadSheet(db, song(), sheet(), 'two-rows')
    state.setlists.push({ songs: [{ songUuid: made.uuid }] })
    await keepOnlyChordPro(db, state.songs.get('chart') as SongRecord)
    assert.equal(state.songs.has(made.uuid), true)
  })

  it('keeps only the lead sheet’s version: its ChordPro takes the place of the song’s, on the same row', async () => {
    const { db, state } = database([song()], [chartOf('chart-file', 'SongSelect text')])
    state.charts.set('chart-file', {
      ...(state.charts.get('chart-file') as ChordProRecord),
      base: 'older',
      editedFrom: 'x',
    })
    const made = await attachLeadSheet(db, song(), sheet(), 'two-rows')
    const row = await keepOnlyLeadSheet(
      db,
      state.songs.get('chart') as SongRecord,
      sheet(
        { generated: '{comment: VERSE}\n[A]Holy', sheetKey: 'A' },
        '<score-partwise>sheet</score-partwise>'
      )
    )
    assert.equal(row.uuid, 'chart')
    assert.equal(row.key, 'A')
    assert.equal(row.generator, GENERATOR_VERSION)
    const kept = state.charts.get('chart-file') as ChordProRecord
    assert.equal(kept.content, '{title: Holy}\n{key: A}\n\n{comment: VERSE}\n[A]Holy')
    assert.equal(kept.base, undefined)
    assert.equal(state.scores.get('chart')?.xml, '<score-partwise>sheet</score-partwise>')
    assert.equal(state.songs.has(made.uuid), false)
  })
})

describe('leadSheetRowOf', () => {
  it('finds the variant of a song that was made from its lead sheet, and not another variant', async () => {
    const mine = song({ uuid: 'mine', variantOf: 'chart', isDefault: false })
    const { db } = database([song(), mine])
    assert.equal(await leadSheetRowOf(db, song()), undefined)
    const made = song({ uuid: 'made', variantOf: 'chart', isDefault: false, generator: 2 })
    const { db: other } = database([song(), mine, made])
    assert.equal((await leadSheetRowOf(other, song()))?.uuid, 'made')
  })
})
