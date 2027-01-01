/**
 * The rules of the chart differ, over generated charts (see "Property tests" in docs/TESTING.md). What is true of any
 * chart, whatever its words and chords:
 * - a chart has no differences and no variations from itself, nor from itself in another key once the shift is given;
 * - order, repeats and line breaks do not count: the sheet's sections shuffled, one sung twice, or its lines broken in
 *   other places, give no differences;
 * - a section of words the other chart does not have anywhere is told: as a difference, or as a section only here.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=5000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/chart-diff.node.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as fc from 'fast-check'
import {
  compareCharts,
  keyOf,
  lettersOf,
  type SectionComparison,
} from '../src/js/chart/chart-diff.ts'

const verse = (lines: string[], label = 'Verse 1') => `{comment: ${label}}\n${lines.join('\n')}\n`
const HOLY = [
  '[C]Holy is the [F]Lord God Al[G]mighty',
  '[C]Who was and who [F]is and is to [G]come',
]

describe('lettersOf', () => {
  it('reads punctuation, spacing and joined contractions the same', () => {
    assert.equal(lettersOf("there's"), lettersOf('there is'))
    assert.equal(lettersOf('Full - ness'), lettersOf('fullness'))
  })
})

describe('keyOf', () => {
  it('reads the key, or -1', () => {
    assert.equal(keyOf('{key: Eb}\n'), 3)
    assert.equal(keyOf('{title: x}'), -1)
  })
})

describe('compareCharts', () => {
  it('finds nothing where the two agree, whatever the line breaks and the quality of a chord', () => {
    const chart = verse(HOLY)
    const sheet = verse([
      '[C]Holy is the [Fmaj7]Lord God Al[G7]mighty who was',
      'and who [F]is and is to [G]come',
    ])
    const r = compareCharts(chart, sheet)
    assert.deepEqual(r.chart[0]?.differences, [])
    assert.deepEqual(r.sheet[0]?.differences, [])
  })

  it('says what the variations of a chord are, and does not count them as differences', () => {
    const chart = verse(['[C]Holy is the [F]Lord God Al[G]mighty who was'])
    const sheet = verse(['[C]Holy is the [Fmaj7]Lord God Al[G]mighty who was'])
    const [s] = compareCharts(chart, sheet).chart
    assert.deepEqual(s?.differences, [])
    assert.deepEqual(
      s?.variations.map(v => v.kind),
      ['chord-quality']
    )
  })

  it('counts a run of words only the other lacks as a difference, and names them', () => {
    const chart = verse([...HOLY, 'Worthy is the Lamb who was slain for us all'])
    const sheet = verse(HOLY)
    const [s] = compareCharts(chart, sheet).chart
    assert.deepEqual(
      s?.differences.map(d => d.kind),
      ['words-missing']
    )
    assert.match(s?.differences[0]?.detail ?? '', /worthy/)
  })

  it('counts a few words as the same section, not a difference', () => {
    const chart = verse(['[C]Holy is the [F]Lord God Al[G]mighty who was and is'])
    const sheet = verse(['[C]Holy is the [F]Lord God Al[G]mighty who was'])
    assert.deepEqual(compareCharts(chart, sheet).chart[0]?.differences, [])
  })

  it('takes words in the sheet’s small type as present', () => {
    const chart = verse([...HOLY, 'Worthy is the Lamb who was slain for us all'])
    const sheet = verse(HOLY)
    const r = compareCharts(chart, sheet, {
      alsoOnSheet: lettersOf('Worthy is the Lamb who was slain for us all'),
    })
    assert.deepEqual(r.chart[0]?.differences, [])
  })

  it('tells a whole section only one chart has, and an extra language', () => {
    const chart = `${verse(HOLY)}\n${verse(
      ['Sanibonani bakithi sinjalo sizobonga ngempela', 'Siyabonga baba sizokuhlonipha njalo'],
      'Zulu'
    )}`
    const sheet = verse(HOLY)
    const [, zulu] = compareCharts(chart, sheet).chart
    assert.deepEqual(zulu?.differences, [])
    assert.deepEqual(
      zulu?.variations.map(v => v.kind),
      ['section-only-here', 'other-language']
    )
  })

  it('does not say a section has other words in an interlude or a tag', () => {
    const chart = `${verse(HOLY)}\n${verse(['la la la oh oh oh yeah yeah yeah hey hey hey ah ah ah'], 'Interlude')}`
    const r = compareCharts(chart, verse(HOLY))
    assert.deepEqual(r.chart[1]?.differences, [])
  })

  it('counts a chord with a different root over the same words as a clash', () => {
    const chart = verse(['[C]Holy is the [Eb]Lord God Al[G]mighty who was'])
    const sheet = verse(['[C]Holy is the [F]Lord God Al[G]mighty who was'])
    const [s] = compareCharts(chart, sheet).chart
    assert.deepEqual(
      s?.differences.map(d => d.kind),
      ['chord-clash']
    )
  })

  it('does not count the relative minor of a chord as a clash', () => {
    const chart = verse(['[C]Holy is the [Dm]Lord God Al[G]mighty who was'])
    const sheet = verse(['[C]Holy is the [Bb]Lord God Al[G]mighty who was'])
    // (Bb's relative minor is Gm, not Dm: this one IS a clash, to guard the relation)
    assert.equal(compareCharts(chart, sheet).chart[0]?.differences.length, 1)
    const sheet2 = verse(['[C]Holy is the [F]Lord God Al[G]mighty who was'])
    assert.deepEqual(compareCharts(chart, sheet2).chart[0]?.differences, [])
  })

  it('moves the sheet’s chords into the chart’s key', () => {
    const chart = verse(['[D]Holy is the [G]Lord God Al[A]mighty who was'])
    const sheet = verse(['[C]Holy is the [F]Lord God Al[G]mighty who was'])
    assert.deepEqual(compareCharts(chart, sheet, { shift: 2 }).chart[0]?.differences, [])
  })

  it('reports each chart’s own sections', () => {
    const r = compareCharts(
      verse(HOLY, 'A'),
      `${verse(HOLY, 'B')}\n${verse(['No one else has these words at all today'], 'C')}`
    )
    assert.deepEqual(
      r.sheet.map(s => s.label),
      ['B', 'C']
    )
  })
})

describe('partsOf, through compareCharts', () => {
  it('reads a hyphenated word, a bracketed cue, a chord with no word, and an alternate-lyrics line', () => {
    const chart = [
      '{comment: Verse}',
      '[C]Heav - [F]en is the [G]place (ooh yeah) we [C]long to be [xyz]',
      'Alt. lyrics: something else entirely and unrelated here',
      'to [G]see and [C]stay [G]',
      'for [C]ever and ever in the light',
    ].join('\n')
    const sheet = verse([
      '[C]Heaven is the [F]place we [G]long to be to see and stay for ever and ever in the light',
    ])
    const r = compareCharts(chart, sheet)
    assert.deepEqual(r.chart[0]?.differences, [])
  })

  it('has a section with no label', () => {
    const chart = '[C]Holy is the [F]Lord God Almighty\n'
    const r = compareCharts(chart, verse(['[C]Holy is the [F]Lord God Almighty']))
    assert.equal(r.chart[0]?.label, '')
  })

  it('has nothing to compare in a section too short for a window', () => {
    const short = verse(['[C]Go on up'], 'Short')
    const r = compareCharts(short, short)
    assert.deepEqual(r.chart[0]?.differences, [])
  })

  it('does not count a no-chord sign as a clash', () => {
    const chart = verse(['[N.C.]Holy is the [Eb]Lord God Al[G]mighty who was'])
    const sheet = verse(['[C]Holy is the [F]Lord God Al[G]mighty who was'])
    const kinds = compareCharts(chart, sheet).chart[0]?.differences.map(d => d.detail)
    assert.equal(kinds?.length, 1)
    assert.match(kinds?.[0] ?? '', /^Eb/)
  })

  it('does not count a chord the sheet has near the same words as a clash', () => {
    const chart = verse(['[C]Holy is the [Eb]Lord God Al[G]mighty who was'])
    const sheet = verse(['[C]Holy is the [F]Lord God [Eb]Al[G]mighty who was'])
    assert.deepEqual(compareCharts(chart, sheet).chart[0]?.differences, [])
  })

  it('names chords one has that the other has not, at the end of the section', () => {
    const chart = verse(['[C]Holy is the [F]Lord God [G]Almighty who [A]was'])
    const sheet = verse(['[C]Holy is the [F]Lord God Almighty who was'])
    const a = compareCharts(chart, sheet)
    assert.deepEqual(
      a.chart[0]?.variations.map(v => v.kind),
      ['chord-extra', 'chord-extra']
    )
    assert.deepEqual(
      a.sheet[0]?.variations.map(v => v.kind),
      ['chord-missing', 'chord-missing']
    )
  })

  it('finds no place for words that only the small type has', () => {
    const chart = verse(['Worthy Lamb slain forever reigning gloriously triumphant'], 'Bridge')
    const sheet = verse(HOLY)
    const r = compareCharts(chart, sheet, {
      alsoOnSheet: lettersOf('Worthy Lamb slain forever reigning gloriously triumphant'),
    })
    assert.deepEqual(r.chart[0], { label: 'Bridge', differences: [], variations: [] })
  })

  it('finds the same words again later in the other chart', () => {
    const line = '[C]Holy is the [F]Lord God Al[G]mighty who was'
    const chart = verse([line, line], 'Twice')
    const sheet = verse([line], 'Once')
    assert.deepEqual(compareCharts(chart, sheet).chart[0]?.differences, [])
  })
})

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 300),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
}

const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
interface Chord {
  root: number
  quality: string
  bass: number | null
}
interface Word {
  word: string
  chord: Chord | null
}
interface Section {
  label: string
  lines: Word[][]
}

const nameOf = (chord: Chord, shift: number) => {
  const at = (n: number) => NOTES[(((n + shift) % 12) + 12) % 12] as string
  return `${at(chord.root)}${chord.quality}${chord.bass === null ? '' : `/${at(chord.bass)}`}`
}

const chordArb: fc.Arbitrary<Chord> = fc.record({
  root: fc.integer({ min: 0, max: 11 }),
  quality: fc.constantFrom('', '', '', 'm', 'm', '7', 'maj7', 'sus4', '2', 'm7'),
  bass: fc.option(fc.integer({ min: 0, max: 11 }), { freq: 5 }),
})
/** A word made of syllables, so that words are many and seldom alike */
const wordArb = fc
  .array(
    fc.constantFrom('ka', 'lo', 'mer', 'si', 'tun', 'ra', 'vel', 'do', 'pin', 'gru', 'ash', 'eth'),
    {
      minLength: 1,
      maxLength: 3,
    }
  )
  .map(parts => parts.join(''))
