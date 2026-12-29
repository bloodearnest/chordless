/**
 * A lead sheet that names none of its sections, read with its chart's names over them (src/js/score/sheet-names.ts, docs/RECONCILE.md, "A
 * sheet that names no sections"): a box where each of the chart's sections is on it by its words, or, where they do not say, the sheet
 * as it is.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import type { Score, ScoreMeasure } from '../src/js/score/score.ts'
import { namedByChart } from '../src/js/score/sheet-names.ts'
import { bar, melodyOf, note, rest } from './score-build.ts'

/** Bars of two notes: each text a row's words, two to a bar, "-" for a note with none */
const sung = (...rows: string[]): ScoreMeasure[] => {
  const words = rows.map(row => row.split(' ').map(word => (word === '-' ? '' : word)))
  const bars = Math.ceil(Math.max(...words.map(row => row.length)) / 2)
  return Array.from({ length: bars }, (_, k) =>
    bar(
      [0, 1].map(i =>
        note('C', 4, { start: i * 2, duration: 2, syllables: words.map(r => r[k * 2 + i] ?? '') })
      )
    )
  )
}
const played = (bars: number) =>
  Array.from({ length: bars }, () => bar([rest({ duration: 4, wholeMeasure: true })]))
const sheetOf = (...parts: ScoreMeasure[][]) =>
  melodyOf(
    'Song',
    parts.flat().map((measure, i) => ({ ...measure, number: i + 1 }))
  )
const chartOf = (...sections: [label: string | null, words: string][]) =>
  sections.map(([label, words]) => `${label ? `{comment: ${label}}\n` : ''}${words}\n`).join('\n')
/** The names over the bars, by the bar's number */
const boxes = (score: Score) =>
  score.measures.flatMap(({ section, number }) => (section ? [`${number} ${section}`] : []))

const V1 = 'baco bado bafo bago'
const V2 = 'daco dado dafo dago'
const V3 = 'faco fado fafo fago'
const CH = 'caco cado cafo cago'

describe('a sheet that names none of its sections', () => {
  test('has the chart’s name over the bar each section’s words start in, and is not itself changed', () => {
    const score = sheetOf(sung(V1), sung(CH), sung(V2))
    const named = namedByChart(score, chartOf(['Verse 1', V1], ['Chorus', CH], ['Verse 2', V2]))
    assert.deepEqual(boxes(named), ['1 Verse 1', '3 Chorus', '5 Verse 2'])
    assert.deepEqual(boxes(score), [])
  })

  test('reads the words of small print among the others, where they are sung', () => {
    // (the last word of the second verse is on a cue note, in a voice of its own)
    const second = sung('dafo -')[0] as ScoreMeasure
    second.voices.push([note('E', 4, { start: 2, duration: 2, cue: true, syllables: ['dago'] })])
    const score = sheetOf(sung(V1), sung(CH), sung('daco dado'), [second])
    const chart = chartOf(['Verse 1', V1], ['Chorus', CH], ['Verse 2', V2])
    assert.deepEqual(boxes(namedByChart(score, chart)), ['1 Verse 1', '3 Chorus', '5 Verse 2'])
  })

  test('has one box for verses that are rows under the same notes, named for them all', () => {
    const score = sheetOf(sung(V1, V2), sung(CH), sung(V3))
    const chart = chartOf(['Verse 1', V1], ['Chorus', CH], ['Verse 2', V2], ['Verse 3', V3])
    assert.deepEqual(boxes(namedByChart(score, chart)), [
      '1 Verse 1 & Verse 2',
      '3 Chorus',
      '5 Verse 3',
    ])
  })

  test('has a section that starts with a pickup named from the bar after it', () => {
    const pickup = { start: 3, duration: 1 }
    const score = sheetOf(
      [bar([note('C', 4, { duration: 1, syllables: ['baco'] })], { full: false, length: 1 })],
      sung('bado bafo bago'),
      [bar([rest({ duration: 3 }), note('C', 4, { ...pickup, syllables: ['caco'] })])],
      sung('cado cafo cago -')
    )
    const named = namedByChart(score, chartOf(['Verse', V1], ['Chorus', CH]))
    assert.deepEqual(boxes(named), ['2 Verse', '5 Chorus'])
  })

  test('has a section named each time the sheet writes it out, and once where the chart writes it again', () => {
    const score = sheetOf(sung(V1), sung(CH), sung(V2), sung(CH))
    const chart = chartOf(['Verse 1', V1], ['Chorus', CH], ['Verse 2', V2], ['Final Chorus', CH])
    assert.deepEqual(boxes(namedByChart(score, chart)), [
      '1 Verse 1',
      '3 Chorus',
      '5 Verse 2',
      '7 Chorus',
    ])
  })

  test('tells sections that begin with the same words apart by all of them', () => {
    const score = sheetOf(sung(`${CH} mamo memo`), sung(`${CH} zazo zezo`))
    const chart = chartOf(['Ending', `${CH} zazo zezo`], ['Chorus', `${CH} mamo memo`])
    assert.deepEqual(boxes(namedByChart(score, chart)), ['1 Chorus', '4 Ending'])
  })

  test('finds a long section and the short ones before and after it', () => {
    const long = `${CH} mamo memo mimo momo`
    const score = sheetOf(sung(V1), sung(long), sung(V2))
    const chart = chartOf(['Verse 1', V1], ['Chorus', long], ['Verse 2', V2])
    assert.deepEqual(boxes(namedByChart(score, chart)), ['1 Verse 1', '3 Chorus', '7 Verse 2'])
  })

  test('has a section whose words are not the song’s (chords only) over bars with none, as one without words', () => {
    const score = sheetOf(sung(V1), played(1), sung(CH))
    const solo = `{x_chordless_chords_only: yes}\n${V3}`
    const chart = chartOf(['Verse', V1], ['Instrumental', solo], ['Chorus', CH])
    assert.deepEqual(boxes(namedByChart(score, chart)), ['1 Verse', '3 Instrumental', '4 Chorus'])
  })

  test('finds a section where a word is one on the sheet and two in the chart, or two and one, or is left out or put in', () => {
    const score = sheetOf(sung('forever baco bado ne ver bago'), sung(`caco oh ${CH.slice(5)}`))
    const chart = chartOf(['Verse', 'for ever baco bado bi never bago'], ['Chorus', CH])
    assert.deepEqual(boxes(namedByChart(score, chart)), ['1 Verse', '4 Chorus'])
  })

  test('reads a word of more than one syllable, and one the chart splits for its chords, as one', () => {
    const score = sheetOf(sung('ba- co bado bafo bago -'), sung(CH))
    const chart = chartOf(['Verse', '[C]ba - [G]co bado bafo bago'], ['Chorus', CH])
    assert.deepEqual(boxes(namedByChart(score, chart)), ['1 Verse', '4 Chorus'])
  })

  test('has the chart’s sections without words over the bars with none where the chart writes them', () => {
    const score = sheetOf(played(1), sung(V1), played(2), sung(CH))
    const chart = chartOf(
      ['Intro', '[C] [G]'],
      ['Verse', V1],
      ['Instrumental', '[C] [G]'],
      ['Chorus', CH],
      // (no bars are left for this one: it is not on the sheet)
      ['Outro', '[C]']
    )
    assert.deepEqual(boxes(namedByChart(score, chart)), [
      '1 Intro',
      '2 Verse',
      '4 Instrumental',
      '6 Chorus',
    ])
  })

  test('counts what goes on from a section (`~~`) as that section', () => {
    const score = sheetOf(sung(V1), sung(V2), sung(CH))
    const chart = chartOf(['Verse', V1], ['~~', V2], ['Chorus', CH])
    assert.deepEqual(boxes(namedByChart(score, chart)), ['1 Verse', '5 Chorus'])
  })

  test('has a tempo or who sings over a bar, which is no name', () => {
    const score = sheetOf(sung(V1), sung(CH))
    const marked = {
      ...score,
      measures: score.measures.map((m, i) => (i ? m : { ...m, section: 'Men:' })),
    }
    const named = namedByChart(marked, chartOf(['Verse', V1], ['Chorus', CH]))
    assert.deepEqual(boxes(named), ['1 Verse', '3 Chorus'])
  })
})

