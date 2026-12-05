import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ChordProRecord, ScoreRecord, SongRecord } from '../src/js/data-types.ts'
import type { ChordlessDB } from '../src/js/db.ts'
import { refreshDetection, sectionShowsSheet } from '../src/js/detection-gate.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { measure, melodyOf } from './score-build.ts'

const found = (over: Record<string, unknown> = {}) => ({
  detector: 1,
  key: true,
  sections: [
    { label: 'Verse 1', differences: 0, variations: 3 },
    { label: 'Bridge', differences: 2, variations: 0 },
  ],
  ...over,
})

describe('sectionShowsSheet', () => {
  it('shows the views for a chart that has not been checked, as it did before', () => {
    assert.equal(sectionShowsSheet(null, 'Verse 1'), true)
    assert.equal(sectionShowsSheet(undefined, 'Verse 1'), true)
  })

  it('takes them from a section with a difference, and leaves them to the rest', () => {
    assert.equal(sectionShowsSheet(found(), 'Bridge'), false)
    assert.equal(sectionShowsSheet(found(), 'Verse 1'), true)
  })

  it('leaves them to a section the detector did not name', () => {
    assert.equal(sectionShowsSheet(found(), 'Chorus'), true)
    assert.equal(sectionShowsSheet(found(), ''), true)
  })

  it('takes them from every section of a chart in another key than its sheet', () => {
    assert.equal(sectionShowsSheet(found({ key: false }), 'Verse 1'), false)
    assert.equal(sectionShowsSheet(found({ key: null }), 'Verse 1'), true)
  })

  it('reads what a row keeps carefully: a result of another shape takes nothing away', () => {
    assert.equal(sectionShowsSheet({ sections: 'none' }, 'Bridge'), true)
    assert.equal(sectionShowsSheet({ sections: [null, 5, { label: 'Bridge' }] }, 'Bridge'), true)
    assert.equal(
      sectionShowsSheet({ sections: [{ label: 'Bridge', differences: '2' }] }, 'Bridge'),
      true
    )
  })
})

describe('refreshDetection', () => {
  const xml = writeMusicXml(
    melodyOf(null, [
      measure(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'F4:1:the'], {
        section: 'VERSE',
        chords: [[0, 'C']],
      }),
      measure(2, ['G4:1:Lord', 'A4:1:God', 'B4:1:Al-', 'C5:1:mighty']),
    ])
  )
  const row = { uuid: 'row', chordproFileId: 'file' } as SongRecord
  const chart = (content: string): ChordProRecord => ({ id: 'file', content, contentHash: 'h' })
  const score = (text: string): ScoreRecord =>
    ({
      uuid: 'row',
      xml: text,
      key: 'C',
      createdDate: 'c',
      modifiedDate: 'm',
      contentHash: 'h',
    }) as ScoreRecord
  const database = (parts: { song?: SongRecord; score?: ScoreRecord; chart?: ChordProRecord }) => {
    let current = parts.song ? { ...parts.song } : undefined
    const db = {
      async getSong() {
        return current
      },
      async getScore() {
        return parts.score
      },
      async getChordPro() {
        return parts.chart
      },
      async updateSong(_uuid: string, change: (s: SongRecord) => unknown) {
        if (!current) return undefined
        const draft = { ...current }
        change(draft)
        current = draft
        return draft
      },
    } as unknown as ChordlessDB
    return { db, row: () => current }
  }

  it('keeps what the detector finds between the shown chart and its lead sheet', async () => {
    const { db, row: now } = database({
      song: row,
      score: score(xml),
      chart: chart('{key: C}\n{comment: Verse 1}\n[C]Holy is the Lord God Almighty'),
    })
    await refreshDetection(db, 'row')
    const detection = now()?.detection as {
      key: boolean
      sections: { label: string; differences: number }[]
    }
    assert.equal(detection.key, true)
    assert.deepEqual(
      detection.sections.map(s => [s.label, s.differences]),
      [['Verse 1', 0]]
    )
  })

  it('finds an edit that no longer agrees with its sheet', async () => {
    const { db, row: now } = database({
      song: row,
      score: score(xml),
      chart: chart('{key: D}\n{comment: Verse 1}\n[D]Holy is the Lord God Almighty'),
    })
    await refreshDetection(db, 'row')
    assert.equal(((now()?.detection ?? {}) as { key?: boolean }).key, false)
  })

  it('records none for a chart with no words to compare', async () => {
    const { db, row: now } = database({
      song: { ...row, detection: found() },
      score: score(xml),
      chart: chart('{title: x}'),
    })
    await refreshDetection(db, 'row')
    assert.equal(now()?.detection, null)
  })

  it('leaves a row with no lead sheet, no chart, no record, or a lead sheet that cannot be read, as it is', async () => {
    const before = { ...row, detection: found() }
    for (const parts of [
      { song: before, chart: chart('x') },
      { song: before, score: score(xml) },
      { score: score(xml), chart: chart('x') },
      { song: before, score: score('not xml'), chart: chart('{comment: A}\nHoly is the Lord') },
    ]) {
      const { db, row: now } = database(parts)
      await refreshDetection(db, 'row')
      assert.deepEqual(now(), parts.song)
    }
  })
})
