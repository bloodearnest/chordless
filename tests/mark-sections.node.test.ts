import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  hasSections,
  markSections,
  nameStanzas,
  namesOf,
  SECTION_NAMES,
  stanzasOf,
  withSections,
} from '../src/js/chart/mark-sections.ts'
import { ChordProParser } from '../src/js/chart/parser.ts'
import { parseLabel, titleOf } from '../src/js/chart/section-label.ts'
import { bar, measure, melodyOf, note } from './score-build.ts'

const HEAD = '{title: Song}\n{key: G}\n\n'
const labels = (chordpro: string) =>
  new ChordProParser().parse(chordpro).sections.map(({ label, lines }) => [label, lines.length])

describe('titleOf', () => {
  it('knows the name of a section, however it was typed', () => {
    const titles: [string, string][] = [
      ['Verse 1', 'Verse 1'],
      ['  CHORUS:  ', 'CHORUS'],
      ['[Bridge 2]', 'Bridge 2'],
      ['[Verse 1:]', 'Verse 1'],
      ['Pre-Chorus', 'Pre-Chorus'],
      ['pre chorus 2b', 'pre chorus 2b'],
      ['Refrain ', 'Refrain'],
      ['Chorus x2', 'Chorus (x2)'],
      ['Verse 1 & 2', 'Verse 1 & 2'],
      ['Intro / Turnaround', 'Intro / Turnaround'],
      ['Bridge (a cappella)', 'Bridge (a cappella)'],
      ['Outro - 5/4', 'Outro - 5/4'],
    ]
    for (const [line, title] of titles) assert.equal(titleOf(line), title, line)
  })

  it('leaves everything else as the words it is', () => {
    for (const line of [
      '',
      'Verse after verse we sing',
      'Turn',
      'Ending - all our days',
      'Tag along',
      '(To Chorus)',
      '[G]',
      '1b',
      'Sing the chorus',
      'Holy and Bridge',
    ])
      assert.equal(titleOf(line), null, line)
  })
})

describe('markSections', () => {
  it('marks the names that are lines of words, and changes nothing else', () => {
    const pasted = `${HEAD}Verse 1\r\n[G]Holy is he\r\n\r\nRefrain \r\n[G] [D]\r\n \r\n[Verse 2]\r\n[D]Holy`
    assert.equal(
      markSections(pasted),
      `${HEAD}{comment: Verse 1}\r\n[G]Holy is he\r\n\r\n{comment: Refrain}\r\n[G] [D]\r\n \r\n{comment: Verse 2}\r\n[D]Holy`
    )
    assert.deepEqual(labels(pasted), [[null, 6]])
    assert.deepEqual(labels(markSections(pasted)), [
      ['Verse 1', 1],
      ['Refrain', 1],
      ['Verse 2', 1],
    ])
  })

  it('takes what is played on the same line as the name to the line after it', () => {
    assert.equal(markSections('Intro: [G] [D]'), '{comment: Intro}\n[G] [D]')
    assert.equal(markSections('[Intro] [G] | [D]\n[G]Holy'), '{comment: Intro}\n[G] | [D]\n[G]Holy')
    // (words after it are a line of the song)
    assert.equal(markSections('Bridge [G]over the water'), 'Bridge [G]over the water')
  })

  it('reads the sections of ChordPro’s own directives', () => {
    const standard = [
      '{start_of_verse: Verse 1}',
      '[G]One',
      '{end_of_verse}',
      '{soc}',
      '[D]Two',
      '{eoc}',
      '{start_of_bridge: label="Bridge A"}',
      '[C]Three',
      '{end_of_bridge}',
      '{c: Outro}',
      '[G]Four',
    ].join('\n')
    assert.deepEqual(labels(markSections(standard)), [
      ['Verse 1', 1],
      ['Chorus', 1],
      ['Bridge A', 1],
      ['Outro', 1],
    ])
  })

  it('makes one section of a name and a directive that are both there', () => {
    assert.deepEqual(labels(markSections('{start_of_verse}\n{comment: Verse 1}\n[G]One')), [
      ['Verse 1', 1],
    ])
    assert.deepEqual(labels(markSections('Verse 1\n\n{sov}\n[G]One\n{eov}')), [['Verse 1', 1]])
  })

  it('leaves alone what is drawn, a note, and a chart whose sections are marked', () => {
    for (const text of [
      '{start_of_tab}\ne|--3--|\n{end_of_tab}',
      '{c: slowly}\n[G]One',
      '{c}\n[G]One',
      `${HEAD}{comment: Verse 1}\n[G]One\n\n{comment: Chorus} (twice)\n[D]Two\n\nCCLI Song # 1\nChorus`,
    ])
      assert.equal(markSections(text), text)
  })
})

