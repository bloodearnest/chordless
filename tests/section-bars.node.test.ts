import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  barsOf,
  carriedBeats,
  chartBars,
  chartChords,
  checkChords,
  chordKey,
  emptyBarShows,
  laterEndings,
  pairRepeats,
  placeChords,
  scoreChords,
  sectionPlacements,
  spreadChords,
} from '../src/js/chart/section-bars.ts'
import type { ChartSection } from '../src/js/data-types.ts'
import { playSteps } from '../src/js/score/score-structure.ts'
import { bar, measure, melodyOf, note } from './score-build.ts'

describe('chordKey', () => {
  it('is one key for every way of writing no chord, and it is not a chord', () => {
    assert.equal(chordKey('N.C.'), 'N.C.')
    assert.equal(chordKey('NC'), 'N.C.')
    assert.equal(chordKey('(N.C.)'), 'N.C.')
    assert.notEqual(chordKey('N.C.'), chordKey('C'))
  })

  it('matches a major triad over the bass a fifth below with the sus chord of the bass, as a sheet and a chart write the one chord: Eb/Bb and Bbsus', () => {
    assert.equal(chordKey('Eb/Bb'), chordKey('Bbsus'))
    assert.notEqual(chordKey('Eb/G'), chordKey('Gsus'))
    // (the same inversion written the same way stays the same chord: C/G and C/G)
    assert.equal(chordKey('C/G'), chordKey('C/G'))
  })

  it('treats the ways of writing one chord as the same', () => {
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
    assert.equal(chordKey('.'), null)
    assert.equal(chordKey(''), null)
  })
})