/** Words with none of the letters of those: words no chart of them has */
const otherWordArb = fc
  .array(fc.constantFrom('zyb', 'qwf', 'cjx', 'byz', 'fqw'), { minLength: 1, maxLength: 3 })
  .map(parts => parts.join(''))
const lineArb = (words: fc.Arbitrary<string>) =>
  fc.array(fc.record({ word: words, chord: fc.option(chordArb, { freq: 2 }) }), {
    minLength: 3,
    maxLength: 8,
  })
const sectionArb = (label: string, words = wordArb) =>
  fc
    .array(lineArb(words), { minLength: 1, maxLength: 4 })
    .map((lines): Section => ({ label, lines }))
const chartArb = fc
  .tuple(fc.integer({ min: 1, max: 3 }), fc.boolean())
  .chain(([verses, bridge]) =>
    fc.tuple(
      ...Array.from({ length: verses }, (_, n) => sectionArb(`Verse ${n + 1}`)),
      sectionArb('Chorus'),
      ...(bridge ? [sectionArb('Bridge')] : [])
    )
  )

const lineText = (line: Word[], shift: number) =>
  line.map(({ word, chord }) => (chord ? `[${nameOf(chord, shift)}]${word}` : word)).join(' ')
const chordpro = (sections: Section[], shift = 0) =>
  sections
    .map(
      section =>
        `{comment: ${section.label}}\n${section.lines.map(line => lineText(line, shift)).join('\n')}\n`
    )
    .join('\n')

