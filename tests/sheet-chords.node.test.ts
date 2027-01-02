/** Changing the chords of a song on its lead sheet (src/js/score/sheet-chords.ts): made-up sheets, and any sheet at all with any chords changed */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as fc from 'fast-check'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { sectionPlacements } from '../src/js/chart/section-bars.ts'
import { sheetChart } from '../src/js/chart/sheet-chart.ts'
import type { Score, ScoreMeasure } from '../src/js/score/score.ts'
import { writeMusicXml } from '../src/js/score/score-musicxml.ts'
import { readMusicXml } from '../src/js/score/score-musicxml-read.ts'
import { chartTexts } from '../src/js/score/score-section.ts'
import { type ChordChange, chordId, traceChart } from '../src/js/score/sheet-chords.ts'
import { must } from './must.ts'
import { type MeasureOptions, measure, melodyOf } from './score-build.ts'

const HEAD = '{title: Holy}\n{key: C}\n\n'

/** A bar of four quarter notes, sung to rows of four syllables ('_': none) */
function bar(number: number, options: MeasureOptions, ...rows: string[]): ScoreMeasure {
  const made = measure(
    number,
    [0, 1, 2, 3].map(() => 'C4:1:'),
    options
  )
  for (const [row, words] of rows.entries())
    words.split(' ').forEach((syllable, i) => {
      const event = made.voices[0]?.[i]
      if (event?.kind === 'note') event.syllables[row] = syllable === '_' ? '' : syllable
    })
  return made
}

const chartOf = (score: Score, chordpro: string | null = null, lastRowLastPass = false) =>
  HEAD + sheetChart(score, chordpro, { key: 'C', lastRowLastPass })

const trace = (score: Score, text = chartOf(score), charts: string[] = []) =>
  must(traceChart(score, text, charts))

/** Changes of chords alone */
const ofChords = (changes: ChordChange[]) => ({ chords: changes, words: [] })

/** The lines of a chart that are not directives */
const linesOf = (text: string) => text.split('\n').filter(line => line && !line.startsWith('{'))
const wordsOf = (text: string) => text.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ')
const chordsOf = (score: Score) => score.measures.map(({ chords }) => chords.map(c => c.text))

const song = melodyOf(null, [
  bar(1, { section: 'INTRO', chords: [[0, 'C']] }),
  bar(
    2,
    {
      section: 'VERSE 1 & 2',
      repeatStart: true,
      barline: 'repeat-end',
      chords: [
        [0, 'F'],
        [2, 'G'],
      ],
    },
    'Red and blue green',
    'Sun and moon star'
  ),
])