describe('a chart that names no section', () => {
  const plain = `${HEAD}[G]One is\n[D]the first\n\n[G]Two\n\n[C] [D]\n`

  it('has none until one has a name and something in it', () => {
    assert.equal(hasSections(plain), false)
    assert.equal(hasSections('{comment: }\n[G]One'), false)
    assert.equal(hasSections('[G]One\n{comment: Verse 1}'), false)
    assert.equal(hasSections('{comment: Verse 1}\n[G]One'), true)
  })

  it('is its stanzas, each to be named or to go on the one before', () => {
    assert.deepEqual(stanzasOf(plain), [['One is', 'the first'], ['Two'], ['[C] [D]']])
    const named = nameStanzas(plain, ['Verse', null, 'Outro'])
    assert.equal(
      named,
      `${HEAD}{comment: Verse}\n[G]One is\n[D]the first\n\n[G]Two\n\n{comment: Outro}\n[C] [D]\n`
    )
    assert.equal(hasSections(named), true)
  })

  it('loses a label that names nothing when it is given one', () => {
    assert.equal(nameStanzas('{comment: }\n[G]One', ['Verse']), '{comment: Verse}\n[G]One')
    // (a chart of one line has no line end to go by)
    assert.equal(nameStanzas('[G]One', ['Verse']), '{comment: Verse}\n[G]One')
  })

  it('is numbered where there are several of a kind, the same words the same', () => {
    const words = [['Holy'], ['Sing!'], ['Mighty'], ['sing'], ['more']]
    assert.deepEqual(namesOf(['Verse', 'Chorus', 'Verse', 'Chorus', null], words), [
      'Verse 1',
      'Chorus',
      'Verse 2',
      'Chorus',
      null,
    ])
  })

  it('can be named only what is read again as a section', () => {
    for (const name of SECTION_NAMES) {
      assert.equal(titleOf(name), name)
      assert.notEqual(parseLabel(name).parts[0]?.kind, 'other')
    }
  })

  describe('with a lead sheet', () => {
    const sheet = (...names: string[]) =>
      melodyOf(
        'Song',
        names.map((section, i) => measure(i + 1, ['C4:4:One'], section ? { section } : {}))
      )

    it('is the one section the sheet has, by its name, or a verse', () => {
      const chart = '[G]One\n\n[D]Two'
      assert.equal(withSections(chart, sheet('CHORUS')), '{comment: Chorus}\n[G]One\n\n[D]Two')
      assert.equal(withSections(chart, sheet('')), '{comment: Verse}\n[G]One\n\n[D]Two')
    })

    it('is left for a person where the sheet has more, or no words, or there is none', () => {
      const chart = '[G]One'
      const silent = melodyOf('Song', [bar([note('C')], { section: 'INTRO' })])
      for (const score of [sheet('VERSE', 'CHORUS'), silent, null])
        assert.equal(withSections(chart, score), chart)
      // (one that names its own keeps them)
      assert.equal(withSections('Bridge\n[G]One', sheet('VERSE')), '{comment: Bridge}\n[G]One')
    })
  })
})
