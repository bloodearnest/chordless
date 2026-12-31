import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { deriveChordPro, deriveSections } from '../src/js/chart/derive-chordpro.ts'
import type { ScoreDirection } from '../src/js/score/score.ts'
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

  it('has the words in small print where they are sung, and none for a cue line with no words', () => {
    const m = bar(
      [note('C', 4, { duration: 2, syllables: ['One'] }), rest({ start: 2, duration: 2 })],
      {
        section: 'V',
        chords: [{ start: 2, text: 'F' }],
      }
    )
    m.voices.push([
      note('E', 4, { start: 1, cue: true }),
      note('E', 4, { start: 2, cue: true, syllables: ['and'] }),
      note('F', 4, { start: 3, cue: true, syllables: ['so.'] }),
    ])
    assert.equal(deriveChordPro(melodyOf(null, [m])), '{comment: V}\nOne [F]and so.\n')
  })

  it('gives a pickup in small print to the section it leads into', () => {
    const words = (texts: string[], section: string) =>
      measure(
        1,
        texts.map(t => `C4:${4 / texts.length}:${t}`),
        { section }
      )
    const last = bar([
      note('C', 4, { duration: 2, syllables: ['end.'] }),
      rest({ start: 2, duration: 2 }),
    ])
    last.voices.push([note('E', 4, { start: 3, cue: true, syllables: ['So'] })])
    const score = sheet(words(['One', 'two'], 'A'), last, words(['three', 'four.'], 'B'))
    assert.equal(
      deriveChordPro(score),
      '{comment: A}\nOne two end.\n\n{comment: B}\nSo three four.\n'
    )
  })

  it('names words with no name over them a verse', () => {
    const score = sheet(measure(1, ['C4:4:Hi.'], { chords: [[0, 'G']] }))
    assert.equal(deriveChordPro(score), '{comment: Verse}\n[G]Hi.\n')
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
    // (the pickup is the chorus's, and the verse is only that: nothing)
    const [chorus, ...others] = deriveSections(melodyOf(null, [lead, next]))
    assert.equal(others.length, 0)
    assert.equal(
      chorus?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'Come now'
    )
  })

  it('is the same every time', () => {
    const score = sheet(measure(1, ['C4:4:Hi'], { section: 'A', chords: [[0, 'C']] }))
    assert.equal(deriveChordPro(score), deriveChordPro(score))
  })
})