describe('a chord added to a lead sheet', () => {
  const G7 = (bar: number, start: number) => ({ bar, start, to: 'G7' })
  const add = (score: Score, ...changes: ChordChange[]) => trace(score).change(ofChords(changes))

  it('is on the syllable it was put on, in every verse, and in its place on the sheet', () => {
    const { score, text, chords } = add(song, G7(1, 1))
    assert.deepEqual(chordsOf(score), [['C'], ['F', 'G7', 'G']])
    assert.deepEqual(linesOf(text), [
      '[C]',
      '[F]Red [G7]and [G]blue green',
      '[F]Sun [G7]and [G]moon star',
    ])
    assert.equal(text, chartOf(score))
    assert.deepEqual(chords.map(chordId).slice(0, 4), ['0/0', '1/0', '1@1000', '1/1'])
    // (and is none once it is taken out)
    assert.equal(add(song, { ...G7(1, 1), to: null }).text, chartOf(song))
  })

  it('is on the next word in a verse that has none there, or after its last', () => {
    const gaps = (second: string) =>
      melodyOf(null, [
        bar(1, { section: 'VERSE 1 & 2', chords: [[0, 'F']] }, 'Red and blue green', second),
      ])
    assert.equal(linesOf(add(gaps('Sun _ moon star'), G7(0, 1)).text)[1], '[F]Sun [G7]moon star')
    assert.equal(linesOf(add(gaps('Sun moon _ _'), G7(0, 2)).text)[1], '[F]Sun moon [G7]')
  })

  it('is on the first word of a verse that starts after it', () => {
    const late = melodyOf(null, [
      bar(1, { section: 'VERSE 1 & 2', chords: [[3, 'F']] }, 'Red and blue green', '_ _ moon star'),
    ])
    assert.equal(linesOf(add(late, G7(0, 1)).text)[1], '[G7]moon [F]star')
  })

  it('is at the end of a line, where the next line starts with a chord of its own', () => {
    const lines = melodyOf(null, [
      bar(
        1,
        { section: 'VERSE 1 & 2', chords: [[0, 'F']] },
        'Red and blue green',
        'Sun and moon _'
      ),
      bar(2, { chords: [[0, 'C']] }, 'grass is high up', 'light is low down'),
    ])
    const chart =
      '{comment: Verse 1}\nRed and blue green\ngrass is high up\n\n{comment: Verse 2}\nSun and moon\nlight is low down\n'
    const { text } = trace(lines, chartOf(lines, chart), [chart]).change(ofChords([G7(0, 3)]))
    assert.deepEqual(linesOf(text), [
      '[F]Red and blue [G7]green',
      '[C]Grass is high up',
      '[F]Sun and moon [G7]',
      '[C]Light is low down',
    ])
  })

  it('has nowhere to go where the words are not found on the sheet', () => {
    assert.equal(trace(song).syllables.length, 8)
    const other = trace(song, chartOf(song).replace('Red', 'Rod'))
    assert.deepEqual([other.chords.length, other.syllables], [5, []])
  })

  it('is not in the section before, where it is on the words that lead into one', () => {
    const pickup = melodyOf(null, [
      bar(1, { section: 'VERSE', chords: [[0, 'F']] }, 'Red and blue green'),
      bar(2, { chords: [[0, 'C']] }, 'sky _ and then'),
      bar(3, { section: 'CHORUS', chords: [[0, 'G']] }, 'Sing it out loud'),
    ])
    const { text } = add(pickup, G7(1, 3))
    assert.equal(text.match(/\[G7\]/g)?.length, 1)
    assert.match(text, /\[G7\]then/)
  })

  it('is not in another ending, which does not come to its bar', () => {
    const ending = (label: string) => ({ label, start: true, stop: true, closed: true })
    const endings = melodyOf(null, [
      bar(
        1,
        { section: 'VERSE 1 & 2', repeatStart: true, chords: [[0, 'F']] },
        'Red and blue green',
        'Sun and moon star'
      ),
      bar(
        2,
        { ending: ending('1'), barline: 'repeat-end', chords: [[0, 'C']] },
        'grass is high up'
      ),
      bar(3, { ending: ending('2'), chords: [[0, 'G']] }, '_ _ _ _', 'light is low down'),
    ])
    const { text } = add(endings, G7(1, 2))
    assert.equal(text.match(/\[G7\]/g)?.length, 1)
    assert.match(text, /\[G7\]high/)
  })

  it('is found again on the sheet it is saved in, by the one it was added to, and can be changed and taken out', () => {
    const first = trace(song)
    const added = first.change(ofChords([G7(1, 1), { bar: 1, index: 0, to: 'Dm' }]))
    const again = must(traceChart(added.score, added.text, [], [song, added.score]))
    assert.deepEqual(again.chords, trace(added.score, added.text).chords)
    const back = again.change(
      ofChords([
        { bar: 1, index: 1, to: null },
        { bar: 1, index: 0, to: 'F' },
      ])
    )
    assert.equal(back.text, chartOf(song))
    assert.deepEqual(chordsOf(back.score), chordsOf(song))
  })

  it('is in the place of one the sheet has at that time', () => {
    const traced = trace(song)
    const on = (event: number) => traced.chordOn({ bar: 1, voice: 0, event, row: 0 })
    assert.deepEqual(
      [on(0), on(1), on(2)],
      [
        { bar: 1, index: 0 },
        { bar: 1, start: 1 },
        { bar: 1, index: 1 },
      ]
    )
    assert.equal(traced.textAt(on(1)), undefined)
  })
})

