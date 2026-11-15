import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ChartSection } from '../src/js/data-types.ts'
import { playSteps } from '../src/js/score-structure.ts'
import { barsOf, chartChords, checkChords, chordKey, scoreChords } from '../src/js/section-bars.ts'
import { measure, melodyOf } from './score-build.ts'

describe('chordKey', () => {
  it('treats the spellings of one chord as the same', () => {
    assert.equal(chordKey('Am7'), chordKey('A-7'))
    assert.equal(chordKey('Am7'), chordKey('Amin7'))
    assert.equal(chordKey('Bbmaj7'), chordKey('BbΔ7'))
    assert.equal(chordKey('Bbmaj7'), chordKey('A#M7'))
    assert.equal(chordKey('Bm7b5'), chordKey('Bø7'))
    assert.equal(chordKey('Bdim7'), chordKey('B°7'))
    assert.equal(chordKey('C'), chordKey('Cmaj'))
    assert.equal(chordKey('Caug'), chordKey('C+'))
    assert.equal(chordKey('G7+'), chordKey('Gaug7'))
    assert.equal(chordKey('G7+'), chordKey('G+7'))
  })

  it('tells different chords apart', () => {
    assert.notEqual(chordKey('Am7'), chordKey('Amaj7'))
    assert.notEqual(chordKey('C'), chordKey('C7'))
    assert.notEqual(chordKey('C/E'), chordKey('C/G'))
    assert.notEqual(chordKey('C'), chordKey('C/E'))
  })

  it('moves a chord by a shift, and is not a chord for a bar sign or no chord', () => {
    assert.equal(chordKey('C', 2), chordKey('D'))
    assert.equal(chordKey('C/E', -1), chordKey('B/Eb'))
    assert.equal(chordKey('|'), null)
    assert.equal(chordKey('N.C.'), null)
    assert.equal(chordKey(''), null)
  })
})

describe('checkChords', () => {
  it('agrees when the same chords come in the same order, whatever the spelling', () => {
    const check = checkChords(['Dm', 'Bbmaj7', 'F', 'C/E'], ['D-', 'BbΔ7', 'F', 'C/E'])
    assert.deepEqual(check, { agree: true, matched: 4, onlyChart: [], onlyScore: [] })
  })

  it('counts a chord written in every bar and a chord written once as the same', () => {
    assert.equal(checkChords(['G', 'G', 'C'], ['G', 'C']).agree, true)
    assert.equal(checkChords(['G', 'C'], ['G', 'G', 'G', 'C']).agree, true)
  })

  it('says what each side has that the other does not', () => {
    const check = checkChords(['G', 'Em', 'C', 'D'], ['G', 'C', 'Dsus', 'D'])
    assert.equal(check.agree, false)
    assert.equal(check.matched, 3)
    assert.deepEqual(check.onlyChart, ['Em'])
    assert.deepEqual(check.onlyScore, ['Dsus'])
  })

  it('compares a lead sheet in another key by the shift', () => {
    assert.equal(checkChords(['D', 'G'], ['C', 'F']).agree, false)
    assert.equal(checkChords(['D', 'G'], ['C', 'F'], 2).agree, true)
  })

  it('is empty for two empty lists', () => {
    assert.deepEqual(checkChords([], []), { agree: true, matched: 0, onlyChart: [], onlyScore: [] })
  })
})

describe('the chords of a chart section and of bars', () => {
  const section: ChartSection = {
    type: 'section',
    label: 'Verse',
    lines: [
      {
        segments: [
          { chord: 'G', lyrics: 'Amazing ' },
          { chord: '', lyrics: 'grace' },
        ],
      },
      {
        segments: [
          { chord: '|', lyrics: '' },
          { chord: 'C/E', lyrics: 'how' },
          { chord: 'N.C.', lyrics: '' },
        ],
      },
    ],
  }

  it('leaves out segments with no chord, bar signs and no-chord', () => {
    assert.deepEqual(chartChords(section), ['G', 'C/E'])
  })

  it("reads the bars of a step in the order the sheet plays them, with the chords' beats", () => {
    const score = melodyOf('Test', [
      measure(1, ['r:4'], { chords: [[0, 'G']], section: 'VERSE', repeatStart: true }),
      measure(2, ['r:4'], {
        chords: [
          [0, 'C'],
          [2, 'D'],
        ],
        ending: { label: '1', start: true, stop: true, closed: true },
      }),
      measure(3, ['r:4'], { chords: [[0, 'Em']], barline: 'repeat-end' }),
    ])
    const steps = playSteps(score)
    const first = steps[0]
    assert.ok(first)
    const bars = barsOf(score, first)
    assert.equal(bars[0]?.section, 'VERSE')
    assert.equal(bars[0]?.repeatStart, true)
    assert.deepEqual(bars[1]?.chords, [
      { beat: 0, text: 'C' },
      { beat: 2, text: 'D' },
    ])
    assert.equal(bars[1]?.ending, '1')
    assert.deepEqual(scoreChords(bars), ['G', 'C', 'D', 'Em'])
  })
})
