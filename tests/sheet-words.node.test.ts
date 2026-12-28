/** Changing the words of a song on its lead sheet (src/js/sheet-words.ts): what is typed for one, and where it goes */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Score } from '../src/js/score.ts'
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { readMusicXml } from '../src/js/score-musicxml-read.ts'
import { sheetChart } from '../src/js/sheet-chart.ts'
import { traceChart } from '../src/js/sheet-chords.ts'
import {
  divide,
  fitTo,
  markChart,
  type WordChange,
  withWordsOf,
  wordId,
  wordsOfLine,
} from '../src/js/sheet-words.ts'
import { markOf, syllableAt } from '../src/js/syllable-marks.ts'
import { must } from './must.ts'
import { measure, melodyOf } from './score-build.ts'

const HEAD = '{title: Mercy}\n{key: G}\n\n'

/** Two verses over the same bar, and a chorus: the sheet writes its capitals and commas, and one word with an elision */
const sheet = melodyOf(null, [
  measure(1, ['G4:1:Mer-', 'G4:1:cy', 'G4:1:falls,', "G4:1:pow'r"], {
    section: 'VERSE 1 & 2',
    repeatStart: true,
    barline: 'repeat-end',
    chords: [
      [0, 'G'],
      [1, 'C'],
    ],
  }),
  measure(2, ['B4:4:Sing.'], { section: 'CHORUS', chords: [[0, 'D']] }),
])
for (const [i, word] of ['Glo-', 'ry', 'falls', 'down'].entries()) {
  const note = sheet.measures[0]?.voices[0]?.[i]
  if (note?.kind === 'note') note.syllables[1] = word
}
const CHART =
  '{comment: Verse 1}\nmercy falls\npower\n{comment: Verse 2}\nGlory falls down\n{comment: Chorus}\nSing'
const text = HEAD + sheetChart(sheet, CHART, { key: 'G' })

const trace = (score: Score = sheet, chart = text, sheets?: Score[]) =>
  must(traceChart(score, chart, [CHART], sheets))
const NONE = { chords: [], words: [] }
const wordsIn = (traced: ReturnType<typeof trace>) => {
  const { text, places } = must(traced.change(NONE).words)
  return text
    .split('\n')
    .filter(line => line && !line.startsWith('{'))
    .flatMap(line => wordsOfLine(line.replace(/\[[^\]]*\]/g, ''), places))
}
/** Put a word in the place of the one that is shown as this */
function put(traced: ReturnType<typeof trace>, shown: string, to: string[]): WordChange {
  const { at, parts } = must(wordsIn(traced).find(({ parts }) => parts.join('') === shown))
  return { word: at, shown: parts, to }
}
const syllablesOf = (score: Score, bar = 0) =>
  must(score.measures[bar])
    .voices.flat()
    .flatMap(each => (each.kind === 'note' ? [each.syllables] : []))

describe('the words of a chart, on its sheet', () => {
  it('are each on its notes, one that is spelt as the chart has it too', () => {
    const words = wordsIn(trace())
    assert.deepEqual(
      words.map(({ parts }) => parts.join('|')),
      ['Mer|cy', 'falls', 'Power', 'Glo|ry', 'falls', 'down', 'Sing']
    )
    assert.deepEqual(must(words[2]).at, [{ bar: 0, voice: 0, event: 3, row: 0 }])
    assert.equal(wordId(must(words[3]).at), 'word 0/0/0/1')
    assert.equal(trace().change(NONE).text, text)
    assert.deepEqual(trace().change(NONE).score, sheet)
  })

  it('are changed in the text and the sheet, which keeps its own capitals and commas', () => {
    const traced = trace()
    const words = [
      put(traced, 'Mercy', ['Bless', 'ing']),
      put(traced, 'Power', ['Here']),
      put(traced, 'Sing', ['Shout']),
    ]
    const { text: changed, score } = traced.change({ chords: [], words })
    assert.match(changed, /\[G\]Bless\[C\]ing falls\nHere/)
    assert.match(changed, /\[D\]Shout/)
    assert.deepEqual(syllablesOf(score), [
      ['Bless-', 'Glo-'],
      ['ing', 'ry'],
      ['falls,', 'falls'],
      ['here', 'down'],
    ])
    assert.deepEqual(syllablesOf(score, 1), [['Shout.']])
    assert.deepEqual(syllablesOf(must(readMusicXml(writeMusicXml(score)))), syllablesOf(score))
  })

  it('are found again after they are changed, by the sheet that the variant was made from', () => {
    const traced = trace()
    const words = [put(traced, 'Mercy', ['Wa', 'ter']), put(traced, 'Power', ['Here'])]
    const chords = [{ bar: 0, index: 1, to: null }]
    const { text: changed, score } = traced.change({ chords, words })
    const again = trace(score, changed, [sheet, score])
    assert.deepEqual(
      wordsIn(again).map(({ at }) => at),
      wordsIn(traced).map(({ at }) => at)
    )
    assert.deepEqual(again.chords, [
      { bar: 0, index: 0 },
      { bar: 0, index: 0 },
      { bar: 1, index: 0 },
    ])
    const back = again.change({ chords: [], words: [put(again, 'Here', ['Power'])] })
    assert.match(back.text, /Power/)
  })

  it('are not looked for on a sheet with other notes, and its chords are found where its words are not', () => {
    const other = { ...sheet, measures: sheet.measures.slice(1) }
    assert.equal(traceChart(sheet, text, [CHART], [other]), null)
    const typed = text.replace('falls down', 'comes down')
    const traced = trace(sheet, typed)
    assert.equal(traced.change(NONE).words, null)
    assert.equal(traced.change(NONE).text, typed)
  })

  it('are matched one by one: a chart with others, or a chord in another place, is not marked', () => {
    const none = () => ''
    const made = `[G]${markOf(0)}Red ${markOf(1)}sky`
    assert.equal(markChart('[G]red\nsky,', made, none), `[G]${markOf(0)}red\n${markOf(1)}sky,`)
    assert.equal(markChart('[G]Red', made, none), null)
    assert.equal(markChart('Red [G]sky', made, none), null)
    assert.equal(markChart('[G]Red sun', made, none), null)
    assert.equal(markChart('[G]red – sky', made, none), `[G]${markOf(0)}red – ${markOf(1)}sky`)
    // (one with no mark is on no note)
    assert.equal(markChart('[G]Red sky', `[G]Red ${markOf(1)}sky`, none), `[G]Red ${markOf(1)}sky`)
    assert.deepEqual(wordsOfLine('Red', []), [{ parts: [], at: [] }])
  })
})