describe('the chords of a chart on its lead sheet', () => {
  it('are found where they are, one that is sung twice both times', () => {
    const { chords } = trace(song)
    assert.deepEqual(chords, [
      { bar: 0, index: 0 },
      { bar: 1, index: 0 },
      { bar: 1, index: 1 },
      { bar: 1, index: 0 },
      { bar: 1, index: 1 },
    ])
  })

  it('are changed on the sheet and wherever the chart has them, and nothing else is', () => {
    const { score, text } = trace(song).change(ofChords([{ bar: 1, index: 1, to: 'E7/G#' }]))
    assert.deepEqual(chordsOf(score), [['C'], ['F', 'E7/G#']])
    assert.equal(text, chartOf(song).replaceAll('[G]', '[E7/G#]'))
    assert.deepEqual(chordsOf(song), [['C'], ['F', 'G']])
    assert.equal(trace(song).change(ofChords([])).text, chartOf(song))
  })

  it('say which of the sheet’s they were, once some are taken out', () => {
    const { chords } = trace(song).change(ofChords([{ bar: 1, index: 0, to: null }]))
    assert.deepEqual(chords, [
      { bar: 0, index: 0 },
      { bar: 1, index: 1 },
      { bar: 1, index: 1 },
    ])
  })

  it('are found again once they are changed', () => {
    const { score, text } = trace(song).change(ofChords([{ bar: 1, index: 0, to: 'Dm7' }]))
    const again = trace(score, text).change(ofChords([{ bar: 1, index: 0, to: 'F' }]))
    assert.equal(again.text, chartOf(song))
  })

  it('are not found in a chart that was not made from the sheet, or says no key or section', () => {
    assert.equal(traceChart(song, chartOf(song).replace('[G]', '[A]'), []), null)
    assert.equal(traceChart(song, chartOf(song).replace('{key: C}\n', ''), []), null)
    assert.equal(traceChart(song, `${HEAD}[C]Red`, []), null)
  })

  it('leave words that the sheet has as chords as they are', () => {
    const sheet = melodyOf(null, [
      bar(
        1,
        {
          section: 'VERSE',
          chords: [
            [0, 'softly'],
            [2, 'G'],
          ],
        },
        'Red and blue green'
      ),
    ])
    const { chords, change } = trace(sheet)
    assert.deepEqual(chords, [{ bar: 0, index: 1 }])
    assert.deepEqual(chordsOf(change(ofChords([{ bar: 0, index: 1, to: 'Am' }])).score), [
      ['softly', 'Am'],
    ])
  })

  it('are found whichever of the song’s charts laid it out, and on other lines than it has now', () => {
    const chart = '{comment: Verse 1}\nRed and\nblue green\n\n{comment: Verse 2}\nSun and moon star'
    const text = chartOf(song, chart)
    assert.notEqual(text, chartOf(song))
    assert.equal(trace(song, text, ['{comment: Tag}\nLa', chart]).change(ofChords([])).text, text)
    // (that chart is gone: the lines stay as they are)
    const { text: changed } = trace(song, text).change(ofChords([{ bar: 0, index: 0, to: 'Am' }]))
    assert.equal(changed, text.replace('[C]', '[Am]'))
  })

  it('are found where the last row of words has the last ending', () => {
    const ending = (label: string) => ({ label, start: true, stop: true, closed: true })
    const sheet = melodyOf(null, [
      bar(
        1,
        { section: 'CHORUS 1 & 2', repeatStart: true, chords: [[0, 'C']] },
        'a b c d',
        'e f g h'
      ),
      bar(2, { ending: ending('1'), barline: 'repeat-end', chords: [[0, 'F']] }, 'i j k l'),
      bar(3, { ending: ending('2'), barline: 'repeat-end', chords: [[0, 'G']] }, 'm n o p'),
      bar(4, { ending: ending('3'), chords: [[0, 'Am']] }, '_ _ _ _', 'q r s t'),
    ])
    const text = chartOf(sheet, null, true)
    assert.notEqual(text, chartOf(sheet))
    const { chords } = trace(sheet, text)
    assert.ok(chords.some(({ bar }) => bar === 3))
    assert.ok(!chords.some(({ bar }) => bar === 2))
  })

  it('are found where the sheet has a coda that says a line again, to the same chords', () => {
    // (Joy: what the chords are says whose the coda's words are)
    const sheet = melodyOf(null, [
      bar(
        1,
        {
          section: 'CHORUS',
          directions: [{ kind: 'segno' }, { kind: 'to-coda' }],
          chords: [[0, 'C']],
        },
        'Ring out the bells'
      ),
      bar(2, { chords: [[0, 'F']] }, 'for the king now'),
      bar(
        3,
        {
          section: 'BRIDGE',
          directions: [{ kind: 'da-segno', al: 'coda' }],
          chords: [[0, 'G']],
        },
        'Red and blue green'
      ),
      bar(4, { directions: [{ kind: 'coda' }], chords: [[0, 'F']] }, 'for the king now'),
    ])
    const { chords, syllables } = trace(sheet)
    assert.deepEqual(chords.map(chordId), ['0/0', '1/0', '2/0'])
    assert.equal(syllables.length, 12)
  })

  it('are found where a box of two sections has the same words for both, which are written once', () => {
    // (You Alone Can Rescue)
    const words = 'Ring out the bells'
    const sheet = melodyOf(null, [
      bar(
        1,
        {
          section: 'CHORUS 1 & 2',
          repeatStart: true,
          barline: 'repeat-end',
          chords: [[0, 'C']],
        },
        words,
        words
      ),
    ])
    assert.equal(linesOf(chartOf(sheet)).length, 1)
    assert.deepEqual(trace(sheet).chords.map(chordId), ['0/0'])
  })
})