describe('the sheet is left as it is', () => {
  const same = (score: Score, chart: string) => assert.equal(namedByChart(score, chart), score)
  const plain = sheetOf(sung(V1), sung(CH))

  test('where it names a section itself', () => {
    const named = melodyOf(
      'Song',
      plain.measures.map((measure, i) => (i ? measure : { ...measure, section: 'VERSE' }))
    )
    same(named, chartOf(['Verse', V1], ['Chorus', CH]))
  })

  test('where the chart names fewer than two sections, or one of its sections has no name or is two', () => {
    same(plain, chartOf(['Verse', `${V1}\n${CH}`]))
    same(plain, chartOf([null, V1], ['Chorus', CH]))
    same(plain, chartOf(['Verse 1 & 2', V1], ['Chorus', CH]))
  })

  test('where a section the chart sings is not on it, or it sings what the chart has not', () => {
    same(plain, chartOf(['Verse', V1], ['Chorus', CH], ['Bridge', V3]))
    // (a section that begins as one on the sheet does, and is another)
    same(plain, chartOf(['Verse', V1], ['Chorus', CH], ['Bridge', 'baco papo pepo pipo']))
    same(sheetOf(sung(V1), sung(CH), sung(V3)), chartOf(['Verse', V1], ['Chorus', CH]))
  })

  test('where sections sung to the same bars do not start together, or not from the first row', () => {
    same(sheetOf(sung(`${V1} ${CH}`, `- - ${V2} - -`)), chartOf(['A', V1], ['B', CH], ['C', V2]))
    same(sheetOf(sung(V1), sung('- - - -', CH)), chartOf(['Verse', V1], ['Chorus', CH]))
  })

  test('where the names of the rows of a box would not be read as those', () => {
    same(
      sheetOf(sung(V1, V2), sung(CH)),
      chartOf(['Verse 1', V1], ['Chorus', CH], ['Oh, Lord', V2])
    )
  })
})

describe('a sheet its chart was made from', () => {
  const score = sheetOf(sung(V1, V2), sung(CH), sung(V3))
  const chart = chartOf(['Verse 1', V1], ['Chorus', CH], ['Verse 2', V2], ['Verse 3', V3])
  const made = sheetChart(score, chart, { key: 'C' })

  test('has the names the chart made has, over the bars each section says it was made from', () => {
    const names = ['1 Verse 1 & Verse 2', '3 Chorus', '5 Verse 3']
    assert.deepEqual(boxes(namedByChart(score, made)), names)
    // (whatever its words are now, and with a section copied, and one added that is not of the sheet)
    const edited = `${made.replaceAll('caco', 'mimi')}\n${chartOf(['Tag', 'zazo zezo'])}`
    assert.deepEqual(boxes(namedByChart(score, `${edited}\n${edited}`)), names)
  })

  test('has its verses named where nothing gave it names, and is left as it is where they are only “Section”, as they were', () => {
    const none = sheetChart(score, null, { key: 'C' })
    assert.match(none, /\{comment: VERSE 1\}/)
    assert.deepEqual(boxes(namedByChart(score, none)), ['1 VERSE 1 & VERSE 2'])
    assert.equal(namedByChart(score, none.replaceAll('VERSE', 'Section')), score)
  })
})