describe('deriveChordPro, structure', () => {
  const ending = (label: string) => ({ label, start: true, stop: true, closed: false })
  const words = (sections: ReturnType<typeof deriveSections>) =>
    sections.map(s =>
      s.lines
        .flat()
        .map(w => w.text.trim())
        .join(' ')
    )

  it('plays the last ending in every verse after it, and a first ending only in the first', () => {
    const score = melodyOf(null, [
      bar([note('C', 4, { duration: 4, syllables: ['a', 'a', 'a'] })], { section: 'V' }),
      bar([note('C', 4, { duration: 4, syllables: ['one', '', ''] })], { ending: ending('1') }),
      bar([note('C', 4, { duration: 4, syllables: ['', 'two', 'two'] })], { ending: ending('2') }),
    ])
    assert.deepEqual(words(deriveSections(score)), ['a one', 'a two', 'a two'])
  })

  it('reads a box’s last row with its last ending where asked, where it has more endings than rows', () => {
    // (Indescribable's CHORUS 1 & 2: two rows and three endings, its second row (Chorus 2) sung the third time)
    const score = melodyOf(null, [
      bar([note('C', 4, { duration: 4, syllables: ['a', 'b'] })], { section: 'C' }),
      bar([note('C', 4, { duration: 4, syllables: ['one'] })], { ending: ending('1') }),
      bar([note('C', 4, { duration: 4, syllables: ['two'] })], { ending: ending('2') }),
      bar([note('C', 4, { duration: 4, syllables: ['three'] })], { ending: ending('3') }),
    ])
    assert.deepEqual(words(deriveSections(score)), ['a one', 'b two'])
    assert.deepEqual(words(deriveSections(score, { lastRowLastPass: true })), ['a one', 'b three'])
  })

  describe('an ending for some of the times through', () => {
    const rows = (syllables: string[], label?: string) =>
      bar([note('C', 4, { duration: 4, syllables })], label ? { ending: ending(label) } : {})
    const verse = (...syllables: string[]) => ({ ...rows(syllables), section: 'V' })

    it('has a row for each of those, in order: the first is not the first verse’s', () => {
      // (Man Of Sorrows: "thorns" and "tree" are the 2nd verse's and the 3rd's)
      const score = melodyOf(null, [
        verse('a', 'b', 'c'),
        rows(['laid'], '1'),
        rows(['of', 'to'], '2,3'),
        rows(['thorns', 'tree'], '2,3'),
      ])
      assert.deepEqual(words(deriveSections(score)), ['a laid', 'b of thorns', 'c to tree'])
      const apart = melodyOf(null, [
        verse('a', 'b', 'c', 'd'),
        rows(['side', 'by'], '1,3'),
        rows(['life', 'sight'], '2,4'),
      ])
      assert.deepEqual(words(deriveSections(apart)), ['a side', 'b life', 'c by', 'd sight'])
    })

    it('has the rows of the verses where they are sung more times than there are', () => {
      // (Spirit Break Out: two verses, and a third time)
      const score = melodyOf(null, [verse('a', 'b'), rows(['x'], '1'), rows(['one', 'two'], '2,3')])
      assert.deepEqual(words(deriveSections(score)), ['a x', 'b two'])
    })

    it('has the rows of the verses where each of them has its own there', () => {
      const score = melodyOf(null, [
        verse('a', 'b', 'c'),
        rows(['x'], '1'),
        rows(['', 'two', 'three'], '2,3'),
      ])
      assert.deepEqual(words(deriveSections(score)), ['a x', 'b two', 'c three'])
    })
  })

  it('reads an ending that has no words for a verse with the first words it has', () => {
    const score = melodyOf(null, [
      bar([note('C', 4, { duration: 4, syllables: ['a', 'b'] })], { section: 'V' }),
      bar([note('C', 4, { duration: 4, syllables: ['tail'] })], { ending: ending('1,2') }),
    ])
    assert.deepEqual(words(deriveSections(score)), ['a tail', 'b tail'])
  })

  it('skips a note that has no syllable', () => {
    const score = melodyOf(null, [
      bar(
        [
          note('C', 4, { start: 0, duration: 2, syllables: ['go'] }),
          note('D', 4, { start: 2, duration: 2, syllables: [''] }),
        ],
        { section: 'V' }
      ),
    ])
    assert.deepEqual(words(deriveSections(score)), ['go'])
  })

  it('has a pickup before the first named section in that section', () => {
    const score = sheet(
      measure(1, ['C4:1:Go'], { chords: [[0, 'G']] }),
      measure(2, ['C4:4:now'], { section: 'Verse' })
    )
    const [s, ...others] = deriveSections(score)
    assert.equal(others.length, 0)
    assert.equal(s?.name, 'Verse')
    assert.deepEqual(words([s as never]), ['Go now'])
  })

  it('gives no pickup where the measure before has no rest before its words, or a short one, or no words', () => {
    const lead = (events: ReturnType<typeof note | typeof rest>[]) => bar(events, { section: 'A' })
    const next = bar([note('C', 4, { duration: 4, syllables: ['x'] })], { section: 'B' })
    for (const events of [
      [note('C', 4, { duration: 4, syllables: ['full'] })],
      [rest({ duration: 0.5 }), note('C', 4, { start: 0.5, duration: 3.5, syllables: ['short'] })],
      [rest({ duration: 2 }), note('C', 4, { start: 2, duration: 2, syllables: [''] })],
      [rest({ duration: 1 }), rest({ start: 1, duration: 3 })],
    ]) {
      const sections = deriveSections(melodyOf(null, [lead(events), next]))
      assert.equal(sections.at(-1)?.lines.flat().length, 1, 'only its own word')
    }
  })

  it('gives no pickup where the words after the rest finish a word begun before it', () => {
    const lead = bar(
      [
        note('C', 4, { duration: 1, syllables: ['hal-'] }),
        rest({ start: 1, duration: 1 }),
        note('C', 4, { start: 2, duration: 2, syllables: ['le.'] }),
      ],
      { section: 'A' }
    )
    const next = bar([note('C', 4, { duration: 4, syllables: ['now'] })], { section: 'B' })
    const [a, b] = deriveSections(melodyOf(null, [lead, next]))
    assert.match(words([a as never]).join(), /le\.$/)
    assert.deepEqual(words([b as never]), ['now'])
  })

  it('keeps a chord in the pickup measure that is before the pickup with the section before', () => {
    const lead = bar(
      [rest({ duration: 2 }), note('C', 4, { start: 2, duration: 2, syllables: ['Come'] })],
      {
        section: 'A',
        chords: [
          { start: 0, text: 'G' },
          { start: 2, text: 'C' },
        ],
      }
    )
    const next = bar([note('C', 4, { duration: 4, syllables: ['now'] })], { section: 'B' })
    const [a, b] = deriveSections(melodyOf(null, [lead, next]))
    assert.deepEqual(
      a?.lines[0]?.map(w => w.chord),
      ['G']
    )
    assert.equal(b?.lines[0]?.[0]?.chord, 'C')
  })

  it('puts two chords on one word together', () => {
    const score = sheet(
      measure(1, ['C4:4:Sing'], {
        section: 'V',
        chords: [
          [0, 'C'],
          [0, 'G'],
        ],
      })
    )
    assert.equal(deriveChordPro(score), '{comment: V}\n[C][G]Sing\n')
  })

  it('reads a verse a note has no syllable for as nothing, and numbers the verses in the text', () => {
    const score = melodyOf(null, [
      bar(
        [
          note('C', 4, { start: 0, duration: 2, syllables: ['a', 'b'] }),
          note('D', 4, { start: 2, duration: 2, syllables: ['c'] }),
        ],
        { section: 'Verse' }
      ),
    ])
    assert.equal(deriveChordPro(score), '{comment: Verse 1}\na c\n\n{comment: Verse 2}\nb\n')
  })

  const leadIn = (label: string, last?: string) => {
    const ending = (l: string) => ({ label: l, start: true, stop: true, closed: false })
    const measures = [
      bar([note('C', 4, { duration: 4, syllables: ['a'] })], { section: 'A' }),
      bar([note('C', 4, { duration: 4, syllables: ['b'] })], { ending: ending('1') }),
      bar([rest({ duration: 2 }), note('C', 4, { start: 2, duration: 2, syllables: ['c'] })], {
        ending: ending(label),
      }),
      ...(last
        ? [bar([note('C', 4, { duration: 4, syllables: ['e'] })], { ending: ending(last) })]
        : []),
      bar([note('C', 4, { duration: 4, syllables: ['d'] })], { section: 'B' }),
    ]
    return deriveSections(melodyOf(null, measures)).map(s =>
      s.lines
        .flat()
        .map(w => w.text.trim())
        .join(' ')
    )
  }

  it('has the pickup of an ending that goes on into the next section, though another is for a later time', () => {
    // (Holy Forever's chorus goes back after its "1,3", and on into the pre-chorus after its 2)
    const lead = (word: string) => [
      { ...note('C', 4, { start: 0, duration: 1, syllables: ['ly'] }) },
      { ...note('C', 4, { start: 3, duration: 1, syllables: [word] }) },
    ]
    const ending = (label: string) => ({ label, start: true, stop: true, closed: false })
    const score = (over: Partial<ReturnType<typeof bar>>) =>
      melodyOf(null, [
        bar([note('C', 4, { duration: 4, syllables: ['ho-', 'ho-'] })], {
          section: 'CHORUS 1 & 2',
          repeatStart: true,
        }),
        bar(lead('hear'), { ending: ending('1,3'), barline: 'repeat-end' }),
        bar(lead('Your'), { ending: ending('2'), ...over }),
        bar([note('C', 4, { duration: 4, syllables: ['name'] })], { section: 'PRE-CHORUS' }),
      ])
    const texts = (sections: ReturnType<typeof deriveSections>) =>
      sections.map(({ name, lines }) => [
        name,
        lines
          .flat()
          .map(({ text }) => text)
          .join('')
          .trim(),
      ])
    const goesOn = deriveSections(score({}))
    assert.deepEqual(texts(goesOn).at(-1), ['PRE-CHORUS', 'Your name'])
    // (what leads back into the repeat is said to)
    assert.deepEqual(
      goesOn.map(({ leadsBack }) => leadsBack),
      [1, undefined, undefined]
    )
    const back = { kind: 'da-segno' as const, al: null, time: null, text: 'D.S.' }
    for (const over of [{ barline: 'repeat-end' as const }, { directions: [back] }])
      assert.deepEqual(texts(deriveSections(score(over))).at(-1), ['PRE-CHORUS', 'name'])
  })

  it('has no pickup into a section from an ending that goes back to repeat', () => {
    const ending = (label: string) => ({ label, start: true, stop: true, closed: false })
    const score = melodyOf(null, [
      bar([note('C', 4, { duration: 4, syllables: ['a'] })], { section: 'A' }),
      bar([rest({ duration: 2 }), note('C', 4, { start: 2, duration: 2, syllables: ['c'] })], {
        ending: ending('1'),
      }),
      bar([note('C', 4, { duration: 4, syllables: ['d'] })], { section: 'B', ending: ending('2') }),
      bar([note('C', 4, { duration: 4, syllables: ['e'] })]),
    ])
    const text = deriveSections(score).map(sec =>
      sec.lines
        .flat()
        .map(w => w.text.trim())
        .join(' ')
    )
    // (the ending 2 is for the second time through the first section, so "c" stays there and "e" is all the new one has)
    assert.deepEqual(text, ['a c', 'e'])
  })

  it('has the pickup under the last ending in the section it leads to', () => {
    assert.equal(leadIn('2').at(-1), 'c d')
  })

  it('ends a word in the section it began in, when the next box starts in the middle of it', () => {
    const score = melodyOf(null, [
      bar([note('C', 4, { duration: 4, syllables: ['go-'] })], { section: 'A' }),
      {
        ...bar(
          [note('C', 4, { duration: 2, syllables: ['ing'] }), rest({ start: 2, duration: 2 })],
          {
            section: 'B',
          }
        ),
        chords: [{ start: 0, text: 'G' }],
      },
      bar([note('C', 4, { duration: 4, syllables: ['next'] })]),
    ])
    const [a, b] = deriveSections(score)
    assert.equal(
      a?.lines
        .flat()
        .map(w => w.text)
        .join('')
        .trim(),
      'going'
    )
    assert.equal(
      b?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'next'
    )
    // (the chord is under the end of the word, and still the new section's too)
    assert.equal(a?.lines[0]?.[1]?.chord, 'G')
  })

  it('takes notes after a gap with no rest written as a pickup', () => {
    const score = melodyOf(null, [
      bar(
        [
          note('C', 4, { start: 0, duration: 2, syllables: ['hi'] }),
          note('D', 4, { start: 3, duration: 1, syllables: ['Come'] }),
        ],
        { section: 'A' }
      ),
      bar([note('C', 4, { duration: 4, syllables: ['now'] })], { section: 'B' }),
    ])
    const [a, b] = deriveSections(score)
    assert.equal(
      a?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'hi'
    )
    assert.equal(
      b?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'Come now'
    )
  })

  const lines = (score: ReturnType<typeof sheet>) =>
    deriveSections(score).flatMap(sec =>
      sec.lines.map(l =>
        l
          .map(w => w.text)
          .join('')
          .trim()
      )
    )

  it('keeps the words of four bars in a line, though each bar ends in a rest', () => {
    const bars = [1, 2, 3, 4].map(n =>
      measure(n, [`C4:1:a${n}`, `C4:1:b${n}`, 'r:2'], n === 1 ? { section: 'V' } : {})
    )
    assert.deepEqual(lines(sheet(...bars)), ['a1 b1 a2 b2 a3 b3 a4 b4'])
  })

  it('breaks a line that is more than about ten words, at the rest', () => {
    const bar = (n: number, p: string) =>
      measure(
        n,
        [...[1, 2, 3, 4, 5, 6, 7, 8].map(k => `C4:0.25:${p}${k}`), 'r:2'],
        n === 1 ? { section: 'V' } : {}
      )
    const [first, second] = lines(sheet(bar(1, 'x'), bar(2, 'y')))
    assert.equal(first, 'x1 x2 x3 x4 x5 x6 x7 x8')
    assert.equal(second, 'y1 y2 y3 y4 y5 y6 y7 y8')
  })

  it('does not break a line where the melody only breathes, if the line is short', () => {
    const score = sheet(
      measure(1, ['C4:0.5:a', 'C4:0.5:b', 'C4:0.5:c', 'r:1', 'C4:1:d', 'r:0.5'], { section: 'V' })
    )
    assert.deepEqual(lines(score), ['a b c d'])
  })

  it('ends a line at the end of a sentence and does not at a comma, when it is short', () => {
    const bars = [
      measure(1, ['C4:1:Sing,', 'C4:1:sing', 'r:2'], { section: 'V' }),
      measure(2, ['C4:1:to', 'C4:1:Him.', 'r:2']),
    ]
    assert.deepEqual(lines(sheet(...bars)), ['Sing, sing to Him.'])
  })

  it('ends a word whose syllable is held over the bar line in the section it began in', () => {
    // (Holding Nothing Back: the tied note has no word of its own, and does not finish the one before it)
    const score = sheet(
      measure(1, ['C4:4:go-'], { section: 'A' }),
      measure(2, ['C4:1', 'C4:1:ing', 'C4:2:now'], { section: 'B', chords: [[0, 'G']] })
    )
    assert.deepEqual(lines(score), ['going', 'now'])
    const [a] = deriveSections(score)
    // (the chord is said to be the next section's as well)
    assert.deepEqual(a?.lines, [
      [
        { chord: '', text: 'go' },
        { chord: 'G', text: 'ing ', shared: 1 },
      ],
    ])
  })

  it('stops the end of a word at the next word, in the measure the box starts in', () => {
    const score = sheet(
      measure(1, ['C4:4:go-'], { section: 'A' }),
      measure(2, ['C4:1:ing', 'C4:3:now'], { section: 'B' })
    )
    assert.deepEqual(lines(score), ['going', 'now'])
  })

  it('has no end of a word where the measure the box starts in has no notes', () => {
    const score = sheet(
      measure(1, ['C4:4:go-'], { section: 'A' }),
      measure(2, ['r:4'], { section: 'B' })
    )
    assert.deepEqual(lines(score), ['go'])
  })

  it('takes the bracket that closes a verse number off the first word, and keeps a bracketed word', () => {
    const verse = (word: string) =>
      sheet(measure(1, [`C4:2:${word}`, 'C4:2:Father'], { section: 'V' }))
    assert.deepEqual(lines(verse('The)')), ['The Father'])
    assert.deepEqual(lines(verse('(ooh)')), ['(ooh) Father'])
  })

  it('takes it off a later word too, where the bracket is round all of the pickup, and keeps a bracketed phrase', () => {
    const verse = (you: string, are: string) =>
      sheet(measure(1, [`C4:1:${you}`, `C4:1:${are}`, 'C4:2:near'], { section: 'V' }))
    assert.deepEqual(lines(verse('You', 'are)')), ['You are near'])
    assert.deepEqual(lines(verse('(You', 'are)')), ['(You are) near'])
  })

  it('takes off brackets that close in the middle of a word', () => {
    const verse = (first: string) =>
      sheet(measure(1, [`C4:1:${first}`, 'C4:1:ri)-', 'C4:2:ver'], { section: 'V' }))
    assert.deepEqual(lines(verse('(over')), ['over river'])
    assert.deepEqual(lines(verse('over')), ['over river'])
  })

  it('has lines of eight bars, and breaks one of more', () => {
    const bars = (count: number) =>
      sheet(
        ...Array.from({ length: count }, (_, i) =>
          measure(i + 1, [`C4:1:w${i}`, 'r:3'], i === 0 ? { section: 'V' } : {})
        )
      )
    assert.equal(lines(bars(8)).length >= 1, true)
    assert.equal(lines(bars(10)).length >= 2, true)
  })

  it('finishes a word begun in a pickup in the section the pickup leads into', () => {
    const score = melodyOf(null, [
      bar([rest({ duration: 1 }), note('C', 4, { start: 1, duration: 3, syllables: ['de-'] })]),
      bar([note('C', 4, { duration: 4, syllables: ['clares'] })], { section: 'V' }),
    ])
    assert.deepEqual(lines(score), ['declares'])
  })
})