describe('a chord that is taken out', () => {
  it('leaves the words and the other chords as they were', () => {
    const { score, text } = trace(song).change(ofChords([{ bar: 1, index: 1, to: null }]))
    assert.deepEqual(chordsOf(score), [['C'], ['F']])
    assert.deepEqual(linesOf(text), ['[C]', '[F]Red and blue green', '[F]Sun and moon star'])
  })

  it('takes its room after the last word with it', () => {
    const sheet = melodyOf(null, [
      bar(1, { section: 'VERSE', chords: [[0, 'C']] }, 'Red and blue green'),
      bar(2, {
        chords: [
          [0, 'F'],
          [2, 'G'],
        ],
      }),
    ])
    const without = (...indexes: number[]) =>
      linesOf(
        trace(sheet).change(ofChords(indexes.map(index => ({ bar: 1, index, to: null })))).text
      )
    assert.deepEqual(linesOf(chartOf(sheet)), ['[C]Red and blue green [F] [G]'])
    assert.deepEqual(without(0), ['[C]Red and blue green [G]'])
    assert.deepEqual(without(1), ['[C]Red and blue green [F]'])
    assert.deepEqual(without(0, 1), ['[C]Red and blue green'])
  })

  it('takes a line of chords with it when it was the last there, and the last of a section with no words is a bar of rest', () => {
    const sheet = melodyOf(null, [
      ...[1, 2, 3, 4].map(n =>
        bar(n, { ...(n === 1 ? { section: 'INTRO' } : {}), chords: [[0, 'C']] })
      ),
      bar(5, { chords: [[0, 'F']] }),
    ])
    assert.deepEqual(linesOf(chartOf(sheet)), ['[C] [C] [C] [C]', '[F]'])
    const five = trace(sheet)
    assert.deepEqual(linesOf(five.change(ofChords([{ bar: 4, index: 0, to: null }])).text), [
      '[C] [C] [C] [C]',
    ])
    const { score, text } = five.change(ofChords(five.chords.map(at => ({ ...at, to: null }))))
    assert.deepEqual(linesOf(text), ['[N.C.]'])
    assert.deepEqual(chordsOf(score), [['N.C.'], [], [], [], []])
    // (it is still drawn as bars, and can still be changed)
    const { sections } = new ChordProParser().parse(text)
    const [placed] = sectionPlacements(
      score,
      'C',
      'C',
      sections,
      chartTexts({ metadata: {}, sections })
    )
    assert.equal(placed?.bars.length, 5)
    assert.equal(trace(score, text).chords.length, 1)
  })
})

describe('any chords of any sheet', () => {
  const CHORDS = ['C', 'F#m7b5', 'Bb/D', 'E7#9', 'Gsus4', 'N.C.']
  const chord = fc.constantFrom(...CHORDS)
  const measures = fc.array(
    fc.record({
      chords: fc.uniqueArray(fc.tuple(fc.constantFrom(0, 1, 2, 3), chord), {
        maxLength: 3,
        selector: ([at]) => at,
      }),
      sung: fc.boolean(),
      box: fc.constantFrom(null, null, 'VERSE 1', 'CHORUS', 'INTRO', 'BRIDGE'),
    }),
    { minLength: 1, maxLength: 12 }
  )
  const sheetOf = (bars: { chords: [number, string][]; sung: boolean; box: string | null }[]) =>
    melodyOf(
      null,
      bars.map(({ chords, sung, box }, i) =>
        bar(
          i + 1,
          { chords: chords.toSorted(([a], [b]) => a - b), ...(box ? { section: box } : {}) },
          ...(sung ? [`a${i} b${i} c${i} d${i}`] : [])
        )
      )
    )

  it('are changed and taken out with no word moved, the sheet and the chart alike, and stay so once saved', async () => {
    await fc.assert(
      fc.property(
        measures,
        fc.array(fc.option(chord, { nil: null }), { minLength: 36, maxLength: 36 }),
        (bars, picks) => {
          const score = sheetOf(bars)
          const text = chartOf(score)
          // (a sheet with no words and no chords has no chart)
          fc.pre(text !== HEAD)
          const traced = trace(score, text)
          const changes: ChordChange[] = traced.chords.map((at, i) => ({
            ...at,
            to: picks[i % picks.length] as string | null,
          }))
          const changed = traced.change(ofChords(changes))
          assert.equal(wordsOf(changed.text).trimEnd(), wordsOf(text).trimEnd())
          const saved = must(readMusicXml(writeMusicXml(changed.score)))
          assert.deepEqual(chordsOf(saved), chordsOf(changed.score))
          // (a bar of rest may stand for the last chord of a section with no words)
          const chords = (all: (string | null | undefined)[]) =>
            all.filter(each => each !== null && each !== 'N.C.')
          const to = new Map(changes.map(each => [chordId(each), each.to]))
          const asked = traced.chords.map(at => to.get(chordId(at)))
          const shown = [...changed.text.matchAll(/\[([^\]]*)\]/g)].map(match => match[1])
          assert.deepEqual(chords(shown), chords(asked))
        }
      )
    )
  })
})
