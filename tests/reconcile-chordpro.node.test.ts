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

  it('takes the ChordPro’s name for a section that is mostly its words, and numbers it no more', () => {
    const made = section('VERSE', [['Holy ', 'is ', 'the ', 'Lord ', 'God ', 'almighty ']], 1)
    const [verse] = reconcileChordPro([made], CHART)
    assert.equal(verse?.name, 'Verse 1')
    assert.equal(verse?.verse, 0)
  })

  it('keeps the generator’s name where the words are not the ChordPro’s', () => {
    const made = section('BRIDGE', [['Nothing ', 'like ', 'any ', 'of ', 'these ', 'words ']])
    const [bridge] = reconcileChordPro([made], CHART)
    assert.equal(bridge?.name, 'BRIDGE')
  })

  it('keeps the generator’s name for a section of fewer than three words', () => {
    const made = section('TAG', [['Holy ', 'is ']])
    assert.equal(reconcileChordPro([made], CHART)[0]?.name, 'TAG')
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
    assert.equal(reconcileChordPro([made], chart)[0]?.name, 'Verse')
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
})
