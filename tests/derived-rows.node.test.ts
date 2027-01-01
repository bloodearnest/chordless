import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { rangeOfChart, withRange } from '../src/js/chart/chart-range.ts'
import { type Derived, GENERATOR_VERSION } from '../src/js/chart/derived-chart.ts'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import type { NoteRange } from '../src/js/chart/voice-range.ts'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { attachLeadSheet, pairOf, sheetText } from '../src/js/library/derived-rows.ts'
import { LEAD_SHEET_SOURCE } from '../src/js/library/song-source.ts'
import type { Score } from '../src/js/score/score.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { traceChart } from '../src/js/score/sheet-chords.ts'
import { withFixes } from '../src/js/score/sheet-fixes.ts'
import { hashText } from '../src/js/utils/hash.ts'
import { must } from './must.ts'
import { measure, melodyOf } from './score-build.ts'

const CHART = '{title: Holy}\n{key: G}\n{artist: A. Writer}\n\n{comment: Verse 1}\n[G]Holy is He'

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

/** A chart's text, as the local IndexedDB database keeps it */
const chartRecord = (over: Partial<ChordProRecord> = {}): ChordProRecord => ({
  id: 'chart-file',
  content: CHART,
  contentHash: hashText(CHART),
  createdDate: 'c',
  modifiedDate: 'm',
  ...over,
})

const scoreOf = (uuid: string, xml: string): ScoreRecord => ({
  uuid,
  xml,
  key: 'G',
  createdDate: 'c',
  modifiedDate: 'm',
  contentHash: hashText(xml),
})

