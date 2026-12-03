import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { deriveChordPro, deriveSections } from '../src/js/derive-chordpro.ts'
import { bar, measure, melodyOf, note, rest } from './score-build.ts'

const sheet = (...measures: ReturnType<typeof measure>[]) => melodyOf(null, measures)

describe('deriveChordPro', () => {
  it('puts a chord over the word it falls on, and joins the syllables of a word', () => {
    const score = sheet(
      measure(1, ['C4:1:Ho-', 'D4:1:ly', 'E4:1:is', 'F4:1:He.'], {
        section: 'Verse',
        chords: [
          [0, 'C'],
          [2, 'F'],
        ],
      })
    )
    assert.equal(deriveChordPro(score), '{comment: Verse}\n[C]Holy [F]is He.\n')
  })

  it('names a section of no name "Section"', () => {
    const score = sheet(measure(1, ['C4:4:Hi.'], { chords: [[0, 'G']] }))
    assert.equal(deriveChordPro(score), '{comment: Section}\n[G]Hi.\n')
  })

  it('puts a chord between two notes on the next word, and drops one after the last', () => {
    const score = sheet(
      measure(1, ['C4:2:Sing', 'C4:2:on'], {
        section: 'V',
        chords: [
          [0, 'C'],
          [0.5, 'G'],
          [3, 'D'],
        ],
      })
    )
    // (the G, between two notes, goes to the next word; the D is after the last, so on none)
    assert.equal(deriveChordPro(score), '{comment: V}\n[C]Sing [G]on\n')
  })

  it('makes a verse of each line of words under the notes, and numbers them', () => {
    const m = bar([note('C', 4, { duration: 4, syllables: ['One', 'Two'] })], {
      section: 'Verse',
    })
    const sections = deriveSections(melodyOf(null, [m]))
    assert.deepEqual(
      sections.map(s => [s.verse, s.lines[0]?.[0]?.text]),
      [
        [1, 'One '],
        [2, 'Two '],
      ]
    )
  })

  it('leaves a second ending out of the first verse and reads it in the second', () => {
    const verse = (words: string[], ending?: string) =>
      bar([note('C', 4, { duration: 4, syllables: words })], {
        ...(ending ? { ending: { label: ending, start: true, stop: true, closed: false } } : {}),
      })
    const score = melodyOf(null, [
      { ...verse(['a', 'a']), section: 'V' },
      verse(['first', ''], '1'),
      verse(['', 'second'], '2'),
    ])
    const [v1, v2] = deriveSections(score)
    assert.equal(
      v1?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'a first'
    )
    assert.equal(
      v2?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'a second'
    )
  })

  it('gives a section with no words as its chords', () => {
    const score = sheet(
      measure(1, ['r:4'], {
        section: 'Instrumental',
        chords: [
          [0, 'C'],
          [2, 'G'],
        ],
      })
    )
    const [s] = deriveSections(score)
    assert.equal(s?.lyrical, false)
    assert.deepEqual(
      s?.lines[0]?.map(w => w.chord),
      ['C', 'G']
    )
    assert.equal(deriveChordPro(score), '{comment: Instrumental}\n[C][G]\n')
  })

  it('starts a section with the words that lead into it, from the measure before', () => {
    const lead = bar(
      [
        rest({ start: 0, duration: 2 }),
        note('C', 4, { start: 2, duration: 2, syllables: ['Come'] }),
      ],
      {
        section: 'Verse',
      }
    )
    const next = bar([note('C', 4, { duration: 4, syllables: ['now'] })], { section: 'Chorus' })
    const [verse, chorus] = deriveSections(melodyOf(null, [lead, next]))
    // (the pickup is the chorus's, and the verse stops before it)
    assert.equal(verse?.lyrical, false)
    assert.equal(
      chorus?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'Come now'
    )
  })

  it('breaks a line after a sentence that has four words', () => {
    const words = ['One', 'two', 'three', 'four.', 'Five', 'six']
    const score = sheet(
      measure(
        1,
        words.map(w => `C4:1:${w}`),
        { section: 'V', beats: 6 }
      )
    )
    assert.equal(deriveChordPro(score), '{comment: V}\nOne two three four.\nFive six\n')
  })

  it('is the same every time', () => {
    const score = sheet(measure(1, ['C4:4:Hi'], { section: 'A', chords: [[0, 'C']] }))
    assert.equal(deriveChordPro(score), deriveChordPro(score))
  })
})