describe('deriveSections, for drawing', () => {
  const ending = (label: string) => ({ label, start: true, stop: true, closed: false })
  const sung = (syllables: string[], over: Parameters<typeof bar>[1] = {}) =>
    bar([note('C', 4, { duration: 4, syllables })], over)
  const words = (sections: ReturnType<typeof deriveSections>) =>
    sections.map(s => [
      s.box,
      s.row,
      s.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
    ])
  const chord = (text: string) => [{ start: 0, text }]

  it('keeps the chords after the last word, four bars to a line, which a chart made to compare leaves out', () => {
    const score = melodyOf(null, [
      sung(['Hi.'], { section: 'Verse', chords: chord('C') }),
      ...['D', 'E', 'F', 'G', 'A'].map(text =>
        bar([rest({ duration: 4 })], { chords: chord(text) })
      ),
    ])
    assert.deepEqual(deriveSections(score, { forDrawing: [{ box: 0, row: 0 }] })[0]?.after, [
      ['D', 'E', 'F', 'G'],
      ['A'],
    ])
    assert.equal(deriveSections(score)[0]?.after, undefined)
  })

  it('breaks the chords of a section with no words into lines', () => {
    const score = melodyOf(
      null,
      ['C', 'D', 'E', 'F', 'G'].map((text, i) =>
        bar([rest({ duration: 4 })], { chords: chord(text), section: i ? null : 'Intro' })
      )
    )
    const chords = (options = {}) =>
      deriveSections(score, options)[0]?.lines.map(line => line.map(w => w.chord).join(' '))
    assert.deepEqual(chords({ forDrawing: [{ box: 0, row: 0 }] }), ['C D E F', 'G'])
    assert.deepEqual(chords(), ['C D E F G'])
  })

  it('sings words written once in every row, two bars of them or more', () => {
    const verse = (...tail: string[]) =>
      melodyOf(null, [
        sung(['one', 'two'], { section: 'Verse' }),
        ...tail.map(word => sung([word, ''])),
      ])
    const forDrawing = [
      { box: 0, row: 0 },
      { box: 0, row: 1 },
    ]
    assert.deepEqual(words(deriveSections(verse('we', 'sing'), { forDrawing })), [
      [0, 0, 'one we sing'],
      [0, 1, 'two we sing'],
    ])
    // (a bar alone is a word the second verse leaves out)
    assert.deepEqual(words(deriveSections(verse('oh'), { forDrawing })), [
      [0, 0, 'one oh'],
      [0, 1, 'two'],
    ])
    assert.deepEqual(words(deriveSections(verse('we', 'sing'))), [
      [0, 0, 'one we sing'],
      [0, 1, 'two'],
    ])
  })

  it('reads a box named for two sections, with one row of words, once for each time it is played', () => {
    // (Majesty's CHORUS 1 & 2 and Waiting Here For You's: each chorus has its own ending)
    const score = melodyOf(null, [
      sung(['all'], { section: 'CHORUS 1 & 2', repeatStart: true }),
      sung(['first'], { ending: ending('1'), barline: 'repeat-end' }),
      sung(['second'], { ending: ending('2') }),
      sung(['after']),
      sung(['bridge'], { section: 'BRIDGE' }),
    ])
    const forDrawing = [
      { box: 0, row: 0 },
      { box: 0, row: 1 },
    ]
    assert.deepEqual(words(deriveSections(score, { forDrawing })), [
      [0, 0, 'all first'],
      [0, 1, 'all second after'],
    ])
  })

  it('has the pickup into such a box each time it is played', () => {
    const score = melodyOf(null, [
      measure(1, ['C4:1:verse', 'r:2', 'C4:1:oh'], { section: 'VERSE' }),
      sung(['all'], { section: 'CHORUS 1 & 2', repeatStart: true }),
      sung(['first'], { ending: ending('1'), barline: 'repeat-end' }),
      sung(['second'], { ending: ending('2') }),
    ])
    const forDrawing = [
      { box: 1, row: 0 },
      { box: 1, row: 1 },
    ]
    assert.deepEqual(words(deriveSections(score, { forDrawing })), [
      [1, 0, 'oh all first'],
      [1, 1, 'oh all second'],
    ])
  })

  describe('of a box with endings', () => {
    const both = [
      { box: 0, row: 0 },
      { box: 0, row: 1 },
    ]
    const verse = (...more: ReturnType<typeof bar>[]) =>
      melodyOf(null, [
        sung(['lamp', 'moon'], { section: 'VERSE 1 & 2', repeatStart: true }),
        sung(['one', ''], { ending: ending('1'), barline: 'repeat-end' }),
        sung(['', 'two'], { ending: ending('2') }),
        ...more,
      ])

    it('has the bars after the endings in the row that comes to them, and not in the one that goes back', () => {
      // (What A Beautiful Name's Chorus 1 & 2: the last line is sung again after the 2nd ending)
      assert.deepEqual(words(deriveSections(verse(sung(['again'])), { forDrawing: both })), [
        [0, 0, 'lamp one'],
        [0, 1, 'moon two again'],
      ])
      // (asked for by itself, the first row still has them: they would be in neither)
      const first = deriveSections(verse(sung(['again'])), { forDrawing: [{ box: 0, row: 0 }] })
      assert.deepEqual(words(first), [[0, 0, 'lamp one again']])
    })

    it('has a second repeat of the box in every row', () => {
      // (Here For You's Bridge)
      const score = verse(
        sung(['stone', 'leaf'], { repeatStart: true }),
        sung(['left'], { ending: ending('1'), barline: 'repeat-end' }),
        sung(['right'], { ending: ending('2') })
      )
      assert.deepEqual(words(deriveSections(score, { forDrawing: both })), [
        [0, 0, 'lamp one stone left'],
        [0, 1, 'moon two leaf right'],
      ])
    })

    it('counts neither silence nor bars for an ending the row does not play', () => {
      // (What A Beautiful Name's Chorus 2: a word that began before the endings was cut in two at the 2nd)
      const quarters = (number: number, text: string, over = {}) =>
        measure(
          number,
          text.split(' ').map(word => `C4:1:${word}`),
          over
        )
      const silent = (stop: boolean) =>
        bar([rest({ duration: 4 })], {
          ending: { ...ending('1'), start: false, stop },
          ...(stop ? { barline: 'repeat-end' as const } : {}),
        })
      const score = melodyOf(null, [
        quarters(1, 'Over the hills we', { section: 'CHORUS 1 & 2', repeatStart: true }),
        quarters(2, 'go to find the'),
        quarters(3, 'way by the ri'),
        sung(['ver.'], { ending: { ...ending('1'), stop: false } }),
        silent(false),
        silent(true),
        quarters(7, 'ver. Hear the bells', { ending: ending('2') }),
      ])
      const second = deriveSections(score, { forDrawing: both })[1]
      const lines = second?.lines.map(line => line.map(w => w.text.trim()).join(' '))
      assert.equal(
        lines?.some(line => line.endsWith(' ri')),
        false,
        lines?.join(' / ')
      )
    })

    it('has the words of an ending nobody sings in the section they lead into, after a rest of half a beat', () => {
      const into = (forDrawing: { box: number; row: number }[], lastRowLastPass = false) =>
        words(
          deriveSections(
            melodyOf(null, [
              sung(['lamp'], { section: 'BRIDGE', repeatStart: true }),
              sung(['one'], { ending: ending('1'), barline: 'repeat-end' }),
              measure(4, ['C4:2:two', 'r:0.5', 'C4:1.5:Hear'], { ending: ending('2') }),
              sung(['bells'], { section: 'ENDING' }),
            ]),
            { forDrawing, lastRowLastPass }
          )
        ).at(-1)?.[2]
      const once = [both[0] as { box: number; row: number }, { box: 1, row: 0 }]
      assert.equal(into(once), 'Hear bells')
      // (the one row read with the last ending sings it)
      assert.equal(into(once, true), 'bells')
      // (a row that sings the ending has them)
      assert.equal(into([...both, { box: 1, row: 0 }]), 'bells')
    })
  })

  describe('a word that ends in the first bar of the next box', () => {
    const box = (row: number, index = 0) => ({ box: index, row })
    const next = (...first: string[]) =>
      measure(9, [...first.map(word => `C4:1:${word}`), 'C4:2:on'], { section: 'CHORUS' })

    it('is ended by the row that began it, and no other', () => {
      // (Holy And Anointed One: the 2nd verse goes on into the chorus, and the first does not. The chorus has one row, its own)
      const score = melodyOf(null, [
        sung(['lamp', 'moon'], { section: 'VERSE', repeatStart: true }),
        sung(['one', ''], { ending: ending('1'), barline: 'repeat-end' }),
        sung(['', 'riv-'], { ending: ending('2') }),
        next('er', 'runs'),
      ])
      const expected = ['lamp one', 'moon riv er', 'runs on']
      const parts = [box(0), box(1), box(0, 1)]
      const read = (options = {}) => words(deriveSections(score, options)).map(([, , text]) => text)
      assert.deepEqual(read({ forDrawing: parts }), expected)
      assert.deepEqual(read(), expected)
    })

    it('is ended by a box’s last row where that is read with the last ending', () => {
      const score = melodyOf(null, [
        sung(['lamp'], { section: 'VERSE', repeatStart: true }),
        sung(['one'], { ending: ending('1'), barline: 'repeat-end' }),
        sung(['riv-'], { ending: ending('2') }),
        next('er', 'runs'),
      ])
      const options = { lastRowLastPass: true, forDrawing: [box(0), box(0, 1)] }
      const read = words(deriveSections(score, options))
      assert.deepEqual(
        read.map(([, , text]) => text),
        ['lamp riv er', 'runs on']
      )
    })

    it('is the next section’s, with the words before it, where the ending it begins in is sung by nobody', () => {
      // (There Is No Striving: the 2nd ending of its INTRO leads into the verse, with no rest before it)
      const intro = [
        bar([rest({ duration: 4 })], { section: 'INTRO', repeatStart: true, chords: chord('C') }),
        bar([rest({ duration: 4 })], { ending: ending('1'), barline: 'repeat-end' }),
        measure(3, ['C4:2:Clear', 'C4:2:riv-'], { ending: ending('2') }),
      ]
      const read = (options = {}) =>
        words(deriveSections(melodyOf(null, [...intro, next('er', 'runs')]), options))
      assert.deepEqual(read({ forDrawing: [box(0), box(0, 1)] }), [
        [0, 0, ''],
        [1, 0, 'Clear riv er runs on'],
      ])
      // (a word that is finished there does not lead on)
      intro[2] = measure(3, ['C4:2:Clear', 'C4:2:river'], { ending: ending('2') })
      assert.deepEqual(
        words(
          deriveSections(melodyOf(null, [...intro, next('and', 'runs')]), {
            forDrawing: [box(0), box(0, 1)],
          })
        ).at(-1),
        [1, 0, 'and runs on']
      )
    })
  })

  describe('a coda in the box of another section', () => {
    const direction = (kind: ScoreDirection['kind'], al: ScoreDirection['al'] = null) => ({
      directions: [{ kind, al }],
    })
    /** A chorus that is left for the coda after "riv-", a verse, and the coda in the verse's box */
    const song = (left: string, coda: string[], jumps = true) =>
      melodyOf(null, [
        measure(1, ['C4:2:Clear', `C4:2:${left}`], {
          section: 'CHORUS',
          directions: [{ kind: 'segno' }, ...(jumps ? [{ kind: 'to-coda' as const }] : [])],
        }),
        measure(2, ['C4:1:er', 'C4:1:runs', 'C4:2:on']),
        measure(3, ['C4:4:Lamp'], {
          section: 'VERSE',
          ...(jumps ? direction('da-segno', 'coda') : {}),
        }),
        measure(4, coda, { ...(jumps ? direction('coda') : {}), chords: [[0, 'F']] }),
      ])
    const verse = (score: ReturnType<typeof song>) => deriveSections(score)[1]?.lines.flat()
    const textOf = (score: ReturnType<typeof song>) =>
      verse(score)
        ?.map(w => w.text.trim())
        .join(' ')

    it('does not say again what the section it leaves goes on with', () => {
      // (Holding Nothing Back: "'rything for me", after VERSE 2)
      assert.equal(textOf(song('riv-', ['C4:1:er', 'C4:1:runs', 'C4:2:on'])), 'Lamp')
      assert.equal(textOf(song('riv-', ['C4:1:er,', 'C4:1:Runs', 'C4:2:home'])), 'Lamp home')
    })

    it('keeps the chord on them', () => {
      const read = verse(song('riv-', ['C4:1:er', 'C4:1:runs', 'C4:2:home']))
      assert.deepEqual(read?.at(-1), { chord: 'F', text: 'home ' })
    })

    it('is not a segno, whose words are sung each time it is gone back to', () => {
      const score = melodyOf(null, [
        measure(1, ['C4:2:er', 'C4:2:runs'], { section: 'CHORUS', ...direction('segno') }),
        measure(2, ['C4:4:riv-'], { section: 'VERSE', ...direction('da-segno') }),
        measure(3, ['C4:2:er', 'C4:2:runs']),
      ])
      const read = deriveSections(score).map(({ lines: [line] }) => line?.[0]?.text)
      assert.deepEqual(read, ['er ', 'riv'])
    })

    it('does not say again a whole phrase, where the jump cuts no word', () => {
      const same = ['C4:1:er', 'C4:1:runs', 'C4:2:on']
      assert.equal(textOf(song('river', same)), 'Lamp')
      // (nor over more than one bar)
      const long = (last: string) =>
        melodyOf(null, [
          measure(1, ['C4:4:Clear'], {
            section: 'CHORUS',
            directions: [{ kind: 'segno' }, { kind: 'to-coda' }],
          }),
          measure(2, ['C4:4:as']),
          measure(3, ['C4:4:day']),
          measure(4, ['C4:4:Lamp'], { section: 'VERSE', ...direction('da-segno', 'coda') }),
          measure(5, ['C4:4:as'], { ...direction('coda'), chords: [[0, 'F']] }),
          measure(6, [`C4:4:${last}`], { chords: [[0, 'G']] }),
        ])
      assert.equal(textOf(long('day')), 'Lamp')
      // (a line that goes on over the bar line, and ends another way)
      assert.equal(textOf(long('night')), 'Lamp as night')
    })

    it('has the start of a line that ends another way, and drops it where a rest or a comma ends it', () => {
      assert.equal(
        textOf(song('river', ['C4:1:er', 'C4:1:runs', 'C4:2:home'])),
        'Lamp er runs home'
      )
      assert.equal(textOf(song('river', ['C4:1:er', 'C4:1:runs,', 'C4:2:home'])), 'Lamp home')
      assert.equal(textOf(song('river', ['C4:1:er', 'r:1', 'C4:2:home'])), 'Lamp home')
      assert.equal(textOf(song('river', ['C4:1:er', 'C4:1:run-', 'C4:2:ning'])), 'Lamp er run ning')
    })

    it('has all its words where they are others, or there is none', () => {
      const same = ['C4:1:er', 'C4:1:runs', 'C4:2:on']
      assert.equal(textOf(song('riv-', ['C4:1:al', 'C4:3:song'])), 'Lamp al song')
      assert.equal(textOf(song('riv-', ['C4:1:er-', 'C4:3:song'])), 'Lamp er song')
      assert.equal(textOf(song('riv-', same, false)), 'Lamp er runs on')
    })
  })

  it('does not lead into a coda with what is before it on the sheet, which goes back', () => {
    // (Who You Say I Am: "I am", to its chorus's "chosen", is printed before the coda)
    const score = melodyOf(null, [
      measure(1, ['C4:4:chosen'], {
        section: 'CHORUS',
        directions: [{ kind: 'segno' }, { kind: 'to-coda' }],
      }),
      measure(2, ['C4:1:ooh', 'r:2', 'C4:1:I'], {
        section: 'INSTRUMENTAL',
        directions: [{ kind: 'da-segno', al: 'coda' }],
      }),
      measure(3, ['C4:4:Yes'], { section: 'ENDING', directions: [{ kind: 'coda' }] }),
    ])
    const read = deriveSections(score).map(({ lines }) =>
      lines
        .flat()
        .map(({ text }) => text.trim())
        .join(' ')
    )
    assert.deepEqual(read, ['chosen', 'ooh I', 'Yes'])
  })

  describe('the chords of a coda that says a line again', () => {
    /** A chorus left for the coda after "my", which goes on to "King" with `there`, and the coda after a bridge: "King" with `coda` */
    const song = (there: string[], coda: string[], end = 'C4:4:King') => {
      const on = (chords: string[]) => ({
        chords: chords.map((chord, i): [number, string] => [i, chord]),
      })
      return melodyOf(null, [
        measure(1, ['C4:4:my'], {
          section: 'CHORUS',
          directions: [{ kind: 'segno' }, { kind: 'to-coda' }],
        }),
        measure(2, ['C4:4:King'], on(there)),
        measure(3, ['C4:4:ooh'], {
          section: 'BRIDGE',
          directions: [{ kind: 'da-segno', al: 'coda' }],
        }),
        measure(4, [end], { directions: [{ kind: 'coda' }], ...on(coda) }),
      ])
    }
    const read = (score: ReturnType<typeof song>) =>
      deriveSections(score, { forDrawing: [0, 1, 2].map(box => ({ box, row: 0 })) }).map(
        ({ name, lines, after }) => [
          name,
          lines
            .flat()
            .map(({ chord, text }) => `${chord ? `[${chord}]` : ''}${text}`)
            .join('')
            .trim(),
          ...(after ?? []),
        ]
      )

    it('are the chorus’s where they are the same, and the bridge has neither', () => {
      const wanted = [
        ['CHORUS', 'my [F]King'],
        ['BRIDGE', 'ooh'],
      ]
      assert.deepEqual(read(song(['F'], ['F'])), wanted)
      // (or the coda ends before the chorus does, or nobody plays)
      assert.deepEqual(read(song(['F', 'G'], ['F'])).at(-1), ['BRIDGE', 'ooh'])
      assert.deepEqual(read(song(['F'], ['N.C.', 'F'])), wanted)
    })

    it('are left out as far as it says the line again, where it goes on to a word or two of its own', () => {
      const line = (from: number, chords: string[]) =>
        ['great', 'King,'].map((word, i) =>
          measure(from + i, [`C4:4:${word}`], { chords: [[0, chords[i] as string]] })
        )
      const score = melodyOf(null, [
        measure(1, ['C4:4:my'], {
          section: 'CHORUS',
          directions: [{ kind: 'segno' }, { kind: 'to-coda' }],
        }),
        ...line(2, ['F', 'G']),
        measure(4, ['C4:4:ooh'], {
          section: 'BRIDGE',
          directions: [{ kind: 'da-segno', al: 'coda' }],
        }),
        ...line(5, ['F', 'G']).map((bar, i) =>
          i
            ? bar
            : { ...bar, directions: [{ kind: 'coda' as const, al: null, time: null, text: '' }] }
        ),
        measure(7, ['C4:4:yes'], { chords: [[0, 'C']] }),
      ])
      assert.deepEqual(read(score).at(-1), ['BRIDGE', 'ooh [C]yes'])
    })

    it('are a CODA with its words where they are others', () => {
      assert.deepEqual(read(song(['F'], ['C'])), [
        ['CHORUS', 'my [F]King'],
        ['BRIDGE', 'ooh'],
        ['CODA', '[C]King'],
      ])
      // (or on their own, where it has no words)
      assert.deepEqual(read(song(['F'], ['C'], 'r:4')).at(-1), ['CODA', '[C]'])
    })
  })

  describe('a verse that the coda finishes', () => {
    /** Two verses that are left for the coda after "the": the 1st goes on, the 2nd has no words there. The coda is in the box of an interlude */
    const both = (...syllables: string[]) => [note('C', 4, { duration: 4, syllables })]
    const song = (end: string[], goesOn = ['veil'], section?: string, tag = true) =>
      melodyOf(null, [
        bar(both('hide', 'stand'), {
          section: 'VERSE 1 & 2',
          directions: ['segno', 'to-coda'].map(
            kind => ({ kind, al: null, time: null, text: '' }) as ScoreDirection
          ),
        }),
        bar(both(...goesOn)),
        measure(3, ['C4:4:ooh'], {
          section: 'INTERLUDE',
          directions: [{ kind: 'da-segno', al: 'coda' }],
        }),
        measure(4, end, {
          ...(section ? { section } : {}),
          directions: [{ kind: 'coda' }],
          chords: [[0, 'F']],
        }),
        ...(tag ? [measure(5, ['C4:4:Now'], { section: 'TAG' })] : []),
      ])
    const parts = [
      { box: 0, row: 0 },
      { box: 0, row: 1 },
      { box: 1, row: 0 },
      { box: 2, row: 0 },
    ]
    const read = (score: ReturnType<typeof song>) =>
      deriveSections(score, { forDrawing: parts }).map(({ lines }) =>
        lines
          .flat()
          .map(({ text }) => text)
          .join('')
          .trim()
      )

    it('has its words, and neither the other verse’s nor the interlude has them', () => {
      // (Cornerstone's third verse: "before the throne", where the second has "the veil")
      assert.deepEqual(read(song(['C4:4:throne.'])), ['hide veil', 'stand throne.', 'ooh', 'Now'])
    })

    it('leaves the pickup in it to the next section', () => {
      assert.deepEqual(read(song(['C4:1:throne.', 'r:2', 'C4:1:And'])), [
        'hide veil',
        'stand throne.',
        'ooh',
        'And Now',
      ])
    })

    it('has them where the coda is the end of the sheet, but not where it has a box of its own', () => {
      const score = song(['C4:4:throne.'], ['veil'], undefined, false)
      assert.deepEqual(read(score), ['hide veil', 'stand throne.', 'ooh'])
      assert.equal(read(song(['C4:4:throne.'], ['veil'], 'ENDING')).at(-1), 'throne.')
    })

    it('is not one that has words of its own there', () => {
      assert.deepEqual(read(song(['C4:4:throne.'], ['veil', 'fall']))[1], 'stand fall')
    })
  })

  it('does not finish a word that goes back into the repeat with one after the endings', () => {
    // (Cornerstone's INTERLUDE is in its chorus's 1st ending: "Christ a-", to "lone", and after the endings the chorus's last "all")
    const ending = (label: string) => ({ label, start: true, stop: true, closed: false })
    const score = melodyOf(null, [
      measure(1, ['C4:2:lone', 'C4:2:Lord'], { section: 'CHORUS', repeatStart: true }),
      measure(2, ['C4:4:ooh'], { section: 'INTERLUDE', ending: ending('1') }),
      measure(3, ['C4:2:Christ', 'C4:2:a-'], { ending: ending('1'), barline: 'repeat-end' }),
      measure(4, ['C4:4:of'], { ending: ending('2') }),
      measure(5, ['C4:4:all'], { chords: [[0, 'F']] }),
    ])
    const interlude = deriveSections(score, {
      forDrawing: [
        { box: 0, row: 0 },
        { box: 1, row: 0 },
      ],
    }).at(-1)
    assert.deepEqual(
      interlude?.lines.flat().map(({ text }) => text),
      ['ooh ', 'Christ ', 'a']
    )
    assert.deepEqual(interlude?.after, [['F']])
  })

  it('has the 2nd ending in the second verse, where the 1st is marked over its first bar only', () => {
    // (Forever (We Sing Hallelujah): the bracket is left open, and an instrumental is between it and the repeat sign)
    const both = (...syllables: string[]) => [note('C', 4, { duration: 4, syllables })]
    const song = (closed: boolean) =>
      melodyOf(null, [
        bar(both('ev’ry', 'for'), { section: 'VERSE', repeatStart: true }),
        bar(both('curse'), { ending: { label: '1', start: true, stop: true, closed } }),
        bar([rest({ duration: 4 })], { section: 'INSTRUMENTAL', chords: chord('C') }),
        bar([rest({ duration: 4 })], { barline: 'repeat-end' }),
        bar(both('ever'), { ending: { label: '2', start: true, stop: true, closed: false } }),
      ])
    const second = (score: ReturnType<typeof song>) =>
      deriveSections(score)[1]
        ?.lines.flat()
        .map(({ text }) => text.trim())
        .join(' ')
    assert.equal(second(song(false)), 'for ever')
    // (a bracket that is closed ends there)
    assert.equal(second(song(true)), 'for curse')
  })

  it('makes only the parts asked for', () => {
    const score = melodyOf(null, [
      bar([rest({ duration: 4 })], { section: 'Intro', chords: chord('C') }),
      sung(['one', 'two'], { section: 'Verse' }),
    ])
    assert.deepEqual(words(deriveSections(score, { forDrawing: [{ box: 1, row: 1 }] })), [
      [1, 1, 'two'],
    ])
    // (none for a row the sheet has no words in)
    assert.deepEqual(deriveSections(score, { forDrawing: [{ box: 1, row: 4 }] }), [])
  })
})