/** A device's database with the methods the rows are written by, and what is in it */
function database(
  songs: SongRecord[],
  charts: ChordProRecord[] = [chartRecord()],
  scores: ScoreRecord[] = []
) {
  const state = {
    songs: new Map(songs.map(s => [s.uuid, s])),
    charts: new Map(charts.map(c => [c.id, c])),
    scores: new Map(scores.map(s => [s.uuid, s])),
  }
  const writes: string[] = []
  const db = {
    async getSongVersions(id: string) {
      return [...state.songs.values()].filter(each => each.id === id)
    },
    async getSong(uuid: string) {
      return state.songs.get(uuid)
    },
    async saveSong(row: SongRecord) {
      writes.push('saveSong')
      state.songs.set(row.uuid, row)
    },
    async updateSong(uuid: string, change: (s: SongRecord) => unknown) {
      writes.push('updateSong')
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
      return []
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
    async deleteScore(uuid: string) {
      writes.push('deleteScore')
      state.scores.delete(uuid)
    },
    async saveLibraryBundle(s: SongRecord, c: ChordProRecord, sc: ScoreRecord | null) {
      writes.push('saveLibraryBundle')
      const before = state.songs.get(s.uuid)
      if (before && before.chordproFileId !== c.id) state.charts.delete(before.chordproFileId)
      state.songs.set(s.uuid, s)
      state.charts.set(c.id, c)
      if (sc) state.scores.set(sc.uuid, sc)
      else state.scores.delete(s.uuid)
    },
  } as unknown as ChordlessDB
  const text = (row?: SongRecord) => state.charts.get(row?.chordproFileId ?? '')?.content
  const get = (uuid: string) => state.songs.get(uuid) as SongRecord
  return { db, state, writes, text, get }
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
const NEW = '<score-partwise>new</score-partwise>'
const sheet = (over: Partial<Derived> = {}, musicxml = NEW, range: NoteRange | null = null) => ({
  musicxml,
  derived: derived(over),
  range,
})
const AGREES: Partial<Derived> = { proposal: 'one-row' }

describe('attachLeadSheet, where the lead sheet agrees with SongSelect’s chart', () => {
  it('makes the song’s own row the lead sheet’s version, and gives the chart a row of its own', async () => {
    const { db, state, get, text } = database([song({ created: { at: 'then', by: 'jo' } })])
    const { sheet: row, made } = await attachLeadSheet(db, song(), sheet(AGREES))
    assert.equal(state.songs.size, 2)
    assert.equal(row.uuid, 'chart')
    const main = get('chart')
    assert.equal(main.isDefault, true)
    assert.equal(main.importSource, LEAD_SHEET_SOURCE)
    assert.equal(main.variantLabel, 'Original')
    assert.equal(main.generator, GENERATOR_VERSION)
    assert.equal(main.detection, null)
    // (its text is another record: what was parsed of a chart is remembered by the record's id)
    assert.notEqual(main.chordproFileId, 'chart-file')
    assert.equal(state.charts.has('chart-file'), false)
    assert.match(text(main) ?? '', /^\{title: Holy\}\n\{artist: A\. Writer\}\n\{key: G\}/)
    assert.match(text(main) ?? '', /\{artist: A\. Writer\}/)
    assert.match(text(main) ?? '', /\{comment: VERSE\}\n\[G\]Holy is He$/)
    assert.equal(main.contentHash, hashText(text(main) as string))
    assert.equal(state.scores.get('chart')?.xml, NEW)

    assert.equal(made.length, 1)
    const chart = get(made[0].uuid)
    assert.equal(chart.variantOf, 'chart')
    assert.equal(chart.isDefault, false)
    assert.equal(chart.variantLabel, 'Original')
    assert.equal(chart.importSource, 'songselect')
    assert.equal(text(chart), CHART)
    assert.deepEqual(chart.detection, DETECTION)
    assert.equal(state.scores.has(chart.uuid), false)
    assert.equal(chart.created, undefined)
  })

  it('keeps a name a person gave the row, and the key they chose', async () => {
    const mine = song({ variantLabel: 'Easter', key: 'A' })
    const { db, get } = database([mine])
    const { made } = await attachLeadSheet(db, mine, sheet(AGREES))
    assert.equal(get('chart').variantLabel, 'Easter')
    assert.equal(get('chart').key, 'A')
    assert.equal(made[0].key, 'G')
  })

  it('takes the new row away again when the song’s own cannot be written', async () => {
    const { db, state, text, get } = database([song()])
    const save = db.saveLibraryBundle.bind(db)
    db.saveLibraryBundle = async (row, ...rest) => {
      if (row.uuid === 'chart') throw new Error('disk full')
      return save(row, ...rest)
    }
    await assert.rejects(attachLeadSheet(db, song(), sheet(AGREES)), /disk full/)
    assert.equal(state.songs.size, 1)
    assert.equal(text(get('chart')), CHART)
  })
})

describe('attachLeadSheet, where the lead sheet has a row of its own', () => {
  it('makes the lead sheet’s version the default, a version of the chart, where they differ', async () => {
    const found = { ...DETECTION, key: false }
    const { db, state, get, text } = database([song()], undefined, [scoreOf('chart', 'older')])
    const { sheet: row, made } = await attachLeadSheet(
      db,
      song(),
      sheet({ detection: found, sheetKey: 'A' })
    )
    assert.equal(state.songs.size, 2)
    assert.deepEqual(made, [row])
    assert.equal(row.variantOf, 'chart')
    assert.equal(row.isDefault, true)
    assert.equal(get(row.uuid).isDefault, true)
    assert.equal(get('chart').isDefault, false)
    assert.equal(row.variantLabel, 'Original')
    assert.equal(row.importSource, LEAD_SHEET_SOURCE)
    assert.equal(row.key, 'A')
    assert.match(text(row) ?? '', /^\{title: Holy\}\n\{artist: A\. Writer\}\n\{key: A\}/)
    assert.equal(state.scores.get(row.uuid)?.xml, NEW)
    // (the chart has one source: the lead sheet comes off it, and what was found stays)
    assert.equal(state.scores.has('chart'), false)
    assert.equal(text(get('chart')), CHART)
    assert.deepEqual(get('chart').detection, found)
  })

  it('leaves the default another version of the song has', async () => {
    const chart = song({ isDefault: false })
    const mine = song({ uuid: 'mine', chordproFileId: 'mine-file', importSource: 'editor' })
    const { db, get } = database([chart, mine])
    const { sheet: row } = await attachLeadSheet(db, chart, sheet())
    assert.equal(row.isDefault, false)
    assert.equal(get('mine').isDefault, true)
  })

  it('leaves a chart that is a person’s the default: not SongSelect’s, or edited', async () => {
    const typed = database([song({ importSource: 'paste' })])
    const row = await attachLeadSheet(typed.db, song({ importSource: 'paste' }), sheet(AGREES))
    assert.equal(row.sheet.variantOf, 'chart')
    assert.equal(row.sheet.isDefault, false)
    assert.equal(typed.get('chart').isDefault, true)
    const edited = database([song()], [chartRecord({ base: 'as it came' })])
    assert.equal((await attachLeadSheet(edited.db, song(), sheet(AGREES))).sheet.variantOf, 'chart')
    assert.equal(edited.text(edited.get('chart')), CHART)
    assert.equal(edited.get('chart').isDefault, true)
  })
})

describe('attachLeadSheet, again', () => {
  for (const [name, over] of [
    ['agree', AGREES],
    ['differ', {}],
  ] as const) {
    it(`writes nothing for the same lead sheet, where the two ${name}`, async () => {
      const { db, writes, get } = database([song()])
      const first = await attachLeadSheet(db, song(), sheet(over))
      const { chart } = await pairOf(db, first.sheet)
      writes.length = 0
      const again = await attachLeadSheet(db, get(chart?.uuid as string), sheet(over))
      assert.deepEqual(writes, [])
      assert.equal(again.sheet.uuid, first.sheet.uuid)
      assert.deepEqual(again.made, [])
    })
  }

  it('leaves one row that has both, from before there were two versions, as it is for the same lead sheet', async () => {
    const both = song({ detection: DETECTION })
    const { db, state, writes, get } = database([both], undefined, [scoreOf('chart', NEW)])
    assert.equal((await attachLeadSheet(db, both, sheet(AGREES))).sheet.uuid, 'chart')
    assert.deepEqual(writes, [])
    // (what the detector finds now is kept)
    await attachLeadSheet(db, both, sheet({ ...AGREES, detection: null }))
    assert.equal(get('chart').detection, null)
    assert.equal(state.songs.size, 1)
  })

  it('makes the version again in place for a new PDF, whatever the two are to each other now', async () => {
    const { db, state, get, text } = database([song()])
    const first = await attachLeadSheet(db, song(), sheet(AGREES))
    const chart = first.made[0]
    const before = get('chart').chordproFileId
    state.scores.set(chart.uuid, scoreOf(chart.uuid, 'stray'))
    const again = await attachLeadSheet(
      db,
      chart,
      sheet({ generated: '{comment: VERSE}\n[A]Holy is He', sheetKey: 'A' }, 'newer')
    )
    assert.equal(again.sheet.uuid, 'chart')
    assert.equal(state.songs.size, 2)
    assert.equal(get('chart').isDefault, true)
    assert.equal(get('chart').key, 'A')
    assert.match(text(get('chart')) ?? '', /\{key: A\}[\s\S]*\[A\]Holy is He$/)
    assert.notEqual(get('chart').chordproFileId, before)
    assert.equal(state.scores.get('chart')?.xml, 'newer')
    assert.equal(state.scores.has(chart.uuid), false)
  })

  describe('with mistakes in it that a person put right', () => {
    const sung = (words: string[], chords: [number, string][]) =>
      melodyOf(null, [
        measure(
          1,
          words.map(word => `G4:2:${word}`),
          { section: 'VERSE', chords }
        ),
        measure(2, ['B4:4:night'], { chords: [[0, 'D']] }),
      ])
    const SHEET = sung(
      ['Holi', 'is'],
      [
        [0, 'G'],
        [2, 'C'],
      ]
    )
    const sheetFor = (score: Score) => ({
      musicxml: writeMusicXml(score),
      derived: derived({ generated: sheetChart(score, CHART, { key: 'G' }) }),
      range: null,
    })
    /** The lead sheet's version with "Holi" put right, and the C an Am, and what it is remade by */
    async function fixed() {
      const text = sheetText('Holy', sheetFor(SHEET), CHART)
      const traced = must(traceChart(SHEET, text, [CHART]))
      const at = { bar: 0, voice: 0, event: 0, row: 0 }
      const words = [{ at, shown: 'Holi', wasJoined: false, to: 'Holy', isJoined: false }]
      const changed = traced.change({ chords: [{ bar: 0, index: 1, to: 'Am' }], words })
      const sheet = song({
        uuid: 'sheet',
        variantOf: 'chart',
        importSource: 'songselect-lead-sheet',
        chordproFileId: 'sheet-file',
        generator: 1,
      })
      const chart = song({ uuid: 'chart', importSource: 'songselect' })
      const device = database(
        [chart, sheet],
        [
          chartRecord(),
          chartRecord({ id: 'sheet-file', content: changed.text, base: text, editedFrom: 'then' }),
        ],
        [scoreOf('sheet', writeMusicXml(withFixes(SHEET, changed)))]
      )
      const remake = async (score: Score) => {
        await attachLeadSheet(device.db, chart, sheetFor(score))
        const row = device.get('sheet')
        const record = must(device.state.charts.get(row.chordproFileId))
        return { record, score: must(readMusicXml(must(device.state.scores.get('sheet')).xml)) }
      }
      return { ...device, text, changed, remake }
    }

    it('has them put right again when the chart is made again from the same sheet', async () => {
      const { remake, changed, text, writes } = await fixed()
      const { record, score } = await remake(SHEET)
      assert.equal(record.content, changed.text)
      assert.equal(record.base, text)
      assert.notEqual(record.editedFrom, 'then')
      assert.deepEqual([score.fixes?.chords.length, score.fixes?.words.length], [1, 1])
      assert.equal(score.fixes?.unfit, undefined)
      // (and nothing is written once it is as it would be made)
      writes.length = 0
      await remake(SHEET)
      assert.ok(!writes.includes('saveLibraryBundle'))
    })

    it('counts them all where its chart is not found on the sheet', async () => {
      const { db, get, state } = await fixed()
      const sheet = sheetFor(SHEET)
      const other = derived({ generated: '{comment: VERSE}\n[E]Something [B]else' })
      await attachLeadSheet(db, get('chart'), { ...sheet, derived: other })
      const record = must(state.charts.get(get('sheet').chordproFileId))
      assert.equal(record.base, undefined)
      const score = must(readMusicXml(must(state.scores.get('sheet')).xml))
      assert.equal(score.fixes?.unfit, 2)
    })

    it('has those that still fit another reading of the sheet, and counts the others', async () => {
      const { remake } = await fixed()
      const { record, score } = await remake(
        sung(
          ['Holi', 'is'],
          [
            [0, 'G'],
            [2, 'Em'],
          ]
        )
      )
      assert.match(record.content, /\[G\]Holy is|\[G\]Holy \[Em\]is/)
      assert.equal(score.fixes?.unfit, 1)
      assert.deepEqual([score.fixes?.chords.length, score.fixes?.words.length], [0, 1])
    })

    it('needs none of them where the sheet is right by itself', async () => {
      const { remake } = await fixed()
      const { record, score } = await remake(
        sung(
          ['Holy', 'is'],
          [
            [0, 'G'],
            [2, 'Am'],
          ]
        )
      )
      assert.equal(score.fixes?.unfit ?? 0, 1)
      assert.equal(record.base, undefined)
    })
  })

  it('keeps an edit of the version, and puts the new text beside it', async () => {
    const { db, state, get } = database([song()])
    const { sheet: first } = await attachLeadSheet(db, song(), sheet())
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
    await attachLeadSheet(
      db,
      get('chart'),
      sheet({ generated: '{comment: VERSE}\n[A]Better', sheetKey: 'A' })
    )
    const row = get(first.uuid)
    const kept = state.charts.get(row.chordproFileId)
    assert.equal(kept?.content, 'EDITED')
    assert.match(kept?.base ?? '', /\{key: A\}[\s\S]*\[A\]Better$/)
    assert.equal(kept?.editedFrom, 'abc')
    assert.equal(row.key, 'F')
    assert.equal(row.contentHash, hashText('EDITED'))
  })
})

describe('the melody’s range in the lead sheet’s version', () => {
  const low = { low: 62, high: 74 }
  const rangeOf = (text?: string) => rangeOfChart(text as string)

  it('is the chart’s where the two are in one key, else what was read from the sheet', async () => {
    const ranged = CHART.replace('{key: G}', '{key: G}\n{x_chordless_range: G4-G5}')
    const same = database([song()], [chartRecord({ content: ranged })])
    const one = await attachLeadSheet(same.db, song(), sheet({}, NEW, low))
    assert.deepEqual(rangeOf(same.text(one.sheet)), { low: 67, high: 79 })
    const other = database([song()], [chartRecord({ content: ranged })])
    const two = await attachLeadSheet(other.db, song(), sheet({ sheetKey: 'D' }, NEW, low))
    assert.deepEqual(rangeOf(other.text(two.sheet)), low)
  })

  it('stays as a person set it when the same lead sheet comes again, and is read again from another', async () => {
    const { db, state, get, text } = database([song()])
    const { sheet: row } = await attachLeadSheet(db, song(), sheet({}, NEW, low))
    const record = state.charts.get(row.chordproFileId) as ChordProRecord
    state.charts.set(record.id, {
      ...record,
      content: withRange(record.content, { low: 60, high: 72 }, 'G'),
    })
    await attachLeadSheet(db, get('chart'), sheet({}, NEW, low))
    assert.deepEqual(rangeOf(text(get(row.uuid))), { low: 60, high: 72 })
    await attachLeadSheet(db, get('chart'), sheet({}, 'newer', low))
    assert.deepEqual(rangeOf(text(get(row.uuid))), low)
  })
})

describe('pairOf', () => {
  const made = song({
    uuid: 'sheet',
    variantOf: 'chart',
    isDefault: false,
    importSource: LEAD_SHEET_SOURCE,
  })
  const uuids = async (songs: SongRecord[], of: SongRecord) => {
    const { chart, sheet: row } = await pairOf(database(songs).db, of)
    return [chart?.uuid, row?.uuid]
  }

  it('finds the other one of the two, whichever hangs on which', async () => {
    assert.deepEqual(await uuids([song(), made], song()), ['chart', 'sheet'])
    assert.deepEqual(await uuids([song(), made], made), ['chart', 'sheet'])
    const main = { ...made, variantOf: null, isDefault: true }
    const chart = song({ variantOf: 'sheet', isDefault: false })
    assert.deepEqual(await uuids([main, chart], chart), ['chart', 'sheet'])
    assert.deepEqual(await uuids([main, chart], main), ['chart', 'sheet'])
  })

  it('finds none for a song with one version, or for a person’s version', async () => {
    const mine = song({ uuid: 'mine', variantOf: 'chart', isDefault: false, importSource: '' })
    assert.deepEqual(await uuids([song(), mine], song()), ['chart', undefined])
    assert.deepEqual(await uuids([song(), mine, made], mine), ['mine', undefined])
    assert.deepEqual(await uuids([made], made), [undefined, 'sheet'])
  })

  it('takes the chart the detector has looked at, then the oldest, of several that hang on a lead sheet’s version', async () => {
    const main = { ...made, variantOf: null, isDefault: true }
    const first = song({ uuid: 'a', variantOf: 'sheet', isDefault: false })
    const second = song({ uuid: 'b', variantOf: 'sheet', isDefault: false })
    assert.deepEqual(await uuids([main, second, first], main), ['a', 'sheet'])
    assert.deepEqual(await uuids([main, second, first], second), ['b', undefined])
    const looked = { ...second, detection: DETECTION }
    assert.deepEqual(await uuids([main, first, looked], main), ['b', 'sheet'])
  })
})
