/** Changing the words of a song on its lead sheet (src/js/score/sheet-words.ts): what is typed for one, and where it goes */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import type { Score } from '../src/js/score/score.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { traceChart } from '../src/js/score/sheet-chords.ts'
import {
  changeLine,
  fitTo,
  markChart,
  type SyllableChange,
  withHyphens,
  withWordsOf,
  wordsOfLine,
} from '../src/js/score/sheet-words.ts'
import { markOf, syllableAt, syllableId } from '../src/js/score/syllable-marks.ts'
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
/** What is to be changed for a line to be as it is typed */
const put = (words: Old[], typed: string): SyllableChange[] => {
  const changes = changeLine(typed, words)
  assert.ok(Array.isArray(changes), JSON.stringify(changes))
  return changes.flatMap(({ syllables }) => syllables)
}
type Old = Parameters<typeof changeLine>[1][number]
/** Words of a line on notes of their own, as they are typed */
const line = (text: string): Old[] => {
  let event = 0
  return text.split(' ').map(word => {
    const parts = word.split('-')
    return { parts, at: parts.map(() => ({ bar: 0, voice: 0, event: event++, row: 0 })) }
  })
}
const notesOf = (typed: string, words: Old[]) =>
  put(words, typed).map(({ at, to, isJoined }) => `${at.event} ${to}${isJoined ? '-' : ''}`)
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
    assert.equal(trace().change(NONE).text, text)
    assert.deepEqual(trace().change(NONE).score, sheet)
  })

  it('are changed in the text and the sheet, which keeps its own capitals and commas', () => {
    const traced = trace()
    const words = put(wordsIn(traced), 'Bless-ing falls Here Glo-ry falls down Shout')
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

  it('are found again after they are changed, by the sheet that the version was made from', () => {
    const traced = trace()
    const words = put(wordsIn(traced), 'Wa-ter falls Here Glory falls down Sing')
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
    const back = again.change({
      chords: [],
      words: put(wordsIn(again), 'Water falls Power Glory falls down Sing'),
    })
    assert.match(back.text, /Power/)
  })

  it('can be joined or divided, on the chart and the sheet, with a chord between them, and are found again', () => {
    const traced = trace()
    const change = (typed: string) =>
      traced.change({ chords: [], words: put(wordsIn(traced), typed) })
    const parted = change('Mer cy falls Power Glo-ry falls-down Sing')
    assert.match(parted.text, /\[G\]Mer \[C\]cy falls/)
    assert.match(parted.text, /ry fallsdown/)
    assert.deepEqual(
      syllablesOf(parted.score).map(row => row.join('/')),
      ['Mer/Glo-', 'cy/ry', 'falls,/falls-', "pow'r/down"]
    )
    const again = trace(parted.score, parted.text, [sheet])
    const ids = (words: Old[]) => words.flatMap(({ at }) => at.map(syllableId))
    assert.deepEqual(ids(wordsIn(again)), ids(wordsIn(traced)))
    const back = again.change({
      chords: [],
      words: put(wordsIn(again).slice(0, 2), 'Mer-cy'),
    })
    assert.match(back.text, /\[G\]Mer\[C\]cy falls/)
    assert.deepEqual(syllablesOf(back.score)[0], ['Mer-', 'Glo-'])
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
})

describe('a line that is typed', () => {
  const words = line('Rip-ping through the vleil')

  it('has a hyphen where a word goes on to its next note, and is as it was without them too', () => {
    assert.equal(withHyphens(words), 'Rip-ping through the vleil')
    assert.equal(withHyphens([{ parts: ['', 'power'] }]), 'power')
    assert.deepEqual(changeLine('Rip-ping through the vleil', words), [])
    assert.deepEqual(changeLine('  Ripping  through the\nvleil ', words), [])
  })

  it('changes only the words that are others, each run of them by itself', () => {
    assert.deepEqual(notesOf('Rip-ping through the veil', words), ['4 veil'])
    assert.equal((changeLine('Tear-ing through the veil', words) as unknown[]).length, 2)
    assert.deepEqual(notesOf('Tear-ing through a veil', words), [
      '0 Tear-',
      '1 ing',
      '3 a',
      '4 veil',
    ])
  })

  it('joins words and divides them, where there are as many pieces as notes', () => {
    assert.deepEqual(notesOf('Rip-ping through the-vleil', words), ['3 the-', '4 vleil'])
    assert.deepEqual(notesOf('Rip ping through the vleil', words), ['0 Rip', '1 ping'])
    assert.deepEqual(notesOf('Rip-ping-through the vleil', words), [
      '0 Rip-',
      '1 ping-',
      '2 through',
    ])
  })

  it('divides a word typed with no hyphens as the old one was, where what changed is within a syllable', () => {
    assert.deepEqual(notesOf('ripping through the vleil', words), ['0 rip-', '1 ping'])
    const long = line('hal-le-lu-jah')
    assert.deepEqual(notesOf('hallelujaah', long), ['0 hal-', '1 le-', '2 lu-', '3 jaah'])
    assert.deepEqual(notesOf('haallelujah', long), ['0 haal-', '1 le-', '2 lu-', '3 jah'])
    // (between two, it could be of either)
    assert.deepEqual(changeLine('halleluljah', long), {
      kind: 'divide',
      text: 'halleluljah',
      notes: 4,
      pieces: 1,
    })
  })

  it('says which word it cannot place, and why', () => {
    const why = (typed: string) => {
      const problem = changeLine(typed, words)
      assert.ok(!Array.isArray(problem))
      const { kind, text, notes, pieces } = problem
      return [kind, text, notes, pieces]
    }
    assert.deepEqual(why('Tearing through the vleil'), ['divide', 'Tearing', 2, 1])
    assert.deepEqual(why('Mercifully through the vleil'), ['divide', 'Mercifully', 2, 1])
    assert.deepEqual(why('Rip-ping-ly through the vleil'), ['notes', 'Rip-ping-ly', 2, 3])
    assert.deepEqual(why('Rip-ping right through the vleil'), ['extra', 'right', 0, 1])
    assert.deepEqual(why('Rip-ping the vleil'), ['missing', 'through', 1, 0])
    assert.deepEqual(why(''), ['missing', 'Ripping through the vleil', 5, 0])
    assert.deepEqual(why('Rip-ping in to it all vleil'), ['notes', 'in to it all', 2, 4])
    for (const wrong of ['[G]', '{x', '#one', 'a|b', 'vleil-', '–'])
      assert.deepEqual(why(`Rip-ping through the ${wrong}`).slice(0, 2), ['word', wrong])
    // (a word that was there already is not looked at)
    assert.ok(Array.isArray(changeLine('– sing', [...line('–'), ...line('sin')])))
  })

  it('that has a word with no letters on a note asks where another in its place divides', () => {
    const odd = [{ parts: ['', 'power'], at: must(line('a-b')[0]).at }]
    assert.deepEqual(changeLine('powers', odd), {
      kind: 'divide',
      text: 'powers',
      notes: 2,
      pieces: 1,
    })
  })
})