describe('another sheet’s words', () => {
  const bar = (...notes: string[]) => melodyOf(null, [measure(1, notes, {})])
  it('are put on the same notes, and only on those', () => {
    const own = bar('G4:2:Red', 'r:1', 'A4:1:sky')
    const words = must(withWordsOf(own, bar('C4:2:Blue', 'r:1', 'C4:1:sea')))
    assert.deepEqual(syllablesOf(words), [['Blue'], ['sea']])
    assert.equal(withWordsOf(own, bar('G4:2:Red', 'A4:2:sky')), null)
    const { voices } = must(own.measures[0])
    const parted = { ...must(own.measures[0]), voices: must(voices[0]).map(each => [each]) }
    assert.equal(withWordsOf(own, { ...own, measures: [parted] }), null)
  })

  it('can be in a row that this one has none in', () => {
    const own = bar('G4:4:Red')
    assert.equal(syllableAt(own, { bar: 0, voice: 0, event: 0, row: 0 }), 'Red')
    assert.equal(syllableAt(own, { bar: 0, voice: 0, event: 0, row: 3 }), '')
  })
})

describe('a word that is typed', () => {
  it('takes the capital and the marks of each place, but for those that were changed', () => {
    assert.equal(fitTo('Shout', 'Sing', 'sing,'), 'shout,')
    assert.equal(fitTo('shout', 'sing', 'Sing'), 'Shout')
    assert.equal(fitTo('Shout', 'sing', 'sing'), 'Shout')
    assert.equal(fitTo('sing!', 'sing', 'sing,'), 'sing!')
    assert.equal(fitTo('“sing', 'sing', '(sing'), '“sing')
    assert.equal(fitTo('sing', '', '…'), 'sing…')
  })

  it('is one word, that a chart can hold', () => {
    for (const typed of ['', '  ', 'two words', '…', '[G]', '{x', '#one', 'a|b', 'mer-'])
      assert.equal(divide(typed, ['a']), 'word', typed)
    assert.deepEqual(divide(' heaven ', ['God']), ['heaven'])
    assert.deepEqual(divide('ever-present', ['God']), ['ever-present'])
  })

  it('is divided as the old one was, where what changed is within a syllable', () => {
    assert.deepEqual(divide('Mercy', ['mer', 'cy']), ['Mer', 'cy'])
    assert.deepEqual(divide('mercyy,', ['mer', 'cy']), ['mer', 'cyy,'])
    assert.deepEqual(divide('hallelujaah', ['hal', 'le', 'lu', 'jah']), ['hal', 'le', 'lu', 'jaah'])
    // (between two, it could be of either)
    assert.equal(divide('halleluljah', ['hal', 'le', 'lu', 'jah']), 'divide')
    assert.deepEqual(divide('tommorrow', ['to', 'mor', 'row']), ['to', 'mmor', 'row'])
  })

  it('is divided at its hyphens, and otherwise asked about', () => {
    assert.deepEqual(divide('bless-ing', ['mer', 'cy']), ['bless', 'ing'])
    assert.equal(divide('bless-ed-ness', ['mer', 'cy']), 'notes')
    assert.equal(divide('love-', ['mer', 'cy']), 'word')
    assert.equal(divide('blessing', ['mer', 'cy']), 'divide')
    assert.equal(divide('mercifully', ['mer', 'cy']), 'divide')
    assert.equal(divide('mercy', ['', 'mercy']), 'divide')
    // (a hyphen it had already divides nothing)
    assert.deepEqual(divide('well-knownn', ['well-', 'known']), ['well', 'knownn'])
    assert.deepEqual(divide('a-b-c', ['a-', 'b']), ['a-', 'b-c'])
  })
})
