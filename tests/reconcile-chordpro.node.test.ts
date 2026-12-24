import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type DerivedSection, toChordPro } from '../src/js/derive-chordpro.ts'
import { reconcileChordPro } from '../src/js/reconcile-chordpro.ts'

/** A section of words as the generator writes them: a word's syllables end with a space on the last */
const section = (name: string, lines: string[][], verse = 0): DerivedSection => ({
  name,
  verse,
  box: 0,
  row: 0,
  lyrical: true,
  lines: lines.map(line =>
    line.map(piece => {
      const [chord, text] = piece.includes('|') ? piece.split('|') : ['', piece]
      return { chord: chord as string, text: text as string }
    })
  ),
})

const CHART = [
  '{comment: Verse 1}',
  'Holy is the Lord God almighty',
  'Who was and is and is to come',
  '',
  '{comment: Chorus}',
  'Our God is faithful forever',
  'Every knee will bow',
].join('\n')

const textOf = (sections: DerivedSection[]) => toChordPro(sections)

describe('reconcileChordPro', () => {
  it('takes the ChordPro’s line ends, over where the generator ended its lines', () => {
    const made = section('VERSE 1', [
      [
        'Holy ',
        'is ',
        'the ',
        'Lord ',
        'God ',
        'almighty ',
        'Who ',
        'was ',
        'and ',
        'is ',
        'and ',
        'is ',
        'to ',
        'come ',
      ],
    ])
    const [verse] = reconcileChordPro([made], CHART)
    assert.deepEqual(
      verse?.lines.map(line => line.map(w => w.text.trim()).join(' ')),
      ['Holy is the Lord God almighty', 'Who was and is and is to come']
    )
  })

  it('keeps the sheet’s name for a section, and says what the ChordPro calls it', () => {
    const made = section('VERSE', [['Holy ', 'is ', 'the ', 'Lord ', 'God ', 'almighty ']], 1)
    const [verse] = reconcileChordPro([made], CHART)
    assert.equal(verse?.name, 'VERSE')
    assert.equal(verse?.verse, 1)
    assert.equal(verse?.chartLabel, 'Verse 1')
  })

  it('says so where the words are not the ChordPro’s', () => {
    const made = section('BRIDGE', [['Nothing ', 'like ', 'any ', 'of ', 'these ', 'words ']])
    const [bridge] = reconcileChordPro([made], CHART)
    assert.equal(bridge?.name, 'BRIDGE')
    assert.equal(bridge?.chartLabel, null)
  })

  it('joins a word the sheet prints in two pieces, where the ChordPro has it whole', () => {
    const made = section('CHORUS', [['Our ', 'God ', 'is ', 'faith ', 'ful ', 'forever ']])
    const [chorus] = reconcileChordPro([made], CHART)
    assert.equal(
      textOf([chorus as DerivedSection])
        .split('\n')[1]
        ?.replace(/\s+/g, ' '),
      'Our God is faithful forever'
    )
  })

  it('does not join two words that are both the ChordPro’s', () => {
    const made = section('CHORUS', [['Our ', 'God ', 'is ', 'will ', 'bow ']])
    const [chorus] = reconcileChordPro([made], CHART)
    assert.match(textOf([chorus as DerivedSection]), /is will bow/)
  })

  it('does not join across the end of a line', () => {
    const made = section('CHORUS', [
      ['Our ', 'God ', 'is ', 'faith '],
      ['ful ', 'forever '],
    ])
    const [chorus] = reconcileChordPro([made], CHART)
    assert.match(textOf([chorus as DerivedSection]), /faith/)
    assert.doesNotMatch(textOf([chorus as DerivedSection]), /faithful/)
  })

  it('keeps the chords of the pieces of a joined word', () => {
    const made = section('CHORUS', [['Our ', 'God ', 'is ', 'G|faith', 'C|ful ', 'forever ']])
    const [chorus] = reconcileChordPro([made], CHART)
    assert.match(textOf([chorus as DerivedSection]), /\[G\]faith\[C\]ful/)
  })

  it('spells a word as the ChordPro does where the sheet leaves letters out, and keeps the sheet’s punctuation', () => {
    const chart = '{comment: Verse}\nEvery knee will bow\nHeaven is here'
    const made = section('VERSE', [
      ["Ev'ry ", 'knee, ', 'will ', 'bow ', "Heav'n ", 'is ', 'here '],
    ])
    const [verse] = reconcileChordPro([made], chart)
    const words = verse?.lines.flat().map(w => w.text.trim())
    assert.deepEqual(words, ['Every', 'knee,', 'will', 'bow', 'Heaven', 'is', 'here'])
  })

  it('takes the ChordPro’s word where the two differ by a letter or two', () => {
    const chart = '{comment: Verse}\nWe will receive the crown today'
    const made = section('VERSE', [['We ', 'will ', 'recieve ', 'the ', 'crown ', 'today ']])
    const [verse] = reconcileChordPro([made], chart)
    assert.equal(
      verse?.lines
        .flat()
        .map(w => w.text.trim())
        .join(' '),
      'We will receive the crown today'
    )
  })

  it('leaves a word that differs by more than that', () => {
    const chart = '{comment: Verse}\nWe will receive the crown today'
    const made = section('VERSE', [['We ', 'will ', 'obtain ', 'the ', 'crown ', 'today ']])
    const [verse] = reconcileChordPro([made], chart)
    assert.match(textOf([verse as DerivedSection]), /obtain/)
  })

  it('does not take a short word from the ChordPro, or one that differs in length by more than two', () => {
    const chart = '{comment: Verse}\nWe will go to the crown today'
    const made = section('VERSE', [['We ', 'will ', 'so ', 'to ', 'the ', 'crown ', 'today ']])
    const [verse] = reconcileChordPro([made], chart)
    assert.match(textOf([verse as DerivedSection]), /so to/)
  })

  it('lets a pair of words that the ChordPro always ends a line at decide, and one it never does', () => {
    const chart =
      '{comment: Verse}\nHoly is the Lord\nGod almighty is He\nWho was and is\nAnd is to come'
    const made = section('VERSE', [
      [
        'Holy ',
        'is ',
        'the ',
        'Lord ',
        'God ',
        'almighty ',
        'is ',
        'He ',
        'Who ',
        'was ',
        'and ',
        'is ',
        'And ',
        'is ',
        'to ',
        'come ',
      ],
    ])
    const [verse] = reconcileChordPro([made], chart)
    assert.equal(verse?.lines.length, 4)
  })

  it('keeps the generator’s lines where the ChordPro has none of these words', () => {
    const made = section('BRIDGE', [
      ['Nothing ', 'like ', 'any ', 'of '],
      ['these ', 'words '],
    ])
    const [bridge] = reconcileChordPro([made], CHART)
    assert.equal(bridge?.lines.length, 2)
  })

  describe('a new sentence, in words the ChordPro has nowhere', () => {
    const linesOf = (words: string) => {
      const made = section('BRIDGE', [words.split(' ').map(word => `${word} `)])
      const [bridge] = reconcileChordPro([made], CHART)
      return bridge?.lines.map(line =>
        line
          .map(w => w.text)
          .join('')
          .trim()
      )
    }

    it('is a new line', () => {
      assert.deepEqual(linesOf('We are here. So come now! And “sing.” Then rest'), [
        'We are here.',
        'So come now!',
        'And “sing.”',
        'Then rest',
      ])
    })

    it('is not one without the stop, or without the capital', () => {
      assert.deepEqual(linesOf('We are here, So come. now'), ['We are here, So come. now'])
    })

    it('is not one for a word sung again and again', () => {
      assert.deepEqual(linesOf('Hey. Hey. Hey. We are here'), ['Hey. Hey. Hey.', 'We are here'])
    })

    it('leaves the lines of words that the ChordPro has as it has them', () => {
      const [first, ...others] = linesOf('Holy is the Lord. God almighty') ?? []
      assert.equal(first, 'Holy is the Lord. God almighty')
      assert.deepEqual(others, [])
    })
  })

  it('leaves a section that is only chords as it was made', () => {
    const chords: DerivedSection = {
      name: 'INTRO',
      verse: 0,
      box: 0,
      row: 0,
      lyrical: false,
      lines: [[{ chord: 'G', text: '' }]],
    }
    assert.deepEqual(reconcileChordPro([chords], CHART), [chords])
  })

  it('ignores the ChordPro’s alternate lyrics, and its section with no words', () => {
    const chart =
      '{comment: Verse}\nHoly is the Lord\nAlt. lyrics: something else\n\n{comment: Empty}\n'
    const made = section('VERSE', [['Holy ', 'is ', 'the ', 'Lord ']])
    assert.equal(reconcileChordPro([made], chart)[0]?.chartLabel, 'Verse')
  })

  it('reads a ChordPro section with no label', () => {
    const made = section('VERSE', [['Holy ', 'is ', 'the ', 'Lord ']])
    assert.equal(reconcileChordPro([made], 'Holy is the Lord\n')[0]?.name, 'VERSE')
  })

  it('does not change what it is given, and gives the same twice', () => {
    const made = section('CHORUS', [['Our ', 'God ', 'is ', 'faith ', 'ful ', 'forever ']])
    const before = JSON.stringify(made)
    const once = reconcileChordPro([made], CHART)
    assert.equal(JSON.stringify(made), before)
    assert.deepEqual(reconcileChordPro([made], CHART), once)
  })

  it('takes the ChordPro’s word for one the sheet prints in pieces, and keeps the chords on them', () => {
    const chart = '{comment: Verse}\nWe will receive the crown today'
    const made = section('VERSE', [
      ['We ', 'will ', 'G|recie', 'C|ve ', 'the ', 'crown ', 'today '],
    ])
    const [verse] = reconcileChordPro([made], chart)
    assert.match(textOf([verse as DerivedSection]), /\[G\]receive \[C\]the/)
  })

  it('keeps a line that ends in a piece of a word, as the generator wrote it', () => {
    const made = section('CHORUS', [
      ['Our ', 'God ', 'is ', 'faith'],
      ['ful ', 'forever '],
    ])
    const [chorus] = reconcileChordPro([made], CHART)
    assert.equal(chorus?.lines.flat().length, 6)
  })

  describe('the opening words of a section, printed at the end of another', () => {
    const chart = [
      '{comment: Verse 1}',
      'In the morning light we rise',
      '',
      '{comment: Chorus}',
      'Praise the maker sing',
      '',
      '{comment: Verse 2}',
      'To the river we will run',
    ].join('\n')
    const verse = section('VERSE 1', [['In ', 'the ', 'morning ', 'light ', 'we ', 'rise ']], 1)
    const linesOf = (sections: DerivedSection[]) =>
      reconcileChordPro(sections, chart).map(({ lines }) =>
        lines.map(line =>
          line
            .map(({ chord, text }) => (chord ? `[${chord}]` : '') + text)
            .join('')
            .trim()
        )
      )

    it('are put at the start of the section they open', () => {
      const chorus = section('CHORUS', [
        ['Praise ', 'the ', 'maker ', 'sing '],
        ['To ', 'G|the '],
      ])
      const second = section('VERSE 2', [['river ', 'we ', 'will ', 'run ']], 2)
      assert.deepEqual(linesOf([verse, chorus, second]), [
        ['In the morning light we rise'],
        ['Praise the maker sing'],
        ['To [G]the river we will run'],
      ])
    })

    it('are left out where that section has them, unless a chord is on them', () => {
      const whole = section('VERSE 2', [['To ', 'the ', 'river ', 'we ', 'will ', 'run ']], 2)
      const chorus = (last: string) =>
        section('CHORUS', [
          ['Praise ', 'the ', 'maker ', 'sing '],
          ['To ', last],
        ])
      assert.deepEqual(linesOf([chorus('the '), whole])[0], ['Praise the maker sing'])
      assert.deepEqual(linesOf([chorus('G|the '), whole])[0], [
        'Praise the maker sing',
        'To [G]the',
      ])
    })

    it('are put there once where two sections end with them, and no chord is lost', () => {
      const chorus = (last: string) =>
        section('CHORUS', [
          ['Praise ', 'the ', 'maker ', 'sing '],
          ['To ', last],
        ])
      const second = section('VERSE 2', [['river ', 'we ', 'will ', 'run ']], 2)
      assert.deepEqual(linesOf([chorus('G|the '), chorus('the '), chorus('C|the '), second]), [
        ['Praise the maker sing'],
        ['Praise the maker sing'],
        ['Praise the maker sing', 'To [C]the'],
        ['To [G]the river we will run'],
      ])
    })

    it('stay where the ChordPro sings them there too', () => {
      const tagged = chart.replace('maker sing', 'maker sing\nTo the')
      const chorus = section('CHORUS', [
        ['Praise ', 'the ', 'maker ', 'sing '],
        ['To ', 'the '],
      ])
      const second = section('VERSE 2', [['river ', 'we ', 'will ', 'run ']], 2)
      assert.equal(reconcileChordPro([chorus, second], tagged)[0]?.lines.length, 2)
    })

    it('are taken where the section has them twice and the ChordPro once', () => {
      const tagged = chart.replace('maker sing', 'maker sing\nTo the')
      const chorus = section('CHORUS', [
        ['Praise ', 'the ', 'maker ', 'sing '],
        ['To ', 'the '],
        ['To ', 'the '],
      ])
      const second = section('VERSE 2', [['river ', 'we ', 'will ', 'run ']], 2)
      const made = reconcileChordPro([chorus, second], tagged)
      assert.equal(made[0]?.lines.flat().length, 6)
      assert.equal(made[1]?.lines.flat().length, 6)
    })

    it('are left out where the section they open has them, and the chord on them stays', () => {
      const second = section('VERSE 2', [['To ', 'the ', 'river ', 'we ', 'will ', 'run ']], 2)
      const chorus = (opening: string[], after?: string[][]) => ({
        ...section('CHORUS', [['Praise ', 'the ', 'maker ', 'sing '], opening]),
        ...(after ? { after } : {}),
      })
      const made = (opening: string[], after?: string[][]) => {
        const [first] = reconcileChordPro([chorus(opening, after), second], chart)
        return [first?.lines.length, first?.after]
      }
      assert.deepEqual(made(['To ', 'the ']), [1, undefined])
      assert.deepEqual(made(['G|To ', 'the ']), [1, [['G']]])
      assert.deepEqual(made(['G C|To ', 'the '], [['D', 'E'], ['F']]), [
        1,
        [['G', 'C', 'D', 'E'], ['F']],
      ])
      // (with more chords, or a full stop, they are a line of the song)
      assert.deepEqual(made(['G|To ', 'C|the ']), [2, undefined])
      assert.deepEqual(made(['G|To ', 'the. ']), [2, undefined])
    })

    it('are left out though the last of them is cut, where the section they open has the whole word', () => {
      const chorus = section('CHORUS', [
        ['Praise ', 'the ', 'maker ', 'sing '],
        ['G|To ', 'the ', 'ri '],
      ])
      const second = section('VERSE 2', [['To ', 'the ', 'river ', 'we ', 'will ', 'run ']], 2)
      const [first] = reconcileChordPro([chorus, second], chart)
      assert.equal(first?.lines.length, 1)
      assert.deepEqual(first?.after, [['G']])
      // (a section that has other words after them is not opened by them)
      const other = section('VERSE 2', [['valley ', 'we ', 'will ', 'run ']], 2)
      assert.equal(reconcileChordPro([chorus, other], chart)[0]?.lines.length, 2)
    })

    it('are not given to an ending that has them, though the chorus sings them twice', () => {
      const sung = [
        '{comment: Bridge}',
        'Over the hills we go to find the stars',
        '',
        '{comment: Chorus}',
        'What a morning it is what a morning it is',
        'The bells of the town',
        '',
        '{comment: Ending}',
        'What a morning it is',
        'The bells of the town',
      ].join('\n')
      const morning = ['What ', 'a ', 'morning ', 'it ', 'is ']
      const bells = ['the ', 'bells ', 'of ', 'the ', 'town ']
      const made = reconcileChordPro(
        [
          section('BRIDGE', [
            ['Over ', 'the ', 'hills ', 'we ', 'go ', 'to ', 'find ', 'the ', 'stars '],
            morning,
          ]),
          section('CHORUS', [[...morning, ...morning], bells]),
          section('ENDING', [[...morning, ...bells]]),
        ],
        sung
      )
      assert.deepEqual(
        made.map(({ chartLabel, lines }) => [chartLabel, lines.flat().length]),
        [
          ['Bridge', 9],
          ['Chorus', 15],
          ['Ending', 10],
        ]
      )
    })

    it('are taken from a section whose words are not the ChordPro’s', () => {
      const other = section('TAG', [
        ['Lanterns ', 'burning ', 'over ', 'water ', 'gently '],
        ['To ', 'the '],
      ])
      const second = section('VERSE 2', [['river ', 'we ', 'will ', 'run ']], 2)
      assert.deepEqual(linesOf([other, second]), [
        ['Lanterns burning over water gently'],
        ['To the river we will run'],
      ])
    })

    it('stay where they are when the section they would open goes on with other words', () => {
      const chorus = section('CHORUS', [
        ['Praise ', 'the ', 'maker ', 'sing '],
        ['To ', 'the '],
      ])
      const second = section('VERSE 2', [['valley ', 'we ', 'will ', 'run ']], 2)
      assert.equal(linesOf([chorus, second])[1]?.[0], 'Valley we will run')
      assert.deepEqual(linesOf([chorus, second])[0], ['Praise the maker sing', 'To the'])
    })

    it('are not taken from a section that ends with them, nor given twice to one that sings them again and again', () => {
      const echoed = [
        '{comment: Bridge 1}',
        'Ring the bell again (Ring the bell again)',
        'Ring the bell again (Ring the bell again)',
        '',
        '{comment: Bridge 2}',
        'Ring the bell again over the hills',
        '(REPEAT)',
        'Ring the bell again',
      ].join('\n')
      const ring = ['Ring ', 'the ', 'bell ', 'again ']
      const first = section('BRIDGE 1', [
        ['C|Ring ', ...ring.slice(1)],
        ring,
        ['F|Ring ', ...ring.slice(1)],
        ring,
      ])
      const second = section('BRIDGE 2', [[...ring, 'over ', 'the ', 'hills '], ring])
      const made = reconcileChordPro([first, second], echoed).map(({ lines }) =>
        lines.map(line => line.map(({ text }) => text.trim()).join(' '))
      )
      assert.equal(made[0]?.join(' ').match(/bell/g)?.length, 4)
      assert.equal(made[0]?.length, 2)
      assert.deepEqual(made[1], ['Ring the bell again over the hills', 'Ring the bell again'])
    })
  })

  it('joins a word cut in two though half of it is a word of the song', () => {
    const chart = '{comment: Verse}\nYour kingdom come\nThe king is here'
    const made = section('VERSE', [['Your ', 'king ', 'dom ', 'come ']])
    const [verse] = reconcileChordPro([made], chart)
    assert.match(textOf([verse as DerivedSection]), /Your kingdom come/)
  })

  it('takes no spelling from a word with a chord whose bracket is not closed', () => {
    const chart = '{comment: Verse}\nSing to the [Glantern [C]light now'
    const [verse] = reconcileChordPro(
      [section('VERSE', [['Sing ', 'to ', 'the ', 'lantern ', 'light ', 'now ']])],
      chart
    )
    assert.match(textOf([verse as DerivedSection]), /Sing to the lantern light now/)
  })

  it('takes the ChordPro’s capitals, and starts every line with one', () => {
    const made = section('CHORUS', [
      ['our ', 'god ', 'Is ', 'faithful ', 'forever ', 'every ', 'Knee ', 'will ', 'bow '],
    ])
    const other = section('BRIDGE', [['nothing ', 'Like ', 'these ']])
    const [chorus, bridge] = reconcileChordPro([made, other], CHART)
    const said = (from: DerivedSection | undefined) =>
      from?.lines.map(line => line.map(w => w.text.trim()).join(' '))
    assert.deepEqual(said(chorus), ['Our God is faithful forever', 'Every knee will bow'])
    assert.deepEqual(said(bridge), ['Nothing Like these'])
  })
})