describe('checkChords', () => {
  it('agrees when the same chords come in the same order, whatever the note names', () => {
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

  it('leaves out segments with no chord and bar signs, and keeps no-chord: it is a bar of rest', () => {
    assert.deepEqual(chartChords(section), ['G', 'C/E', 'N.C.'])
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

describe('placeChords', () => {
  const bar = (chords: [number, string][]) => ({
    measure: 0,
    chords: chords.map(([beat, text]) => ({ beat, text })),
    beats: 4,
    beatType: 4,
    barline: 'single' as const,
    repeatStart: false,
    ending: null,
    section: null,
  })
  const shown = (p: ReturnType<typeof placeChords>) =>
    p.bars.map(b => b.chords.map(c => `${c.beat}:${c.text}:${c.how}`).join(' '))

  it('puts the chart’s chord where the score has it, as the chart writes it', () => {
    const p = placeChords(
      ['Dm', 'Bb', 'F'],
      [
        bar([[0, 'D-']]),
        bar([
          [0, 'Bb'],
          [2, 'F'],
        ]),
      ]
    )
    assert.deepEqual(shown(p), ['0:Dm:exact', '0:Bb:exact 2:F:exact'])
    assert.equal(p.matched, 3)
  })

  it('takes the place of a chord with the same root and another quality (E°7 for E7), and says it is near', () => {
    const p = placeChords(
      ['Eb', 'E°7'],
      [
        bar([
          [0, 'Eb'],
          [2, 'E7'],
        ]),
      ]
    )
    assert.deepEqual(shown(p), ['0:Eb:exact 2:E°7:near'])
  })

  it('takes the score’s place for a chord the two write differently, and says it is near', () => {
    const p = placeChords(['D/F#', 'Eb'], [bar([[0, 'D/G']]), bar([[0, 'Ebmaj7']])])
    assert.deepEqual(shown(p), ['0:D/F#:near', '0:Eb:near'])
  })

  it('leaves out a chord only the score has, and the bar carries on', () => {
    const p = placeChords(['G', 'C'], [bar([[0, 'G']]), bar([[0, 'Em']]), bar([[0, 'C']])])
    assert.deepEqual(shown(p), ['0:G:exact', '', '0:C:exact'])
  })

  it('leaves out a second-time ending’s pickup the score has no place for, rather than crammed in beside the chord on its beat', () => {
    const p = placeChords(
      ['G', 'D', 'Dsus', 'G', 'D'],
      [
        bar([[0, 'G']]),
        bar([
          [0, 'D'],
          [3, 'Dsus'],
        ]),
        bar([[0, 'D']]),
      ]
    )
    assert.deepEqual(shown(p), ['0:G:exact', '0:D:exact 3:Dsus:exact', '0:D:exact'])
    assert.equal(p.total, 4)
  })

  it('puts a chord only the chart has beside the chord before it, marked inferred', () => {
    const p = placeChords(['G', 'Em', 'C'], [bar([[0, 'G']]), bar([[0, 'C']])])
    assert.deepEqual(shown(p), ['0:G:exact 2:Em:inferred', '0:C:exact'])
    assert.equal(p.matched, 2)
    assert.equal(p.total, 3)
  })

  it('keeps the bars after the last chord that hold it, up to the next bar with a chord of its own', () => {
    const placed = placeChords(
      ['G', 'C'],
      [bar([[0, 'G']]), bar([[0, 'C']]), bar([]), bar([]), bar([[0, 'D']])]
    )
    assert.equal(placed.bars.length, 4)
  })

  it('runs the bars from the first chord placed to the last, when the sheet is longer than the section', () => {
    const p = placeChords(
      ['G', 'C'],
      [bar([[0, 'A']]), bar([[0, 'G']]), bar([[0, 'C']]), bar([[0, 'D']])]
    )
    assert.deepEqual(shown(p), ['0:G:exact', '0:C:exact'])
  })

  it('compares a lead sheet in another key by the shift', () => {
    const p = placeChords(['D', 'G'], [bar([[0, 'C']]), bar([[0, 'F']])], 2)
    assert.deepEqual(shown(p), ['0:D:exact', '0:G:exact'])
  })

  it('places nothing where nothing is alike', () => {
    const p = placeChords(['G', 'C'], [bar([[0, 'A']]), bar([[0, 'D']])])
    assert.deepEqual(p, { bars: [], matched: 0, total: 2 })
  })
})

describe('spreadChords', () => {
  const at = (beats: number[], bar = 4) =>
    spreadChords(
      beats.map((beat, i) => ({ beat, text: String(i) })),
      bar
    ).map(c => c.beat)

  it('leaves chords on different beats where they are', () => {
    assert.deepEqual(at([0, 2]), [0, 2])
    assert.deepEqual(at([0, 1, 2, 3]), [0, 1, 2, 3])
  })

  it('spreads chords that share a beat over the beats after it, up to the next chord', () => {
    assert.deepEqual(at([0, 0]), [0, 2])
    assert.deepEqual(at([0, 0, 0]), [0, 1, 3])
    assert.deepEqual(at([0, 0, 2]), [0, 1, 2])
    assert.deepEqual(at([2, 2]), [2, 3])
  })

  it('uses half beats when there are more chords than beats', () => {
    // (three chords with only the last beat and a half of the bar to share: on 2.5, 3 and 3.5)
    assert.deepEqual(at([2.5, 2.5, 2.5]), [2.5, 3, 3.5])
  })

  it('keeps the chart’s order on one beat', () => {
    const chords = spreadChords(
      [
        { beat: 0, text: 'a' },
        { beat: 0, text: 'b' },
      ],
      4
    )
    assert.deepEqual(
      chords.map(c => c.text),
      ['a', 'b']
    )
  })
})

describe('laterEndings', () => {
  it('marks the chords of the second and later endings a chart writes out', () => {
    const line = (lead: string, ...chords: string[]) => ({
      segments: [{ chord: '', lyrics: lead }, ...chords.map(chord => ({ chord, lyrics: 'x' }))],
    })
    const section: ChartSection = {
      type: 'section',
      label: 'Chorus',
      lines: [
        line('Words ', 'G'),
        line('(1st Ending) To ', 'B', 'E'),
        line('(2nd Ending) To ', 'E', 'E2(no3)'),
      ],
    }
    assert.deepEqual(laterEndings(section), [false, false, false, true, true])
  })
})

describe('chartBars', () => {
  const line = (...chords: string[]) => ({ segments: chords.map(chord => ({ chord, lyrics: '' })) })
  const section = (
    ...lines: { segments: { chord: string; lyrics: string }[] }[]
  ): ChartSection => ({
    type: 'section',
    label: 'Turnaround',
    lines,
  })
  const shown = (bars: ReturnType<typeof chartBars>) =>
    (bars ?? []).map(b => b.chords.map(c => `${c.beat}:${c.text}`).join(' '))

  it('makes a bar of the chords between bar marks, and spreads several over its beats', () => {
    const bars = chartBars(section(line('|', '(C)', '|', 'C', 'G', '|', 'Am', 'F', 'C', 'G', '|')))
    assert.deepEqual(shown(bars), ['0:(C)', '0:C 2:G', '0:Am 1:F 2:C 3:G'])
  })

  it('reads a repeat and a double bar', () => {
    const bars = chartBars(section(line('||:', 'Bb/C', '|', 'F/C', '||', 'C', ':||'))) ?? []
    assert.equal(bars[0]?.repeatStart, true)
    assert.equal(bars[1]?.barline, 'double')
    assert.equal(bars[2]?.barline, 'repeat-end')
    assert.equal(bars.length, 3)
  })

  it('ends a repeat that comes right after a bar line: `[E] [|] [:||]` closes the bar before it, as a chart writes them', () => {
    const bars =
      chartBars(
        section(
          line('||:', 'E', '|', '|', 'B', '|'),
          line('|', 'F#m7', '|', 'C#m7', 'A', '|', 'E', '|', ':||')
        )
      ) ?? []
    assert.equal(bars.length, 5)
    assert.equal(bars[0]?.repeatStart, true)
    assert.equal(bars[4]?.barline, 'repeat-end')
    assert.deepEqual(
      bars.map(b => b.barline),
      ['single', 'single', 'single', 'single', 'repeat-end']
    )
  })

  it('makes a double bar of the bar before it where one follows a bar line', () => {
    const bars = chartBars(section(line('|', 'G', '|', 'C', '|', '||'))) ?? []
    assert.deepEqual(
      bars.map(b => b.barline),
      ['single', 'double']
    )
  })

  it('takes the time signature for the beats of a bar (in 6/8, two, of three eighths), and ignores the held-beat dot', () => {
    const six = chartBars(section(line('|', 'G', 'D', '.', '|')), '6/8') ?? []
    assert.equal(six[0]?.beats, 2)
    assert.equal(six[0]?.meter, '6/8')
    assert.deepEqual(shown(six), ['0:G 1:D'])
    const three = chartBars(section(line('|', 'G', 'D', 'A', '|')), '3/4') ?? []
    assert.equal(three[0]?.beats, 3)
    assert.deepEqual(shown(three), ['0:G 1:D 2:A'])
  })

  it('is null for a section with no bar marks, or with words', () => {
    assert.equal(chartBars(section(line('G', 'C'))), null)
    assert.equal(
      chartBars(
        section({
          segments: [
            { chord: '|', lyrics: '' },
            { chord: 'G', lyrics: 'Words' },
          ],
        })
      ),
      null
    )
  })
})

describe('placeChords between matches', () => {
  const bar = (text: string) => ({
    measure: 0,
    chords: [{ beat: 0, text }],
    beats: 4,
    beatType: 4,
    barline: 'single' as const,
    repeatStart: false,
    ending: null,
    section: null,
  })

  it('prefers chords that are together to the same chords far apart', () => {
    // (C and G a long way apart at the start, and together at the end)
    const bars = ['C', 'F', 'Bb', 'Eb', 'Dm', 'G', 'Am', 'C', 'G'].map(bar)
    const placed = placeChords(['C', 'G'], bars)
    assert.equal(placed.bars.length, 2)
  })

  it('places a chord written again and again as one, held: the bars with no chord of their own show it', () => {
    const placed = placeChords(['N.C.', 'N.C.', 'N.C.', 'A', 'A'], [bar('N.C.'), bar('A')])
    assert.equal(placed.total, 2)
    assert.equal(placed.matched, 2)
    assert.equal(placed.bars.length, 2)
  })
})

describe('first and second time bars', () => {
  const endings = (first: string, second: string) =>
    melodyOf('T', [
      measure(1, ['r:4'], { chords: [[0, 'G']], repeatStart: true }),
      measure(2, ['r:4'], {
        chords: [[0, first]],
        ending: { label: '1', start: true, stop: true, closed: true },
        barline: 'repeat-end',
      }),
      measure(3, ['r:4'], {
        chords: [[0, second]],
        ending: { label: '2', start: true, stop: true, closed: false },
      }),
    ])
  const labels = (score: ReturnType<typeof endings>) => {
    const steps = playSteps(score)
    return steps.map(step => barsOf(score, step).map(b => b.ending))
  }

  it('are shown where the second time plays other chords than the first', () => {
    assert.deepEqual(labels(endings('C', 'D')), [
      [null, '1'],
      [null, '2'],
    ])
  })

  it('are left out where both play the same chords: the chart writes the section out again', () => {
    assert.deepEqual(labels(endings('C', 'C')), [
      [null, null],
      [null, null],
    ])
  })
})

describe('carriedBeats: the slashes of a bar', () => {
  const at = (beats: number[], firstBar = false) =>
    carriedBeats(
      beats.map(beat => ({ beat })),
      firstBar
    )

  it('has none for one chord on the first beat, or two on the first and third (the second is in the middle)', () => {
    assert.deepEqual(at([0]), [])
    assert.deepEqual(at([0, 2]), [])
    assert.deepEqual(at([0, 1, 2, 3]), [])
  })

  it('has one for each beat before the first chord where the bar does not start on the first beat: the chord before goes on', () => {
    assert.deepEqual(at([2]), [0, 1])
    assert.deepEqual(at([1]), [0])
    assert.deepEqual(at([3]), [0, 1, 2])
  })

  it('writes out every other bar, a slash on each beat between two chords that is not one of theirs', () => {
    assert.deepEqual(at([0, 3]), [1, 2])
    assert.deepEqual(at([0, 1]), [])
    assert.deepEqual(at([0, 2, 3]), [1])
    assert.deepEqual(at([0, 1, 3]), [2])
    assert.deepEqual(at([2, 3]), [0, 1])
    assert.deepEqual(at([0, 1, 2]), [])
  })

  it('follows the beats of the bar: in 3/4 two chords on the first and the last are written out, in 6/8 (two beats) the half is the second', () => {
    assert.deepEqual(carriedBeats([{ beat: 0 }, { beat: 2 }], false, 3), [1])
    assert.deepEqual(carriedBeats([{ beat: 0 }, { beat: 1 }], false, 2), [])
    assert.deepEqual(carriedBeats([{ beat: 0 }, { beat: 3 }], false, 6), [])
    assert.deepEqual(carriedBeats([{ beat: 0 }, { beat: 3 }], false, 5), [1, 2])
  })

  it('has none after the last chord: it goes on to the end of the bar', () => {
    assert.deepEqual(at([0, 1]), [])
    assert.deepEqual(at([1], true), [])
  })

  it('has none before the first chord of the first bar of a section: nothing is held', () => {
    assert.deepEqual(at([2], true), [])
    assert.deepEqual(at([0, 3], true), [1, 2])
  })
})

describe('emptyBarShows', () => {
  const chord = (text: string) => ({ beat: 0, text, how: 'exact' as const })

  it('is the last chord before it, after a bar of one chord, of several, or after other empty bars', () => {
    assert.deepEqual(emptyBarShows([{ chords: [chord('G')] }, { chords: [] }], 1), chord('G'))
    assert.deepEqual(
      emptyBarShows([{ chords: [chord('G'), chord('D')] }, { chords: [] }], 1),
      chord('D')
    )
    assert.deepEqual(
      emptyBarShows([{ chords: [chord('G')] }, { chords: [] }, { chords: [] }], 2),
      chord('G')
    )
  })

  it('is nothing in the first bar, which has no chord before it', () => {
    assert.equal(emptyBarShows([{ chords: [] }], 0), null)
    assert.equal(emptyBarShows([{ chords: [] }, { chords: [chord('C')] }], 0), null)
  })
})

describe('placeChords where the chart writes a second ending out again', () => {
  const bar = (chords: [number, string][]) => ({
    measure: 0,
    chords: chords.map(([beat, text]) => ({ beat, text })),
    beats: 4,
    beatType: 4,
    barline: 'single' as const,
    repeatStart: false,
    ending: null,
    section: null,
  })

  it('leaves out a run of chords that is the same as the one before it: the sheet writes it once', () => {
    // (the chart: "C G N.C." for the first ending, and again for the second; the sheet has the bars once)
    const placed = placeChords(
      ['Dm', 'C', 'G', 'N.C.', 'C', 'G', 'N.C.'],
      [
        bar([[0, 'Dm']]),
        bar([[0, 'C']]),
        bar([
          [0, 'G'],
          [1, 'N.C.'],
        ]),
      ]
    )
    assert.equal(placed.bars.length, 3)
    assert.equal(placed.total, 4)
    assert.equal(placed.matched, 4)
    assert.equal(placed.bars.flatMap(b => b.chords).filter(c => c.how === 'inferred').length, 0)
  })

  it('keeps a run after the last match that is not the same as the one before', () => {
    const placed = placeChords(['C', 'G', 'Am', 'F'], [bar([[0, 'C']]), bar([[0, 'G']])])
    assert.equal(placed.total, 4)
    assert.equal(placed.bars.flatMap(b => b.chords).filter(c => c.how === 'inferred').length, 2)
  })
})

describe('the beat a chord is on', () => {
  const barOf = (m: ReturnType<typeof measure>) => {
    const score = melodyOf('T', [m])
    const step = playSteps(score)[0]
    assert.ok(step)
    return barsOf(score, step)[0]
  }
  const beatsOf = (m: ReturnType<typeof measure>) => barOf(m)?.chords.map(c => [c.beat, c.text])

  it('is the nearest beat: a change a little before or after one (2.75 for the fourth beat) is on it', () => {
    assert.deepEqual(
      beatsOf(
        measure(1, ['r:4'], {
          chords: [
            [0, 'D'],
            [2.75, 'Em7'],
          ],
        })
      ),
      [
        [0, 'D'],
        [3, 'Em7'],
      ]
    )
    assert.deepEqual(
      beatsOf(
        measure(1, ['r:4'], {
          chords: [
            [0, 'G'],
            [1.25, 'C/G'],
            [2, 'G'],
          ],
        })
      ),
      [
        [0, 'G'],
        [1, 'C/G'],
        [2, 'G'],
      ]
    )
  })

  it('is in the pulse of the bar: the sheet gives quarter notes, and a bar of 6/8 is two beats of three eighths', () => {
    const six = measure(1, ['r:3'], {
      beats: 6,
      beatType: 8,
      chords: [
        [0, 'G'],
        [1.5, 'D'],
      ],
    })
    assert.deepEqual(beatsOf(six), [
      [0, 'G'],
      [1, 'D'],
    ])
    assert.equal(barOf(six)?.beats, 2)
    assert.equal(barOf(six)?.meter, '6/8')
  })

  it('is counted in the beats of the bar in other meters: 3/4 has three, 5/4 five, 3/8 one', () => {
    assert.equal(barOf(measure(1, ['r:3'], { beats: 3, chords: [[0, 'C']] }))?.beats, 3)
    assert.equal(barOf(measure(1, ['r:5'], { beats: 5, chords: [[0, 'C']] }))?.beats, 5)
    const three = measure(1, ['r:1.5'], { beats: 3, beatType: 8, chords: [[0, 'C']] })
    assert.equal(barOf(three)?.beats, 1)
    assert.equal(barOf(three)?.meter, '3/8')
    const five = measure(1, ['r:5'], {
      beats: 5,
      chords: [
        [0, 'C'],
        [3.9, 'G'],
      ],
    })
    assert.deepEqual(beatsOf(five), [
      [0, 'C'],
      [4, 'G'],
    ])
  })

  it('is never past the last beat of the bar', () => {
    assert.deepEqual(beatsOf(measure(1, ['r:4'], { chords: [[3.9, 'C']] })), [[3, 'C']])
  })
})

describe('pairRepeats: the repeats of a section that have their partner in it', () => {
  const bar = (repeatStart = false, barline: 'single' | 'double' | 'repeat-end' = 'single') => ({
    repeatStart,
    barline,
  })
  const shown = (bars: ReturnType<typeof bar>[]) =>
    bars.map(
      b =>
        `${b.repeatStart ? '|:' : ''}${b.barline === 'repeat-end' ? ':|' : b.barline === 'double' ? '||' : '-'}`
    )

  it('keeps a start and the end that closes it', () => {
    assert.deepEqual(shown(pairRepeats([bar(true), bar(), bar(false, 'repeat-end'), bar()])), [
      '|:-',
      '-',
      ':|',
      '-',
    ])
  })

  it('makes a start with no end after it a plain line: the repeat ends in another section', () => {
    assert.deepEqual(shown(pairRepeats([bar(true), bar(), bar()])), ['-', '-', '-'])
  })

  it('makes an end with no start before it the end of the section: a double bar', () => {
    assert.deepEqual(shown(pairRepeats([bar(), bar(), bar(false, 'repeat-end')])), ['-', '-', '||'])
  })

  it('keeps two pairs, and drops the first of two starts that follow one another', () => {
    assert.deepEqual(
      shown(
        pairRepeats([bar(true), bar(false, 'repeat-end'), bar(true), bar(false, 'repeat-end')])
      ),
      ['|:-', ':|', '|:-', ':|']
    )
    assert.deepEqual(shown(pairRepeats([bar(true), bar(true), bar(false, 'repeat-end')])), [
      '-',
      '|:-',
      ':|',
    ])
  })

  it('is applied to a placed section', () => {
    const bars = [
      { repeatStart: true, barline: 'single' as const },
      { repeatStart: false, barline: 'single' as const },
    ].map((b, i) => ({
      measure: i,
      chords: [{ beat: 0, text: i ? 'C' : 'G' }],
      beats: 4,
      beatType: 4,
      ending: null,
      section: null,
      ...b,
    }))
    const placed = placeChords(['G', 'C'], bars)
    assert.equal(placed.bars[0]?.repeatStart, false)
  })
})

describe('sectionPlacements', () => {
  const chartSection = (label: string, ...chords: string[]): ChartSection => ({
    type: 'section',
    label,
    lines: [{ segments: chords.map(chord => ({ chord, lyrics: 'la ' })) }],
  })
  // a sheet of four sections of two bars, one chord a bar: V(C G) C(F C) V(C G) C(F C D)
  const sheet = () =>
    melodyOf('Song', [
      measure(1, ['C4:4'], { chords: [[0, 'C']], section: 'VERSE' }),
      measure(2, ['C4:4'], { chords: [[0, 'G']] }),
      measure(3, ['C4:4'], { chords: [[0, 'F']], section: 'CHORUS' }),
      measure(4, ['C4:4'], { chords: [[0, 'C']] }),
      measure(5, ['C4:4'], { chords: [[0, 'Am']], section: 'BRIDGE' }),
      measure(6, ['C4:4'], { chords: [[0, 'Dm']], barline: 'final' }),
    ])
  const first = (placements: ReturnType<typeof sectionPlacements>, i: number) =>
    placements[i]?.bars.map(b => b.measure)

  /** A section of a chart that was made from a sheet: it says which part, by the bar its box starts at and its row of words */
  const made = (label: string, bar: number, row: number, ...chords: string[]): ChartSection => ({
    ...chartSection(label, ...chords),
    part: { bar, row },
  })
  const shown = (placements: ReturnType<typeof sectionPlacements>, i: number) =>
    placements[i]?.bars.map(bar => bar.chords.map(chord => chord.text).join(' '))

  it('draws the part of the sheet a section was made from, whatever the chart says there', () => {
    const placed = sectionPlacements(
      sheet(),
      'C',
      'D',
      [
        made('BRIDGE', 5, 1, 'Bm', 'Em'),
        // (a person has changed its name and its chords, or taken them out)
        made('Something else', 1, 1, 'Eb', 'Ab', 'Db', 'Gb'),
        made('CHORUS', 3, 1),
      ],
      []
    )
    assert.deepEqual(
      [0, 1, 2].map(i => first(placed, i)),
      [
        [4, 5],
        [0, 1],
        [2, 3],
      ]
    )
    assert.deepEqual(
      [0, 1, 2].map(i => shown(placed, i)),
      [
        ['Bm', 'Em'],
        ['D', 'A'],
        ['G', 'D'],
      ]
    )
  })

  it('sings a last row of words with the last ending, where the chart was made so: two rows of words, and three endings', () => {
    const ending = (label: string, barline?: 'repeat-end') => ({
      ending: { label, start: true, stop: true, closed: true },
      ...(barline ? { barline } : {}),
    })
    /** A bar of one note, with a word for each row */
    const sung = (syllables: string[], chord: string, over: object = {}) =>
      bar([note('C', 4, { duration: 4, syllables })], {
        chords: [{ start: 0, text: chord }],
        ...over,
      })
    const thrice = melodyOf('Song', [
      sung(['One', 'Two'], 'C', {
        section: 'CHORUS 1 & 2',
        repeatStart: true,
      }),
      sung(['end'], 'G', { ...ending('1', 'repeat-end') }),
      sung(['again', 'then'], 'F', { ...ending('2', 'repeat-end') }),
      sung(['last', 'close'], 'Am', { ...ending('3') }),
    ])
    const last = (chord: string) =>
      first(
        sectionPlacements(
          thrice,
          'C',
          'C',
          [made('CHORUS 1', 1, 1, 'C', 'G'), made('CHORUS 2', 1, 2, 'C', chord)],
          []
        ),
        1
      )
    assert.deepEqual(last('Am'), [0, 3])
    assert.deepEqual(last('F'), [0, 2])
  })

  it('does not draw a pickup that has no chord, and draws one that has, with its silence', () => {
    const from = (chords: [number, string][], length = 1) =>
      sectionPlacements(
        melodyOf('Song', [
          { ...measure(1, ['C4:0.5:Oh'], { section: 'VERSE', chords }), length, full: false },
          measure(2, ['C4:4:la'], { chords: [[0, 'C']], barline: 'final' }),
        ]),
        'C',
        'C',
        [made('VERSE', 1, 1, 'C')],
        []
      )
    assert.deepEqual(shown(from([]), 0), ['C'])
    assert.deepEqual(shown(from([], 0.5), 0), ['C'])
    assert.deepEqual(shown(from([[0, 'G']]), 0), ['N.C. G', 'C'])
  })

  it('has no bars for a part of the sheet with no chords', () => {
    const quiet = melodyOf('Song', [
      measure(1, ['C4:4:la'], { section: 'VERSE' }),
      measure(2, ['C4:4:la'], { section: 'CHORUS', chords: [[0, 'F']], barline: 'final' }),
    ])
    const placed = sectionPlacements(
      quiet,
      'C',
      'C',
      [made('VERSE', 1, 1, 'F'), made('CHORUS', 2, 1, 'F')],
      []
    )
    assert.equal(placed[0], null)
    assert.deepEqual(first(placed, 1), [1])
  })

  it('looks for a section that says no part, or one that the sheet has not got', () => {
    const placed = sectionPlacements(
      sheet(),
      'C',
      'C',
      [made('VERSE', 1, 1, 'C', 'G'), chartSection('Chorus', 'F', 'C')],
      []
    )
    assert.deepEqual(first(placed, 0), [0, 1])
    assert.deepEqual(first(placed, 1), [2, 3])
  })

  it('puts each section of the chart on its own bars of the sheet, in order', () => {
    const placed = sectionPlacements(
      sheet(),
      'C',
      'C',
      [
        chartSection('Verse', 'C', 'G'),
        chartSection('Chorus', 'F', 'C'),
        chartSection('Bridge', 'Am', 'Dm'),
      ],
      []
    )
    assert.deepEqual(first(placed, 0), [0, 1])
    assert.deepEqual(first(placed, 1), [2, 3])
    assert.deepEqual(first(placed, 2), [4, 5])
  })

  it('draws a section the chart barred as the chart has it, and leaves one without chords, or that is not in the sheet, out', () => {
    const barred: ChartSection = {
      type: 'section',
      label: 'Turnaround',
      lines: [{ segments: ['|', 'C', '|', 'G', '|'].map(chord => ({ chord, lyrics: '' })) }],
    }
    const placed = sectionPlacements(
      sheet(),
      'C',
      'C',
      [barred, chartSection('Empty'), chartSection('Elsewhere', 'Eb', 'Ab', 'Db', 'Gb')],
      []
    )
    assert.equal(placed[0]?.bars.length, 2)
    assert.equal(placed[1], null)
    assert.equal(placed[2], null)
  })

  it('does not draw a section whose chords are crowded together by chords the sheet does not have', () => {
    const placed = sectionPlacements(
      sheet(),
      'C',
      'C',
      [chartSection('Verse', 'C', 'Dm', 'Em', 'Fm', 'G')],
      []
    )
    assert.equal(placed[0], null)
  })

  it("draws the sheet's chords, not the chart's: the chart says where the section is, the sheet what is played there", () => {
    const jazz = melodyOf('Song', [
      measure(1, ['C4:4'], {
        chords: [
          [0, 'Cmaj7'],
          [2, 'A7'],
        ],
        section: 'VERSE',
      }),
      measure(2, ['C4:4'], {
        chords: [
          [0, 'Dm7'],
          [2, 'G7'],
        ],
        barline: 'final',
      }),
    ])
    // (the chart has a plainer version of the same progression)
    const placed = sectionPlacements(
      jazz,
      'C',
      'C',
      [chartSection('Verse', 'C', 'A7', 'Dm', 'G')],
      []
    )
    const drawn = placed[0]?.bars.map(b => b.chords.map(c => `${c.beat}:${c.text}:${c.how}`))
    assert.deepEqual(drawn, [
      ['0:Cmaj7:exact', '2:A7:exact'],
      ['0:Dm7:exact', '2:G7:exact'],
    ])
    assert.equal(placed[0]?.bars[0]?.sheetChords, undefined)
  })

  it("draws the sheet's chords in the key the chart is in, and keeps the chart's where the sheet is silent in a bar", () => {
    const held = melodyOf('Song', [
      measure(1, ['C4:4'], { chords: [[0, 'C']], section: 'VERSE' }),
      measure(2, ['C4:4'], { barline: 'final' }),
    ])
    const placed = sectionPlacements(held, 'C', 'D', [chartSection('Verse', 'D')], [])
    assert.deepEqual(
      placed[0]?.bars.map(b => b.chords.map(c => c.text)),
      [['D'], []]
    )
  })

  it('draws a section the chart barred from the sheet where the sheet has it by name, and as the chart has it where it does not', () => {
    const barred = (label: string, ...chords: string[]): ChartSection => ({
      type: 'section',
      label,
      lines: [
        {
          segments: ['|', ...chords.flatMap(c => [c, '|'])].map(chord => ({ chord, lyrics: '' })),
        },
      ],
    })
    // (the sheet's bars have a beat of two chords that the chart's one chord to a bar does not say)
    const jazz = melodyOf('Song', [
      measure(1, ['C4:4'], {
        chords: [
          [0, 'Cmaj7'],
          [2, 'A7'],
        ],
        section: 'INSTRUMENTAL',
      }),
      measure(2, ['C4:4'], {
        chords: [
          [0, 'Dm7'],
          [2, 'G7'],
        ],
        barline: 'final',
      }),
    ])
    const placed = sectionPlacements(
      jazz,
      'C',
      'C',
      [barred('Instrumental', 'Cmaj7', 'Dm7'), barred('Turnaround', 'Eb', 'Ab')],
      [
        { label: 'Instrumental', text: '' },
        { label: 'Turnaround', text: '' },
      ]
    )
    assert.equal(placed[0]?.from, undefined)
    assert.deepEqual(
      placed[0]?.bars.map(b => b.chords.map(c => c.text)),
      [
        ['Cmaj7', 'A7'],
        ['Dm7', 'G7'],
      ]
    )
    // (a barred section the sheet has no place for is the chart's own)
    assert.equal(placed[1]?.from, 'chart')
    assert.deepEqual(
      placed[1]?.bars.map(b => b.chords.map(c => c.text)),
      [['Eb'], ['Ab']]
    )
  })

  it('does not count a rest the chart writes against the section where the sheet has no bar of rest', () => {
    const rest: ChartSection = {
      type: 'section',
      label: 'Verse',
      lines: [{ segments: ['N.C.', 'C', 'G'].map(chord => ({ chord, lyrics: 'la ' })) }],
    }
    const placed = sectionPlacements(sheet(), 'C', 'C', [rest], [])
    assert.deepEqual(first(placed, 0), [0, 1])
    assert.equal(placed[0]?.total, 2)
  })

  it('takes a part of the sheet in the transposed key for a chart in another', () => {
    const placed = sectionPlacements(sheet(), 'C', 'D', [chartSection('Verse', 'D', 'A')], [])
    assert.deepEqual(first(placed, 0), [0, 1])
  })

  it('makes a short bar that starts a section a pickup: its silent beats are no chord, and its double bar is a single one', () => {
    const pickup = melodyOf('Song', [
      measure(1, ['C4:1', 'r:1'], { chords: [[0, 'G']], barline: 'double', section: 'CHORUS' }),
      measure(2, ['C4:4'], { chords: [[0, 'C']] }),
      measure(3, ['C4:4'], { chords: [[0, 'F']], barline: 'final' }),
    ])
    const placed = sectionPlacements(pickup, 'C', 'C', [chartSection('Chorus', 'G', 'C', 'F')], [])
    const bars = placed[0]?.bars ?? []
    assert.equal(bars[0]?.lead, 2)
    assert.equal(bars[0]?.barline, 'single')
    assert.deepEqual(
      bars[0]?.chords.map(c => `${c.beat}:${c.text}`),
      ['0:N.C.', '2:G']
    )
  })

  it('leaves out a second-time ending’s chord the sheet has no bar for, and keeps a first-time one', () => {
    const line = (lead: string, ...chords: string[]) => ({
      segments: [{ chord: '', lyrics: lead }, ...chords.map(chord => ({ chord, lyrics: 'x' }))],
    })
    const chorus: ChartSection = {
      type: 'section',
      label: 'Chorus',
      lines: [line('Words ', 'F', 'C'), line('(2nd Ending) To ', 'Bb')],
    }
    const placed = sectionPlacements(sheet(), 'C', 'C', [chorus], [])
    assert.deepEqual(
      placed[0]?.bars.flatMap(b => b.chords.map(c => c.text)),
      ['F', 'C']
    )
  })

  it('takes the step the lyrics point to over another with the same chords', () => {
    const twice = melodyOf('Song', [
      measure(1, ['C4:4:one'], { chords: [[0, 'C']], section: 'VERSE' }),
      measure(2, ['C4:4:two'], { chords: [[0, 'G']] }),
      measure(3, ['C4:4:three'], { chords: [[0, 'C']], section: 'CHORUS' }),
      measure(4, ['C4:4:four'], { chords: [[0, 'G']], barline: 'final' }),
    ])
    const placed = sectionPlacements(
      twice,
      'C',
      'C',
      [chartSection('Verse', 'C', 'G'), chartSection('Chorus', 'C', 'G')],
      [
        { label: 'Verse', text: 'one two' },
        { label: 'Chorus', text: 'three four' },
      ]
    )
    assert.deepEqual(first(placed, 0), [0, 1])
    assert.deepEqual(first(placed, 1), [2, 3])
  })
})

describe('a section whose words point to the part of the sheet that has only some of its chords', () => {
  it('is put on the run of parts that has them all, if that is not much longer', () => {
    const song = melodyOf('Song', [
      measure(1, ['C4:4:la'], { chords: [[0, 'C']], section: 'VERSE' }),
      measure(2, ['C4:4:la'], { chords: [[0, 'G']] }),
      measure(3, ['C4:4:la'], { chords: [[0, 'Am']], section: 'CHORUS' }),
      measure(4, ['C4:4:la'], { chords: [[0, 'F']], barline: 'final' }),
    ])
    // (the words are those of the second part, and the chart's section starts in the first)
    const chart: ChartSection = {
      type: 'section',
      label: 'Chorus',
      lines: [{ segments: ['C', 'G', 'Am', 'F'].map(chord => ({ chord, lyrics: 'la ' })) }],
    }
    const placed = sectionPlacements(song, 'C', 'C', [chart], [{ label: 'Chorus', text: 'la la' }])
    assert.deepEqual(
      placed[0]?.bars.map(b => b.measure),
      [0, 1, 2, 3]
    )
  })
})

describe('two sections with the same words', () => {
  it('tells them apart by their chords: the lyrics point to the first, and the second takes its own bars', () => {
    const song = melodyOf('Song', [
      measure(1, ['C4:4:la la'], { chords: [[0, 'C']], section: 'CHORUS 1A' }),
      measure(2, ['C4:4:la la'], { chords: [[0, 'G']] }),
      measure(3, ['C4:4:la la'], { chords: [[0, 'F']], section: 'CHORUS 1B' }),
      measure(4, ['C4:4:la la'], { chords: [[0, 'Dm']], barline: 'final' }),
    ])
    const chorus = (label: string, ...chords: string[]): ChartSection => ({
      type: 'section',
      label,
      lines: [{ segments: chords.map(chord => ({ chord, lyrics: 'la la ' })) }],
    })
    const placed = sectionPlacements(
      song,
      'C',
      'C',
      [chorus('Chorus 1a', 'C', 'G'), chorus('Chorus 1b', 'F', 'Dm')],
      [
        { label: 'Chorus 1a', text: 'la la la la' },
        { label: 'Chorus 1b', text: 'la la la la' },
      ]
    )
    assert.deepEqual(
      placed.map(p => p?.bars.map(b => b.measure)),
      [
        [0, 1],
        [2, 3],
      ]
    )
  })
})

describe('a section that starts before the part the lyrics point to', () => {
  it('takes the run of two steps in order when the one the lyrics point to leaves a chord out, and the run is too long for the other way to take', () => {
    const chart: ChartSection = {
      type: 'section',
      label: 'Verse',
      lines: [
        {
          segments: ['C', 'G', 'Am', 'F', 'Dm'].map(chord => ({ chord, lyrics: 'la ' })),
        },
      ],
    }
    // (eight bars, only the first with a chord, and then the part with the words and the other four chords)
    const lead = Array.from({ length: 8 }, (_, i) =>
      measure(i + 1, ['C4:4'], {
        ...(i === 0 ? { chords: [[0, 'C']] as [number, string][], section: 'INTRO' } : {}),
      })
    )
    const verse = ['G', 'Am', 'F', 'Dm'].map((chord, i) =>
      measure(i + 9, ['C4:4:la'], {
        chords: [[0, chord]],
        ...(i === 0 ? { section: 'VERSE' } : {}),
        ...(i === 3 ? { barline: 'final' as const } : {}),
      })
    )
    const placed = sectionPlacements(
      melodyOf('Song', [...lead, ...verse]),
      'C',
      'C',
      [chart],
      [{ label: 'Verse', text: 'la la la la' }]
    )
    assert.equal(placed[0]?.matched, 5)
    assert.equal(placed[0]?.bars.length, 12)
  })
})

describe('what the sheet shows again', () => {
  it('shows the last chord of the nearest bar before that has one, past bars with none', () => {
    const none = { chords: [] }
    const bars = [{ chords: [{ beat: 0, text: 'C', how: 'exact' as const }] }, none, none]
    assert.equal(emptyBarShows(bars, 2)?.text, 'C')
    assert.equal(emptyBarShows([none], 1), null)
  })

  it('moves chords on one beat on by half a beat, as far as the bar goes', () => {
    const spread = spreadChords(
      [
        { beat: 3.5, text: 'A' },
        { beat: 3.5, text: 'B' },
      ],
      4
    )
    assert.equal(spread.length, 2)
  })

  it('moves on by half a beat a chord the ones before it have run into', () => {
    const chords = ['a', 'b', 'c'].map(text => ({ beat: 0, text }))
    const spread = spreadChords([...chords, { beat: 1, text: 'd' }], 4)
    assert.deepEqual(
      spread.map(c => c.beat),
      [0, 0.5, 1, 1.5]
    )
  })

  it('has the major seventh of a bare delta, and the same chord of a delta seventh', () => {
    assert.equal(chordKey('CΔ'), chordKey('Cmaj7'))
    assert.equal(chordKey('CΔ7'), chordKey('Cmaj7'))
  })
})
