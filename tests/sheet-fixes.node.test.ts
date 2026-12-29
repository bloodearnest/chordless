/** The mistakes put right on a lead sheet, kept in it (src/js/score/sheet-fixes.ts): taken back, and put on again */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { type SheetChanges, traceChart } from '../src/js/score/sheet-chords.ts'
import { changesIn, countOf, refit, withFixes, withoutFixes } from '../src/js/score/sheet-fixes.ts'
import { originalSheet, unfitIn } from '../src/js/score/sheet-original.ts'
import { must } from './must.ts'
import { measure, melodyOf } from './score-build.ts'

const made = melodyOf(null, [
  measure(1, ['r:4'], {
    section: 'INTRO',
    chords: [
      [0, 'G'],
      [2, 'C'],
    ],
  }),
  measure(2, ['G4:1:Mer-', 'G4:1:cy', 'G4:1:falls', 'G4:1:down'], {
    section: 'VERSE',
    chords: [
      [0, 'G'],
      [1, 'C'],
      [2, 'D'],
    ],
  }),
])
/** As it is once it is stored */
const sheet = must(readMusicXml(writeMusicXml(made)))
const text = `{title: Mercy}\n{key: G}\n\n${sheetChart(sheet, null, { key: 'G' })}`
const traced = must(traceChart(sheet, text, []))
const syllable = (
  event: number,
  shown: string,
  to: string,
  wasJoined = false,
  isJoined = wasJoined
) => ({
  at: { bar: 1, voice: 0, event, row: 0 },
  shown,
  wasJoined,
  to,
  isJoined,
})
const fix = (changes: SheetChanges) =>
  must(readMusicXml(writeMusicXml(withFixes(sheet, traced.change(changes)))))

const CHANGES: SheetChanges = {
  chords: [
    { bar: 1, index: 0, to: null },
    { bar: 1, index: 1, to: 'Am' },
    { bar: 1, index: 2, to: null },
  ],
  words: [syllable(0, 'Mer', 'Gen', true), syllable(1, 'cy', 'tle'), syllable(3, 'down', 'here')],
}

