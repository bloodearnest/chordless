import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Score, ScoreDirection } from '../src/js/score/score.ts'
import {
  lyricSimilarity,
  matchChart,
  matchVerses,
  type PlayStep,
  playOrder,
  playSteps,
  sheetSections,
  sings,
  stepWords,
  verseRows,
} from '../src/js/score/score-structure.ts'
import { bar, melodyOf, note } from './score-build.ts'

interface Spec {
  section?: string
  repeatStart?: boolean
  end?: boolean
  ending?: string
  endingStart?: boolean
  dirs?: Partial<ScoreDirection>[]
  /** One word per note: the first verse */
  words?: string[]
  /** The syllables of each note, a list per verse */
  notes?: string[][]
}

/** A melody of measures that are each a few notes; `words` and `notes` give their syllables */
function melody(specs: Spec[]): Score {
  return melodyOf(
    null,
    specs.map((s, i) =>
      bar(
        (s.notes ?? s.words?.map(w => [w]) ?? [[]]).map(syllables =>
          note('C', 4, { duration: 4, syllables })
        ),
        {
          number: i + 1,
          section: s.section ?? null,
          barline: s.end ? 'repeat-end' : 'single',
          directions: (s.dirs ?? []).map(d => ({
            kind: 'text',
            al: null,
            time: null,
            text: '',
            ...d,
          })),
          repeatStart: !!s.repeatStart,
          ending: s.ending
            ? { label: s.ending, start: s.endingStart !== false, stop: true, closed: false }
            : null,
        }
      )
    )
  )
}

const played = (m: Score) => playOrder(m).map(p => p.measure)