const differencesOf = (side: SectionComparison[]) =>
  side.map(s => ({ label: s.label, differences: s.differences }))
const noDifferences = (side: SectionComparison[]) =>
  side.map(s => ({ label: s.label, differences: [] }))

describe('compareCharts, over generated charts', () => {
  it('finds no differences or variations between a chart and itself in any key once the shift is given', async () => {
    await fc.assert(
      fc.property(chartArb, fc.integer({ min: 0, max: 11 }), (sections, n) => {
        const r = compareCharts(chordpro(sections), chordpro(sections, n), { shift: (12 - n) % 12 })
        const expected = sections.map(({ label }) => ({ label, differences: [], variations: [] }))
        assert.deepEqual(r.chart, expected)
        assert.deepEqual(r.sheet, expected)
      }),
      params
    )
  })

  it('finds no variations when shifting a slash chord back down in every key', () => {
    // The generator spells Db as C#. Both the root and the bass must move.
    const chart = verse(['[Dbmaj7/F]Holy is the Lord God Almighty who was'])
    const expected = [{ label: 'Verse 1', differences: [], variations: [] }]
    for (let n = 0; n < 12; n++) {
      const chord = nameOf({ root: 1, quality: 'maj7', bass: 5 }, n)
      const sheet = verse([`[${chord}]Holy is the Lord God Almighty who was`])
      const r = compareCharts(chart, sheet, { shift: -n })
      assert.deepEqual(r.chart, expected, chord)
      assert.deepEqual(r.sheet, expected, chord)
    }
  })

  it('finds no differences when the sheet has its sections in another order, sung twice, or broken in other places', async () => {
    await fc.assert(
      fc.property(
        chartArb.chain(sections =>
          fc.tuple(
            fc.constant(sections),
            fc.shuffledSubarray(sections, { minLength: sections.length }),
            fc.subarray(sections),
            fc.array(fc.nat(), { maxLength: 6 })
          )
        ),
        ([sections, shuffled, twice, breaks]) => {
          // (the words of each section as one run, broken again at other places)
          const rebroken = shuffled.map(section => {
            const words = section.lines.flat()
            const at = new Set(breaks.map(b => b % words.length).filter(Boolean))
            const lines: Word[][] = [[]]
            words.forEach((word, i) => {
              if (at.has(i)) lines.push([])
              ;(lines[lines.length - 1] as Word[]).push(word)
            })
            return { ...section, lines }
          })
          const sheet = chordpro([...rebroken, ...twice])
          const r = compareCharts(chordpro(sections), sheet)
          assert.deepEqual(differencesOf(r.chart), noDifferences(r.chart))
          assert.deepEqual(differencesOf(r.sheet), noDifferences(r.sheet))
        }
      ),
      params
    )
  })

  it('tells of a section whose words the other chart does not have', async () => {
    await fc.assert(
      fc.property(chartArb, sectionArb('Verse 9', otherWordArb), (sections, extra) => {
        // (enough letters to be a difference: about five words)
        fc.pre(
          extra.lines
            .flat()
            .map(w => w.word)
            .join('').length >= 32
        )
        const r = compareCharts(chordpro([...sections, extra]), chordpro(sections))
        const told = r.chart.find(s => s.label === 'Verse 9')
        assert.ok(told, 'the section is compared')
        assert.ok(
          told.differences.some(d => d.kind === 'words-missing') ||
            told.variations.some(v => v.kind === 'section-only-here'),
          JSON.stringify(told)
        )
      }),
      params
    )
  })
})