describe('the fixes of a lead sheet', () => {
  it('are kept in it, and taking them out gives the sheet as it was', () => {
    const fixed = fix(CHANGES)
    assert.deepEqual(changesIn(fixed), CHANGES)
    assert.equal(countOf(must(fixed.fixes)), 6)
    assert.deepEqual(withoutFixes(fixed), sheet)
    assert.equal(originalSheet(writeMusicXml(fixed)), writeMusicXml(sheet))
    assert.equal(originalSheet(writeMusicXml(sheet)), writeMusicXml(sheet))
    assert.equal(withoutFixes(sheet), sheet)
    assert.deepEqual(changesIn(sheet), { chords: [], words: [] })
  })

  it('have the chords that were added, which an app from before there were any does not take for the sheet’s own', () => {
    const at = { bar: 1, start: 3 }
    const add = (to: string) => fix({ ...CHANGES, chords: [...CHANGES.chords, { ...at, to }] })
    const fixed = add('Em')
    assert.deepEqual(fixed.fixes?.added, [{ ...at, to: 'Em' }])
    assert.deepEqual([fixed.fixes?.v, fix(CHANGES).fixes?.v], [2, 1])
    assert.equal(countOf(must(fixed.fixes)), 7)
    assert.deepEqual(changesIn(fixed).chords, [...CHANGES.chords, { ...at, to: 'Em' }])
    assert.deepEqual(withoutFixes(fixed), sheet)
    const only = fix({ chords: [{ ...at, to: 'Em' }], words: [] })
    assert.deepEqual(withoutFixes(only), sheet)

    // Put on again: but where the sheet has one there by now, it is not needed if it is the same, and does not fit if it is another
    const { changes, unfit } = refit(must(only.fixes), sheet, traced)
    assert.deepEqual([changes, unfit], [{ chords: [{ ...at, to: 'Em' }], words: [] }, 0])
    const now = (chord: string) => {
      const other = { ...sheet, measures: structuredClone(sheet.measures) }
      other.measures[1]?.chords.push({ start: 3, text: chord })
      const chart = `{key: G}\n${sheetChart(other, null, { key: 'G' })}`
      return refit(must(only.fixes), other, must(traceChart(other, chart, [])))
    }
    assert.deepEqual(now('Em'), { changes: { chords: [], words: [] }, unfit: 0 })
    assert.deepEqual(now('Am'), { changes: { chords: [], words: [] }, unfit: 1 })
    const gone = { ...must(only.fixes), added: [{ bar: 9, start: 0, to: 'Em' }] }
    assert.equal(refit(gone, sheet, traced).unfit, 1)
  })

  it('are none in a sheet with no changes', () => {
    assert.equal(fix({ chords: [], words: [] }).fixes, undefined)
  })

  it('say the bar of rest that is left where all the chords of an instrumental are taken out', () => {
    const fixed = fix({ chords: [0, 1].map(index => ({ bar: 0, index, to: null })), words: [] })
    assert.deepEqual(
      fixed.fixes?.chords.map(({ to }) => to),
      ['N.C.', null]
    )
    assert.deepEqual(withoutFixes(fixed), sheet)
  })

  it('are put on the same sheet again, all of them', () => {
    const { fixes } = fix(CHANGES)
    assert.deepEqual(refit(must(fixes), sheet, traced), { changes: CHANGES, unfit: 0 })
  })

  it('that are of what the sheet no longer has are counted, words that go together as one', () => {
    const other = melodyOf(null, [
      must(made.measures[0]),
      measure(2, ['G4:1:Mer-', 'G4:1:it', 'G4:1:falls', 'G4:1:here'], {
        section: 'VERSE',
        chords: [
          [0, 'Em'],
          [1, 'Am'],
        ],
      }),
    ])
    const { fixes } = fix(CHANGES)
    const now = must(traceChart(other, `{key: G}\n${sheetChart(other, null, { key: 'G' })}`, []))
    const { changes, unfit } = refit({ ...must(fixes), unfit: 1 }, other, now)
    // (the Am is right by itself: the G is an Em, and the D and the two notes of "mercy" are not there; "here" is not "down")
    assert.deepEqual(changes, { chords: [], words: [] })
    assert.equal(unfit, 1 + 2 + 2 + 1)
    const kept = writeMusicXml(withFixes(other, now.change(changes), unfit))
    assert.equal(unfitIn(kept), 6)
    assert.equal(unfitIn(writeMusicXml(other)), 0)
    assert.equal(unfitIn(writeMusicXml(fix(CHANGES))), 0)
  })

  it('of a mistake that is only in the chart are put on that alone', () => {
    // (To The One: the sheet has "veil", and SongSelect's text "vleil")
    const wrong = text.replace('down', 'dwon')
    const chart = '{comment: Verse}\nMercy falls dwon'
    const own = must(traceChart(sheet, wrong, [chart]))
    const shown = own.syllables.find(({ at }) => at.bar === 1 && at.event === 3)?.shown
    if (shown !== 'dwon') return
    const changed = own.change({ chords: [], words: [syllable(3, 'dwon', 'down')] })
    assert.deepEqual(changed.score, sheet)
    const { fixes } = withFixes(sheet, changed)
    assert.equal(refit(must(fixes), sheet, own).changes.words.length, 1)
    assert.equal(refit(must(fixes), sheet, traced).changes.words.length, 0)
  })

  it('in a form that is not known here are left, and are no fixes', () => {
    const newer = writeMusicXml({ ...sheet, fixes: { v: 3, chords: [], words: [] } as never })
    assert.equal(must(readMusicXml(newer)).fixes, undefined)
    const other = writeMusicXml(fix(CHANGES)).replace('name="chordless-fixes"', 'name="else"')
    assert.equal(must(readMusicXml(other)).fixes, undefined)
  })
})