describe('the play order of a lead sheet', () => {
  it('goes back once more after the last ending, where a time before it has none (O Come All You Unfaithful’s four verses)', () => {
    // (|: verse, back by an ending for 1 and 3 :| chorus, D.S. al Coda)
    const four = melody([
      { dirs: [{ kind: 'segno' }] },
      { repeatStart: true },
      { ending: '1,3', end: true },
      { dirs: [{ kind: 'to-coda', time: 2 }] },
      { dirs: [{ kind: 'da-segno', al: 'coda' }] },
      { dirs: [{ kind: 'coda' }] },
    ])
    assert.deepEqual(played(four), [0, 1, 2, 1, 3, 4, 0, 1, 2, 1, 3, 5])
    // (one that has an ending for each time is played as often as they say)
    const two = melody([
      { repeatStart: true },
      { ending: '1', end: true },
      { ending: '2', end: true },
      {},
    ])
    assert.deepEqual(played(two), [0, 1, 0, 2, 3])
  })

  it('plays a repeat twice, and three times where it says so', () => {
    const twice = melody([{}, { repeatStart: true }, { end: true }, {}])
    assert.deepEqual(played(twice), [0, 1, 2, 1, 2, 3])
    const three = melody([
      { repeatStart: true, dirs: [{ kind: 'text', text: 'Play 3 times' }] },
      { end: true },
      {},
    ])
    assert.deepEqual(played(three), [0, 1, 0, 1, 0, 1, 2])
    const x4 = melody([{ dirs: [{ kind: 'text', text: '(4x)' }] }, { end: true }])
    assert.deepEqual(played(x4), [0, 1, 0, 1, 0, 1, 0, 1])
    // a "2nd x" instruction is not a count
    const second = melody([{ dirs: [{ kind: 'text', text: '(2nd x a cappella)' }] }, { end: true }])
    assert.equal(played(second).length, 4)
  })

  it('goes back to the first pass after the last ending, so the next repeat is played twice too ("Praise": the intro, then the ending)', () => {
    // (a repeat with a first and a second ending, then a part, then another repeat that is a bare one)
    const m = melody([
      { repeatStart: true },
      { ending: '1', end: true },
      { ending: '2' },
      {},
      { repeatStart: true },
      { end: true },
      {},
    ])
    const order = playOrder(m)
    assert.deepEqual(
      order.map(p => p.measure),
      [0, 1, 0, 2, 3, 4, 5, 4, 5, 6]
    )
    // (the pass is 1 again for what follows the last ending, and the second repeat has its own first and second)
    assert.deepEqual(
      order.map(p => p.pass),
      [1, 1, 2, 2, 1, 1, 1, 2, 2, 1]
    )
  })

  it('takes a repeat back to the top when no sign starts it', () => {
    assert.deepEqual(played(melody([{}, { end: true }, {}])), [0, 1, 0, 1, 2])
  })

  it('plays the first ending the first time and the second the second', () => {
    const m = melody([{ repeatStart: true }, { ending: '1', end: true }, { ending: '2' }, {}])
    assert.deepEqual(played(m), [0, 1, 0, 2, 3])
    const three = melody([
      { repeatStart: true, dirs: [{ kind: 'text', text: 'Play 3 times' }] },
      { ending: '1,2', end: true },
      { ending: '3' },
    ])
    assert.deepEqual(played(three), [0, 1, 0, 1, 0, 2])
  })

  it('follows D.S. al Coda: back to the segno, on to "to Coda", across to the coda', () => {
    const m = melody([
      {},
      { dirs: [{ kind: 'segno' }] },
      { dirs: [{ kind: 'to-coda' }] },
      { dirs: [{ kind: 'da-segno', al: 'coda' }] },
      { dirs: [{ kind: 'coda' }] },
      {},
    ])
    assert.deepEqual(played(m), [0, 1, 2, 3, 1, 2, 4, 5])
  })

  it('starts the coda at its first sign where the sign and its label are on bars that follow one another', () => {
    // ("Joy": the whole-note bar has the sign, the bar after has the label "Coda"; the music goes on through both to the verse)
    const m = melody([
      { dirs: [{ kind: 'segno' }] },
      { dirs: [{ kind: 'to-coda', time: 2 }] },
      { dirs: [{ kind: 'da-segno', al: 'coda' }] },
      { dirs: [{ kind: 'coda' }] },
      { dirs: [{ kind: 'coda', text: 'Coda' }] },
      {},
    ])
    assert.deepEqual(played(m), [0, 1, 2, 0, 1, 3, 4, 5])
  })

  it('follows D.C. al Fine, and does not take the repeats again after a jump', () => {
    const m = melody([
      { repeatStart: true },
      { end: true },
      { dirs: [{ kind: 'fine' }] },
      { dirs: [{ kind: 'da-capo', al: 'fine' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 0, 1, 2, 3, 0, 1, 2])
  })

  it('plays the last ending after a jump', () => {
    const m = melody([
      { dirs: [{ kind: 'segno' }] },
      { ending: '1', end: true },
      { ending: '2', dirs: [{ kind: 'da-segno' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 0, 2, 0, 2])
  })

  it('ends a runaway sheet instead of looping for ever', () => {
    const loop = melody([{ dirs: [{ kind: 'da-capo' }] }])
    assert.ok(played(loop).length < 10)
  })
})

describe('repeats after a jump, and endings that say how many times', () => {
  it('plays a repeat three times where its endings are numbered to three, each time through its own', () => {
    // (Waiting Here For You's last chorus: 1st and 2nd endings with repeat signs, then a 3rd)
    const m = melody([
      { repeatStart: true },
      { ending: '1', end: true },
      { ending: '2', end: true },
      { ending: '3' },
      {},
    ])
    assert.deepEqual(played(m), [0, 1, 0, 2, 0, 3, 4])
  })

  it('counts a repeat’s times on past a D.S., where its endings are numbered on', () => {
    // (Way Maker's TAG 1a: endings 1 and 3, 2 and 4; twice before the D.S. and twice after it)
    const m = melody([
      { repeatStart: true, dirs: [{ kind: 'segno' }] },
      { ending: '1,3', end: true },
      { ending: '2,4' },
      { dirs: [{ kind: 'da-segno' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 0, 2, 3, 0, 1, 0, 2, 3])
  })

  it('goes to the coda the time a "4th time to Coda" says, and plays the repeat until then', () => {
    // (Way Maker's last CHORUS: endings 1 and 3, then 2, and "4th time to Coda" before them)
    const m = melody([
      { repeatStart: true, dirs: [{ kind: 'segno' }] },
      { dirs: [{ kind: 'to-coda', time: 4 }] },
      { ending: '1,3', end: true },
      { ending: '2' },
      { dirs: [{ kind: 'da-segno', al: 'coda' }] },
      { dirs: [{ kind: 'coda' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 2, 0, 1, 3, 4, 0, 1, 2, 0, 1, 5])
  })

  it('counts a "4th time to Coda" through the song: a plain repeat is twice before the D.S., then twice more to the coda', () => {
    // (Behold Him's CHORUS 2)
    const m = melody([
      { repeatStart: true, dirs: [{ kind: 'segno' }] },
      { dirs: [{ kind: 'to-coda', time: 4 }] },
      { end: true },
      { dirs: [{ kind: 'da-segno', al: 'coda' }] },
      { dirs: [{ kind: 'coda' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 2, 0, 1, 2, 3, 0, 1, 2, 0, 1, 4])
  })

  it('lands a jump in the repeat it falls in, and goes on with that repeat’s times', () => {
    // (See His Love's D.S. lands in its verse, which is played twice before it: the third time takes the last ending)
    const m = melody([
      { repeatStart: true },
      { dirs: [{ kind: 'segno' }] },
      { ending: '1', end: true },
      { ending: '2,3' },
      { dirs: [{ kind: 'da-segno' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 2, 0, 1, 3, 4, 1, 3, 4])
  })

  it('takes a plain "To Coda" in a repeat after a D.S. al Coda, the first time it passes it', () => {
    const m = melody([
      { repeatStart: true, dirs: [{ kind: 'segno' }] },
      { dirs: [{ kind: 'to-coda' }] },
      { end: true },
      { dirs: [{ kind: 'da-segno', al: 'coda' }] },
      { dirs: [{ kind: 'coda' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 2, 0, 1, 2, 3, 0, 1, 4])
  })

  it('takes each D.S. or D.C. once, a later one too: a D.C., then a D.S. al Coda, then "Last time to Coda"', () => {
    // (God Is Able, Great Are You Lord and Indescribable: a first jump back, then a second to the coda)
    const m = melody([
      {},
      { dirs: [{ kind: 'segno' }] },
      { dirs: [{ kind: 'to-coda' }] },
      { dirs: [{ kind: 'da-capo' }] },
      {},
      { dirs: [{ kind: 'da-segno', al: 'coda' }] },
      { dirs: [{ kind: 'coda' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 2, 3, 0, 1, 2, 3, 4, 5, 1, 2, 6])
  })

  it('plays the bar a jump lands on, though it is an ending', () => {
    // (No Other Name's D.S. lands on its verse's 2nd ending, the pickup into the chorus)
    const m = melody([
      { repeatStart: true },
      { ending: '1', end: true },
      { ending: '2', dirs: [{ kind: 'segno' }] },
      { dirs: [{ kind: 'da-segno' }] },
    ])
    assert.deepEqual(played(m), [0, 1, 0, 2, 3, 2, 3])
  })

  it('takes endings with no repeat sign by the times they are come to: a D.C. from the 1st', () => {
    // (One Thing Remains' chorus: its 1st ending is the D.C., the 2nd goes on)
    const m = melody([{}, { ending: '1', dirs: [{ kind: 'da-capo' }] }, { ending: '2' }, {}])
    assert.deepEqual(played(m), [0, 1, 0, 2, 3])
  })

  it('does not take again a repeat it played before a D.C., but takes one it first meets past where it jumped from', () => {
    // (a repeat, then a D.C. back to the start, then past the jump a repeat with three endings)
    const m = melody([
      { repeatStart: true },
      { end: true },
      { dirs: [{ kind: 'da-capo', text: 'D.C.' }] },
      { repeatStart: true },
      { ending: '1', end: true },
      { ending: '2', end: true },
      { ending: '3' },
    ])
    assert.deepEqual(played(m), [0, 1, 0, 1, 2, 0, 1, 2, 3, 4, 3, 5, 3, 6])
  })
})

describe('the sections a sheet plays through', () => {
  const song = melody([
    { section: 'VERSE', words: ['Hold', 'the', 'light', 'high', 'tonight'] },
    { repeatStart: true, section: 'CHORUS', words: ['Sing', 'out', 'loud', 'and', 'clear'] },
    { end: true, words: ['A', 'new', 'song', 'rise', 'now'] },
  ])

  it('lists the boxed sections, and an unnamed one before the first box', () => {
    assert.deepEqual(
      sheetSections(song).map(s => [s.name, s.from, s.to]),
      [
        ['VERSE', 0, 1],
        ['CHORUS', 1, 3],
      ]
    )
    const pickup = melody([{}, { section: 'INTRO' }])
    assert.deepEqual(
      sheetSections(pickup).map(s => s.name),
      ['', 'INTRO']
    )
  })

  it('groups the order into steps, and reads each pass its own verse', () => {
    const steps = playSteps(song)
    assert.deepEqual(
      steps.map(s => [s.section, s.from, s.to, s.pass]),
      [
        [0, 0, 1, 1],
        [1, 1, 3, 1],
        [1, 1, 3, 2],
      ]
    )
    // one verse written for a chorus that is sung twice: the second time reads the first
    assert.deepEqual(stepWords(song, steps[2] as PlayStep), [
      'sing',
      'out',
      'loud',
      'and',
      'clear',
      'a',
      'new',
      'song',
      'rise',
      'now',
    ])
  })

  it('joins hyphenated syllables into words', () => {
    const m = melody([{ section: 'A', words: ['Ho-', 'ly', 'one'] }])
    assert.deepEqual(stepWords(m, playSteps(m)[0] as PlayStep), ['holy', 'one'])
  })

  it('keeps an ending skipped in the middle of a go as a gap, and has the words of cue notes too', () => {
    const m = melody([
      { section: 'A', repeatStart: true, words: ['one'] },
      { ending: '1', end: true, words: ['two'] },
      { ending: '2', words: ['three'] },
    ])
    const [first, second] = playSteps(m) as [PlayStep, PlayStep]
    assert.deepEqual(first.spans, [[0, 2]])
    assert.deepEqual(second.spans, [
      [0, 1],
      [2, 3],
    ])
    // (a word in small print, in a voice of its own, that comes in after the sung one)
    m.measures[0]?.voices.push([
      note('C', 4, { start: 2, cue: true, syllables: ['so'] }),
      note('D', 4, { start: 3, cue: true }),
    ])
    assert.deepEqual(stepWords(m, second), ['one', 'so', 'three'])
  })

  it('counts a verse whose only words in a section are in small print', () => {
    const m = melody([{ section: 'A', words: ['one'] }])
    const [step] = playSteps(m) as [PlayStep]
    assert.equal(verseRows(m, step), 1)
    assert.equal(sings(m, step, 1), false)
    m.measures[0]?.voices.push([note('C', 4, { start: 2, cue: true, syllables: ['', 'so'] })])
    assert.equal(verseRows(m, step), 2)
    assert.equal(sings(m, step, 1), true)
  })

  it('reads the verse of the pass where each has its own', () => {
    const m = melody([
      {
        section: 'A',
        repeatStart: true,
        notes: [
          ['one', 'five'],
          ['two', 'six'],
        ],
      },
      { end: true, notes: [['three', 'seven']] },
    ])
    const [first, second] = playSteps(m) as [PlayStep, PlayStep]
    assert.deepEqual(stepWords(m, first), ['one', 'two', 'three'])
    assert.deepEqual(stepWords(m, second), ['five', 'six', 'seven'])
  })

  /** A verse and a chorus sung twice, its last bar in a 1st ending that goes on into a turnaround, and in the ending after it */
  const chorusCut = (label: string, after: Spec[]) =>
    melody([
      { section: 'VERSE', repeatStart: true },
      { section: 'CHORUS' },
      { ending: '1' },
      { ending: '1', endingStart: false, section: 'TURNAROUND' },
      { ending: '1', endingStart: false, end: true },
      { ending: label },
      ...after,
    ])
  const sung = (m: Score) =>
    playSteps(m).map(step => [sheetSections(m)[step.section]?.name, step.spans])

  it('gives the 2nd ending to the section the 1st one began in, not to the box within the 1st (All Hail King Jesus’s turnaround)', () => {
    const m = chorusCut('2', [{ section: 'BRIDGE' }])
    assert.deepEqual(sung(m), [
      ['VERSE', [[0, 1]]],
      ['CHORUS', [[1, 3]]],
      ['TURNAROUND', [[3, 5]]],
      ['VERSE', [[0, 1]]],
      [
        'CHORUS',
        [
          [1, 2],
          [5, 6],
        ],
      ],
      ['BRIDGE', [[6, 7]]],
    ])
  })

  it('does so for as many bars as the 1st ending had before that box: what the 2nd has after them is the box’s (Cornerstone)', () => {
    const m = chorusCut('2', [{ ending: '2', endingStart: false }, { section: 'BRIDGE' }])
    assert.deepEqual(sung(m).slice(4), [
      [
        'CHORUS',
        [
          [1, 2],
          [5, 6],
        ],
      ],
      ['TURNAROUND', [[6, 7]]],
      ['BRIDGE', [[7, 8]]],
    ])
  })

  it('leaves an ending that starts with its box, and the bars after the endings, in the box they are in', () => {
    const m = melody([
      { section: 'CHORUS', repeatStart: true },
      { ending: '1', section: 'TURNAROUND', end: true },
      { ending: '2' },
      {},
    ])
    assert.deepEqual(sung(m), [
      ['CHORUS', [[0, 1]]],
      ['TURNAROUND', [[1, 2]]],
      ['CHORUS', [[0, 1]]],
      ['TURNAROUND', [[2, 3]]],
      // (the bars after a repeat are a first time through again)
      ['TURNAROUND', [[3, 4]]],
    ])
  })
})

describe('matching steps to the chart by lyrics', () => {
  const sentence = (text: string) => text.split(' ')
  const song = melody([
    { section: 'VERSE', words: sentence('Hold the light high tonight for all to see') },
    {
      section: 'CHORUS',
      repeatStart: true,
      words: sentence('Sing out loud and clear to the world'),
    },
    { end: true },
  ])
  const chart = [
    { label: 'Verse 1', text: 'Hold the light high tonight for all to see' },
    { label: 'Chorus 1', text: 'Sing out loud and clear to the world' },
    { label: 'Chorus 2', text: 'Sing out loud and clear to the world' },
  ]

  it('is alike for the same words and not for others', () => {
    assert.equal(lyricSimilarity(['a', 'b', 'c'], ['a', 'b', 'c']), 1)
    assert.equal(lyricSimilarity(['a', 'b', 'c'], ['x', 'y', 'z']), 0)
    assert.equal(lyricSimilarity([], ['x']), 0)
    assert.ok(lyricSimilarity(['a', 'b', 'c'], ['c', 'b', 'a']) > 0)
  })

  it('gives identical sections to the first one not used, so a repeated chorus is Chorus 1 then 2', () => {
    const matched = matchChart(song, playSteps(song), chart)
    assert.deepEqual(
      matched.map(m => m.label),
      ['Verse 1', 'Chorus 1', 'Chorus 2']
    )
  })

  it('goes by the name for a step with no words, and says null where nothing is near', () => {
    const quiet = melody([{ section: 'INTRO' }, { section: 'BRIDGE', words: ['zz'] }])
    const matched = matchChart(quiet, playSteps(quiet), [
      { label: 'Intro', text: '' },
      { label: 'Verse', text: 'something quite different here' },
    ])
    assert.deepEqual(
      matched.map(m => m.label),
      ['Intro', null]
    )
  })

  it('reads every verse written under a section', () => {
    const strophic = melody([
      {
        section: 'V',
        notes: [
          ['one', 'five'],
          ['two', 'six'],
          ['three', 'seven'],
        ],
      },
    ])
    const labels = matchVerses(strophic, playSteps(strophic)[0] as PlayStep, [
      { label: 'Verse 1', text: 'one two three' },
      { label: 'Verse 2', text: 'five six seven' },
    ])
    assert.deepEqual(labels, ['Verse 1', 'Verse 2'])
  })
})

describe('a coda the sheet does not box', () => {
  const dir = (kind: ScoreDirection['kind'], text = ''): ScoreDirection =>
    ({ kind, text, al: null, time: null }) as unknown as ScoreDirection
  /** A sheet: a VERSE box of four bars, then `coda` bars, the first with the coda's sign, and perhaps a box after */
  const sheet = (coda: number, boxAt: number | null = null) =>
    melodyOf(
      'Song',
      Array.from({ length: 4 + coda + 2 }, (_, i) =>
        bar([note('C')], {
          number: i + 1,
          section: i === 0 ? 'VERSE' : i === boxAt ? 'ENDING' : null,
          directions: i === 4 ? [dir('coda')] : [],
        })
      )
    )
  const names = (score: Score) =>
    sheetSections(score).map(section => `${section.name}@${section.from + 1}`)

  it('is a section of its own where it is eight bars or more: Great Is Your Faithfulness’s bridge', () => {
    assert.deepEqual(names(sheet(9)), ['VERSE@1', 'CODA@5'])
  })

  it('is one where it is shorter, if it has a line of words that is not what the music it is jumped to from goes on with', () => {
    // (Who You Say I Am's "Yes, I am who You say I am")
    const song = (coda: string[], jumps = true) =>
      melody([
        {
          section: 'CHORUS',
          words: ['who', 'I'],
          dirs: jumps ? [{ kind: 'segno' }, { kind: 'to-coda' }] : [],
        },
        { words: ['am', 'in', 'You', 'Lord'] },
        { section: 'VERSE', words: ['ooh'], dirs: jumps ? [{ kind: 'da-segno', al: 'coda' }] : [] },
        { words: coda, dirs: [{ kind: 'coda' }] },
      ])
    const own = ['yes', 'this', 'is', 'me']
    assert.deepEqual(names(song(own)), ['CHORUS@1', 'VERSE@3', 'CODA@4'])
    assert.deepEqual(names(song(['am', 'in', 'You', 'Lord'])), ['CHORUS@1', 'VERSE@3'])
    assert.deepEqual(names(song(['a', 'few', 'more'])), ['CHORUS@1', 'VERSE@3'])
    // (never jumped to: it is only what comes next)
    assert.deepEqual(names(song(own, false)), ['CHORUS@1', 'VERSE@3'])
  })

  it('is an ending of the section it is in where it is shorter, and a box at or just after its sign is its own', () => {
    assert.deepEqual(names(sheet(3)), ['VERSE@1'])
    assert.deepEqual(names(sheet(9, 5)), ['VERSE@1', 'ENDING@6'])
  })
})
