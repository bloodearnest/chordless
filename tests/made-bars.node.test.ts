/** The bars of the sections of a chart that was made from a lead sheet: those it was written from, with nothing looked for (src/js/chart/made-bars.ts) */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { barsOfMade } from '../src/js/chart/made-bars.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import type { Score } from '../src/js/score/score.ts'
import { bar, measure as m, melodyOf, note } from './score-build.ts'

/** The bars of each section of the chart that a sheet makes, by its name */
const barsOfChart = (sheet: Score, options: { lastRowLastPass?: boolean } = {}) => {
  const { sections } = new ChordProParser().parse(sheetChart(sheet, null, { key: 'C', ...options }))
  const bars = barsOfMade(sheet, sections, () => !options.lastRowLastPass)
  return Object.fromEntries(sections.map((section, i) => [section.label, bars[i]]))
}
/** A bar of one note, with a word for each row */
const sung = (syllables: string[], chord: string, over: object = {}) =>
  bar([note('C', 4, { duration: 4, syllables })], { chords: [{ start: 0, text: chord }], ...over })
const ending = (label: string) => ({ ending: { label, start: true, stop: true, closed: true } })

describe('the bars of a chart made from a lead sheet', () => {
  it('are its boxes’, each instrumental its own though they are alike', () => {
    const sheet = melodyOf('Song', [
      m(1, ['C4:4'], { section: 'INTRO', chords: [[0, 'C']] }),
      m(2, ['C4:4'], { chords: [[0, 'F']] }),
      m(3, ['C4:4:Holy'], { section: 'VERSE', chords: [[0, 'C']] }),
      m(4, ['C4:4:Lord'], { chords: [[0, 'F']] }),
      // (the same chords, and a bar more: found by its chords it was drawn with the intro's or the verse's bars)
      m(5, ['C4:4'], { section: 'INSTRUMENTAL', chords: [[0, 'C']] }),
      m(6, ['C4:4'], { chords: [[0, 'F']] }),
      m(7, ['C4:4'], { barline: 'final' }),
    ])
    assert.deepEqual(barsOfChart(sheet), {
      INTRO: [0, 1],
      VERSE: [2, 3],
      INSTRUMENTAL: [4, 5, 6],
    })
  })

  it('are those of its own row’s time through a repeat', () => {
    const sheet = melodyOf('Song', [
      sung(['One', 'Two'], 'C', { section: 'VERSE 1 & 2', repeatStart: true }),
      sung(['end'], 'G', { barline: 'repeat-end', ...ending('1') }),
      sung(['done', 'close'], 'F', { ...ending('2') }),
      sung(['Sing'], 'C', { section: 'CHORUS', barline: 'final' }),
    ])
    assert.deepEqual(barsOfChart(sheet), { 'VERSE 1': [0, 1], 'VERSE 2': [0, 2], CHORUS: [3] })
  })

  it('begin with the first words, which are before the first box and in its section', () => {
    const sheet = melodyOf('Song', [
      m(1, ['C4:2:Oh', 'C4:2:come'], { chords: [[0, 'G']] }),
      m(2, ['C4:4:Holy'], { section: 'VERSE', chords: [[0, 'C']] }),
      m(3, ['C4:4:Sing'], { section: 'CHORUS', chords: [[0, 'F']], barline: 'final' }),
    ])
    assert.deepEqual(barsOfChart(sheet), { VERSE: [0, 1], CHORUS: [2] })
  })

  it('are found on a sheet that names no box, which the song’s own chart did', () => {
    const sheet = melodyOf('Song', [
      m(1, ['C4:4:Holy'], { chords: [[0, 'C']] }),
      m(2, ['C4:4:Lord'], { chords: [[0, 'F']] }),
      m(3, ['C4:4:Sing'], { chords: [[0, 'G']], barline: 'final' }),
    ])
    const sections = [
      { label: 'Verse', part: { bar: 1, row: 1 } },
      { label: null, part: { bar: 3, row: 1 } },
    ]
    assert.deepEqual(
      barsOfMade(sheet, sections, () => true),
      [[0, 1], [2]]
    )
  })

  it('are the box’s for a row of words that is not there any more, and unknown for what says no part', () => {
    const sheet = melodyOf('Song', [
      m(1, ['C4:4:Holy'], { section: 'VERSE', chords: [[0, 'C']] }),
      m(2, ['C4:4:Lord'], { chords: [[0, 'F']], barline: 'final' }),
    ])
    const sections = [
      { label: 'VERSE 4', part: { bar: 1, row: 4 } },
      { label: 'Tag', part: undefined },
    ]
    assert.deepEqual(
      barsOfMade(sheet, sections, () => true),
      [[0, 1], undefined]
    )
    assert.deepEqual(
      barsOfMade(sheet, [{ label: 'Tag', part: undefined }], () => true),
      [undefined]
    )
  })
})