describe('compareCharts, a chart against itself', () => {
  it('finds a section the other splits in two across both, and takes nothing from the section after', () => {
    const chart = `${verse(HOLY)}{comment: Chorus}\n[Am]Worthy is the [F]Lamb who was [C]slain for us\n`
    const sheet = `${verse([HOLY[0] as string], 'Verse 1a')}${verse([HOLY[1] as string], 'Verse 1b')}{comment: Chorus}\n[Am]Worthy is the [F]Lamb who was [C]slain for us\n`
    const [split] = compareCharts(chart, sheet).chart
    assert.deepEqual(split?.differences, [])
    assert.deepEqual(split?.variations, [])
  })
  it('takes no chords from the section next to one, and matches a chorus sung twice with itself', () => {
    // (found by the property above: every section was told of the chords that begin the next one)
    const chart = `${verse(HOLY)}
{comment: Chorus}
[Am]Worthy is the [F]Lamb who was [C]slain for us
[G]Worthy is the [F]Lamb for [C]ever
{comment: Verse 2}
[F]All the saints a[C]dore Thee casting [G]down their crowns
{comment: Chorus}
Worthy is the Lamb who was slain for us
Worthy is the Lamb for ever
`
    const r = compareCharts(chart, chart)
    for (const side of [r.chart, r.sheet])
      assert.deepEqual(
        side.flatMap(s => s.variations),
        []
      )
  })
})
