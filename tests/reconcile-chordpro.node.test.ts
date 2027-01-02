import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type DerivedSection, toChordPro } from '../src/js/chart/derive-chordpro.ts'
import { reconcileChordPro } from '../src/js/chart/reconcile-chordpro.ts'
import { markOf } from '../src/js/score/syllable-marks.ts'

/** A section of words as the generator writes them: a word's syllables end with a space on the last */
const section = (name: string, lines: string[][], verse = 0): DerivedSection => ({
  name,
  verse,
  box: 0,
  row: 0,
  bars: [],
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

  it('keeps the hyphens of a word that the ChordPro writes with them, and no others', () => {
    // (He Is Yahweh)
    const line = (chart: string, ...words: string[]) =>
      reconcileChordPro([section('VERSE', [words])], `{comment: Verse}\n${chart}`)[0]
        ?.lines.flat()
        .map(({ text }) => text)
        .join('')
        .trim()
    assert.equal(
      line(
        'The Three-in-One, He is holy',
        'The ',
        'Three',
        'in',
        'One, ',
        'He ',
        'is ',
        'ho',
        'ly '
      ),
      'The Three-in-One, He is holy'
    )
    // (one the sheet has on one note already has them)
    assert.equal(line('The Three-in-One', 'The ', 'Three-in-One '), 'The Three-in-One')
    // (where the hyphen is between chords, "ho - [G]ly", it is only a syllable's)
    assert.equal(line('He is ho - [G]ly', 'He ', 'is ', 'ho', 'ly '), 'He is holy')
  })

  it('joins one that is printed in three, but not words that the ChordPro has side by side', () => {
    // (Remain: "For ev er")
    const line = (chart: string, ...words: string[]) =>
      reconcileChordPro([section('VERSE', [words.map(word => `${word} `)])], chart)[0]
        ?.lines.flat()
        .map(({ text }) => text)
        .join('')
        .trim()
    assert.equal(
      line('{comment: Verse}\nForever You reign', 'For', 'ev', 'er', 'You', 'reign'),
      'Forever You reign'
    )
    assert.equal(line('{comment: Verse}\nA ble is able', 'A', 'ble', 'is'), 'A ble is')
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

  it('joins them over the end of a line too, which then ends after the word: the first piece was held long', () => {
    // (as SongSelect writes a word that is held: a hyphen with spaces round it, as many as it likes)
    for (const held of ['fin - ished', 'fin   -   ished', 'fin -- ished']) {
      const chart = `{comment: Verse}\nWith one breath it is ${held}\nStormed the gates`
      const made = section('VERSE', [
        ['With ', 'one ', 'breath, ', 'it ', 'is ', 'D|fin '],
        ['A|ished, ', 'stormed ', 'the ', 'gates '],
      ])
      const [verse] = reconcileChordPro([made], chart)
      assert.deepEqual(
        verse?.lines.map(line =>
          line
            .map(({ text }) => text)
            .join('')
            .trim()
        ),
        ['With one breath, it is finished,', 'Stormed the gates'],
        held
      )
      assert.match(textOf([verse as DerivedSection]), /\[D\]fin\[A\]ished/)
    }
  })

  it('leaves two words that are at the end of a line and the start of the next in the ChordPro', () => {
    const chart = '{comment: Verse}\nLift it up\nOn high upon the hill'
    const made = section('VERSE', [
      ['Lift ', 'it ', 'up '],
      ['on ', 'high ', 'upon ', 'the ', 'hill '],
    ])
    const [verse] = reconcileChordPro([made], chart)
    assert.deepEqual(
      verse?.lines.map(line =>
        line
          .map(({ text }) => text)
          .join('')
          .trim()
      ),
      ['Lift it up', 'On high upon the hill']
    )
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

  describe('a new sentence, in words that only another section of the ChordPro runs together', () => {
    // (Nothing Else: its chorus has "that You can do I just want You" on one line)
    const chart =
      '{comment: Chorus}\nMore than all that You can do I just want You to do and say\n\n{comment: Bridge}\nI just want You nothing else\nNothing else nothing else will do'
    const linesOf = (words: string) =>
      reconcileChordPro(
        [section('BRIDGE', [words.split(' ').map(word => `${word} `)])],
        chart
      )[0]?.lines.map(line =>
        line
          .map(({ text }) => text)
          .join('')
          .trim()
      )

    it('is a new line, and a sentence that goes on in the line has no capital', () => {
      assert.deepEqual(
        linesOf('I just want You. Nothing else will do. I just want You. Nothing else will do'),
        ['I just want You. nothing else will do.', 'I just want You. nothing else will do']
      )
    })

    it('is not one for a word alone', () => {
      assert.deepEqual(linesOf('I just want You. Nothing else will do. And'), [
        'I just want You. nothing else will do. and',
      ])
      assert.deepEqual(linesOf('Do. I just want You. Nothing else'), [
        'Do. I just want You. nothing else',
      ])
    })
  })

  it('makes two of a word the sheet joins, where the ChordPro has the two side by side', () => {
    const chart = '{comment: Verse}\nYou are never failing un til the end'
    const line = (...words: string[]) =>
      reconcileChordPro([section('VERSE', [words])], chart)[0]
        ?.lines.flat()
        .map(({ text }) => text)
        .join('')
        .trim()
    assert.equal(line('You ', 'are ', 'nev', 'er', 'fail', 'ing '), 'You are never failing')
    // (not one that a chart has in two pieces)
    assert.equal(line('You ', 'are ', 'un', 'til '), 'You are until')
    assert.equal(
      reconcileChordPro(
        [section('VERSE', [['nev', 'er', 'fail', 'ing ']])],
        `${chart} neverfailing`
      )[0]
        ?.lines.flat()
        .map(({ text }) => text)
        .join(''),
      'Neverfailing '
    )
  })

  it('keeps the words of a coda in it, though the ChordPro ends the section before it with them', () => {
    // (Refiner's Fire: "ready to do Your will")
    const chart = '{comment: Chorus}\nI choose to be holy ready to serve\nready to serve'
    const made = (name: string) =>
      reconcileChordPro(
        [
          section('CHORUS', [['I ', 'choose ', 'to ', 'be ', 'holy ', 'ready ', 'to ', 'serve ']]),
          section(name, [['ready ', 'to ', 'serve ']]),
        ],
        chart
      ).map(({ lines }) => lines.flat().filter(({ text }) => text.trim()).length)
    assert.deepEqual(made('CODA'), [8, 3])
    assert.deepEqual(made('TAG'), [11, 0])
  })

  describe('the words at the edges of a section', () => {
    const chart = [
      '{comment: Verse 1}\nShed for us His precious blood',
      '{comment: Turnaround}\n[C] [D]',
      '{comment: Verse 2}\nHere on the hill of crucifixion You reign and heal the broken',
      '{comment: Chorus}\nI will proclaim Your name with thanksgiving',
    ].join('\n\n')
    const read = (...made: [string, string[]][]) =>
      reconcileChordPro(
        made.map(([name, words]) => section(name, [words.map(word => word.replace('_', ' '))])),
        chart
      ).map(({ lines, after }) =>
        [
          ...lines.flat().map(({ chord, text }) => `${chord ? `[${chord}]` : ''}${text}`),
          ...(after ?? []).flat().map(chord => `[${chord}]`),
        ]
          .join('')
          .trim()
      )
    const verse1 = ['Shed_', 'for_', 'us_', 'His_', 'precious_']
    const verse2 = ['Here_', 'on_', 'the_', 'hill_', 'of_', 'crucifixion_', 'You_', 'reign_']
    const chorus = ['I_', 'will_', 'pro', 'claim_', 'Your_', 'name_', 'with_', 'thanks', 'giving_']

    it('go back to a verse from the turnaround after it, with the words that lead into the next', () => {
      // (Here Is Love: "blood", and "Here is" of the next verse)
      assert.deepEqual(
        read(
          ['VERSE 1', verse1],
          ['TURNAROUND', ['blood_', 'Here_', 'on_']],
          ['VERSE 2', [...verse2, 'and_', 'heal_', 'the_', 'broken_']]
        ),
        [
          'Shed for us His precious blood',
          '',
          'Here on the hill of crucifixion You reign and heal the broken',
        ]
      )
    })

    it('are both verses’, where one turnaround has the ends of both', () => {
      const [first, turnaround, second] = read(
        ['VERSE 1', verse1],
        ['TURNAROUND', ['blood_', 'and_', 'heal_', 'the_', 'broken_']],
        ['VERSE 2', verse2]
      )
      assert.deepEqual(
        [first, turnaround, second],
        [
          'Shed for us His precious blood',
          '',
          'Here on the hill of crucifixion You reign and heal the broken',
        ]
      )
    })

    it('go back to the first of two verses that are printed before the turnaround', () => {
      // (Here Is Love: the rows of one box, and the instrumental after it)
      assert.deepEqual(
        read(
          ['VERSE 1', verse1],
          ['VERSE 2', [...verse2, 'and_', 'heal_', 'the_', 'broken_']],
          ['TURNAROUND', ['C|blood_', 'Here_', 'on_', 'G|blood_']]
        ),
        [
          'Shed for us His precious [C]blood',
          'Here on the hill of crucifixion You reign and heal the broken',
          '[C][G]',
        ]
      )
    })

    it('are found on both sides of the words that lead into the next, and their chords are still played there', () => {
      // (All I Have Is Christ: "still", then "But as I", and "grace" the 2nd time)
      assert.deepEqual(
        read(
          ['VERSE 1', verse1],
          ['TURNAROUND', ['C|blood_', 'D|Here_', 'on_', 'G|and_', 'heal_', 'the_', 'broken_']],
          ['VERSE 2', verse2]
        ),
        [
          'Shed for us His precious [C]blood',
          '[C][D][G]',
          'Here on the hill of crucifixion You reign [G]and heal the broken',
        ]
      )
    })

    it('leave a singer’s own words over the chords', () => {
      const [first, turnaround] = read(
        ['VERSE 1', verse1],
        ['TURNAROUND', ['blood_', 'oh_', 'yeah_']]
      )
      assert.deepEqual([first, turnaround], ['Shed for us His precious blood', 'Oh yeah'])
    })

    it('finish a word that is cut, from the coda', () => {
      // (You Alone Can Rescue: "be", for "belongs")
      const [cut] = read(
        ['CHORUS', ['I_', 'will_', 'proclaim_', 'Your_', 'name_', 'with_', 'thanks_']],
        ['CODA', ['with_', 'thanks', 'giving_']]
      )
      assert.equal(cut, 'I will proclaim Your name with thanksgiving')
    })

    it('go to a verse that lacks its first, from what is only played', () => {
      // (Great Things: "You've been")
      assert.deepEqual(
        read(
          ['TURNAROUND', ['Here_', 'on_']],
          ['VERSE 2', [...verse2.slice(2), 'and_', 'heal_', 'the_', 'broken_']],
          ['VERSE 1', [...verse1, 'blood_']]
        ),
        [
          '',
          'Here on the hill of crucifixion You reign and heal the broken',
          'Shed for us His precious blood',
        ]
      )
    })

    it('are left out where they are only the start of a section, or the end of a word again', () => {
      const ends = (...after: string[]) =>
        read(['VERSE 1', [...verse1, 'blood_', ...after]], ['CHORUS', chorus])[0]
      assert.equal(ends('I_', 'will_', 'pro_'), 'Shed for us His precious blood')
      assert.equal(ends('ood_'), 'Shed for us His precious blood')
      // (a singer's own are not)
      assert.equal(ends('oh_'), 'Shed for us His precious blood Oh')
      assert.equal(read(['INTERLUDE', ['I_', 'will_', 'pro_']], ['CHORUS', chorus])[0], '')
      // (nor is anything the start of a coda)
      assert.equal(read(['INTERLUDE', ['I_', 'will_']], ['CODA', chorus])[0], 'I will')
    })
  })

  it('reads a bar line of the ChordPro as between two words', () => {
    const chart = '{comment: Interlude}\nSinging[|][D]oh now'
    const [made] = reconcileChordPro(
      [section('INTERLUDE', [['Sing', 'ing: ', 'Oh ', 'now ']])],
      chart
    )
    assert.equal(
      made?.lines
        .flat()
        .map(({ text }) => text)
        .join(''),
      'Singing: oh now '
    )
  })

  it('leaves a section that is only chords as it was made', () => {
    const chords: DerivedSection = {
      name: 'INTRO',
      verse: 0,
      box: 0,
      row: 0,
      bars: [],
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

  describe('the words at the edge between two sections', () => {
    const chart = [
      '{comment: Verse}',
      'Lanterns over the water',
      'Carry me to the river',
      '',
      '{comment: Chorus}',
      'Gather the morning in',
      'Ring all the bells of the town',
      '',
      '{comment: Bridge}',
      'Again we will climb the hill',
    ].join('\n')
    /** A section's lines as one row each: "[G]Lanterns over" */
    const linesOf = (sections: DerivedSection[], from = chart) =>
      reconcileChordPro(sections, from).map(({ lines }) =>
        lines.map(line =>
          line
            .map(({ chord, text }) => (chord ? `[${chord}]` : '') + text)
            .join('')
            .trim()
        )
      )
    const words = (text: string) => text.split(' ').map(word => `${word} `)
    const verse = (...last: string[]) =>
      section('VERSE', [words('Lanterns over the water'), [...words('Carry me'), ...last]])
    const chorus = (...first: string[]) =>
      section('CHORUS', [
        [...first, ...words('Gather the morning in')],
        words('Ring all the bells of the town'),
      ])
    const whole = ['Lanterns over the water', 'Carry me to the river']

    it('go back to the section that ends with them, and their chords are played in both', () => {
      const made = linesOf([verse('to '), chorus('D G|the ', 'C|river ')])
      assert.deepEqual(made[0], ['Lanterns over the water', 'Carry me to [G]the [C]river'])
      assert.equal(made[1]?.[0], '[D G][C]Gather the morning in')
      assert.equal(made[1]?.length, 2)
    })

    it('go back where the last word of the section is cut in two', () => {
      const made = linesOf([verse('to ', 'the ', 'G|riv ', 'D|'), chorus('C|Er ')])
      assert.deepEqual(made[0], ['Lanterns over the water', 'Carry me to the [G]riv[C]er', '[D]'])
      assert.equal(made[1]?.[0], '[C]Gather the morning in')
    })

    it('stay where the section before has them already', () => {
      const made = linesOf([verse('to ', 'the ', 'river '), chorus('the ', 'river ')])
      assert.deepEqual(made[0], whole)
      assert.match(made[1]?.join(' ') ?? '', /^The river/)
    })

    it('stay where the section before has sung them, and is cut off in another go of them', () => {
      const again = (...last: string[]) =>
        section('VERSE', [
          words('Lanterns over the water'),
          words('Carry me to the river'),
          [...words('Carry me to'), ...last],
        ])
      const made = linesOf([again(), chorus('the ', 'river ')])
      assert.match(made[1]?.join(' ') ?? '', /^The river/)
      const cut = linesOf([again('the ', 'riv '), chorus('er ')])
      assert.match(cut[1]?.join(' ') ?? '', /^Er/)
    })

    it('stay where the ChordPro starts the section with them too', () => {
      const both = chart.replace('Gather the', 'The river\nGather the')
      const made = linesOf([verse('to '), chorus('the ', 'river ')], both)
      assert.deepEqual(made[0], ['Lanterns over the water', 'Carry me to'])
      assert.equal(made[1]?.[0], 'The river')
    })

    it('go on to the next section where the rest of their last word is there', () => {
      const cut = section('CHORUS', [
        words('Gather the morning in'),
        [...words('Ring all the bells of the town'), 'G|a '],
      ])
      const bridge = section('BRIDGE', [['C|Gain ', ...words('we will climb the hill')]])
      const made = linesOf([cut, bridge])
      assert.deepEqual(made[0], ['Gather the morning in', 'Ring all the bells of the town'])
      assert.deepEqual(made[1], ['[G]A[C]gain we will climb the hill'])
    })

    describe('where their last word is finished in the first bar of the next section, whose chords both have', () => {
      const shared = (made: DerivedSection) => {
        const last = made.lines.at(-1)?.at(-1)
        if (last) last.shared = 1
        return made
      }
      const opening = shared(
        section('VERSE', [
          words('Lanterns over the water'),
          words('Carry me to the river'),
          ['G|Gather ', 'the ', 'morn', 'D|ing '],
        ])
      )
      const opened = (first: string, ...last: string[][]) =>
        section('CHORUS', [[first], words('Ring all the bells of the town'), ...last])

      it('go on to it, with those chords once', () => {
        assert.deepEqual(linesOf([opening, opened('D|in ')]), [
          whole,
          ['[G]Gather the morn[D]ing in', 'Ring all the bells of the town'],
        ])
        // (another chord there is played too)
        assert.equal(
          linesOf([opening, opened('D A|in ')])[1]?.[0],
          '[G]Gather the morn[D]ing [A]in'
        )
        assert.equal(linesOf([opening, opened('A|in ')])[1]?.[0], '[G]Gather the morn[D]ing [A]in')
        // (nor where each has a mark of its own, to find it on the sheet by: Good Good Father)
        const [first, again] = [markOf(1), markOf(2)]
        const marked = structuredClone(opening)
        const ing = marked.lines.at(-1)?.at(-1)
        if (ing) ing.chord += first
        assert.equal(
          linesOf([marked, opened(`D${again}|in `)])[1]?.[0],
          `[G]Gather the morn[D${first}]ing in`
        )
      })

      it('are not left cut short at the end of a section that goes back to it', () => {
        // (Good Good Father: "You're a good, good Fa" at the end of its chorus)
        const back = opened('D|in ', ['E|Gather ', 'the ', 'morn '])
        assert.deepEqual(linesOf([opening, back])[1], [
          '[G]Gather the morn[D]ing in',
          'Ring all the bells of the town',
        ])
        // (the chord on them is played with no words)
        assert.deepEqual(reconcileChordPro([opening, back], chart)[1]?.after, [['E']])
      })

      it('stay where nothing has the whole word', () => {
        const back = opened('D|in ', ['Gather ', 'the ', 'morn '])
        assert.equal(linesOf([back])[0]?.at(-1), 'Gather the morn')
      })
    })

    it('are not chords whose words went back to the section before', () => {
      // (Build Your Kingdom Here: this threw)
      const between = section('INTERLUDE', [['G|the ', 'river '], words('Gather the')])
      const made = linesOf([
        verse('to '),
        between,
        section('CHORUS', [words('morning in'), words('Ring all the bells of the town')]),
      ])
      assert.deepEqual(made[0], ['Lanterns over the water', 'Carry me to [G]the river'])
      assert.equal(made[2]?.[0], 'Gather the morning in')
    })

    it('are left out where they are only the start of a word that the next section has', () => {
      const cut = section('CHORUS', [
        words('Gather the morning in'),
        [...words('Ring all the bells of the town'), 'Aga '],
      ])
      const bridge = section('BRIDGE', [words('Again we will climb the hill')])
      assert.deepEqual(linesOf([cut, bridge])[0], [
        'Gather the morning in',
        'Ring all the bells of the town',
      ])
    })

    it('are found one after the other where two endings lead to two sections', () => {
      const both = section('VERSE', [
        words('Lanterns over the water'),
        words('Carry me to the river'),
        words('Gather the'),
        words('Again we'),
      ])
      const made = linesOf([
        both,
        section('CHORUS', [words('morning in'), words('Ring all the bells of the town')]),
        section('BRIDGE', [words('will climb the hill')]),
      ])
      assert.deepEqual(made, [
        whole,
        ['Gather the morning in', 'Ring all the bells of the town'],
        ['Again we will climb the hill'],
      ])
    })

    it('are a section’s own up to where the ChordPro ends it', () => {
      // ("the river gather" is not the chorus's: the verse ends after "the river")
      const river = chart.replace('Gather the', 'To the river gather the')
      const made = linesOf(
        [
          verse('to ', 'the ', 'river ', 'to ', 'the '),
          section('CHORUS', [words('river gather the morning in')]),
        ],
        river
      )
      assert.deepEqual(made[0], whole)
      assert.equal(made[1]?.[0], 'To the river gather the morning in')
    })

    it('may be words the ChordPro has in a row, where the sheet has them once more than it does', () => {
      const round = [
        '{comment: Verse}',
        'Sing to the hills Sing to the hills',
        'The day is long and the road is wide',
        '',
        '{comment: Chorus}',
        'Sing to the hills of home',
      ].join('\n')
      const verse = (...more: string[][]) =>
        section('VERSE', [
          words('Sing to the hills Sing to the hills'),
          words('The day is long and the road is wide'),
          ...more,
        ])
      const home = section('CHORUS', [words('of home')])
      const made = linesOf([verse(words('Sing to the hills')), home], round)
      assert.deepEqual(made[0], [
        'Sing to the hills Sing to the hills',
        'The day is long and the road is wide',
      ])
      assert.deepEqual(made[1], ['Sing to the hills of home'])
    })

    it('are not one word that another section starts with by chance', () => {
      const chance = [
        '{comment: Verse}',
        'We will gather in the evening',
        'Under a quiet sky tonight',
        '',
        '{comment: Chorus}',
        'Gather the morning in',
      ].join('\n')
      const verse = (last: string[]) =>
        section('VERSE', [words('We will gather in the evening'), last])
      const chorus = section('CHORUS', [words('Gather the morning in')])
      // (sung in the middle of a line, "will gather" is the ChordPro's too)
      const made = linesOf([verse(words('Under a quiet sky will gather')), chorus], chance)
      assert.match(made[0]?.[1] ?? '', /will gather$/)
      // (after the end of a sentence it is the pickup)
      const pickup = linesOf([verse(words('Under a quiet will. gather')), chorus], chance)
      assert.match(pickup[0]?.[1] ?? '', /will\.$/)
    })

    it('are looked for in what the ChordPro sings, not in what it says to play next', () => {
      for (const direction of ['(To Chorus 1b)', '(2nd Ending)', '(Last x)', '(Ch. 2)', '(3.)']) {
        const directed = chart.replace('the river', `the river ${direction}`)
        assert.deepEqual(linesOf([verse('to '), chorus('the ', 'river ')], directed)[0], whole)
      }
      // (a bracket that is sung is words)
      const sung = chart.replace('the river', 'the river (to children)')
      assert.deepEqual(linesOf([verse('to '), chorus('the ', 'river ')], sung)[0], [
        'Lanterns over the water',
        'Carry me to',
      ])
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

  describe('words that lead back into the repeat', () => {
    const chart = [
      '{comment: Pre-Chorus}',
      'Jesus Your name is the highest',
      'Your name stands above them',
      '{comment: Chorus}',
      'Hear Your people sing holy',
      'You will always be holy',
    ].join('\n')
    const linesOf = (sections: DerivedSection[]) =>
      reconcileChordPro(sections, chart).map(({ lines }) =>
        lines.map(line =>
          line
            .map(({ text }) => text)
            .join('')
            .trim()
        )
      )
    const chorus = (over: Partial<DerivedSection> = {}) => ({
      ...section('CHORUS', [
        ['Hear ', 'Your ', 'people ', 'sing ', 'holy '],
        ['You ', 'will ', 'always ', 'be ', 'holy '],
        ['G|Hear ', 'Your ', 'D|people ', 'sing '],
      ]),
      ...over,
    })
    const whole = ['Hear Your people sing holy', 'You will always be holy']

    it('are no line at its end, with chords on them too; words that do not, are', () => {
      assert.deepEqual(linesOf([chorus({ leadsBack: 4 })]), [whole])
      assert.deepEqual(linesOf([chorus()]), [[...whole, 'Hear Your people sing']])
    })

    it('are its start, where the sheet has them nowhere else, or only the last of them there', () => {
      const rest = [
        'name ',
        'is ',
        'the ',
        'highest ',
        'Your ',
        'name ',
        'stands ',
        'above ',
        'them ',
      ]
      const said = ['Jesus Your name is the highest', 'Your name stands above them']
      for (const own of [[], ['Your ']])
        assert.deepEqual(
          linesOf([
            {
              ...section('PRE-CHORUS', [
                [...own, ...rest],
                ['Jesus ', 'Your '],
              ]),
              leadsBack: 2,
            },
          ]),
          [said],
          own.join()
        )
    })
  })
})
