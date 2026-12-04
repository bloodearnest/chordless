import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { compareCharts, keyOf, lettersOf } from '../src/js/chart-diff.ts'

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
