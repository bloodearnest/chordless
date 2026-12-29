import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  chartColoursKey,
  legacyTint,
  normaliseChartColours,
  readChartColours,
  readsOn,
  tooAlike,
  writeChartColours,
} from '../src/js/settings/chart-colours.ts'
import { LEGACY_TINTS } from '../src/js/settings/chord-tint.ts'

describe('chart colours', () => {
  it('are kept under a key for each theme', () => {
    assert.equal(chartColoursKey('light'), 'chart_colours_light')
    assert.equal(chartColoursKey('dark'), 'chart_colours_dark')
  })

  it('keep only colours and tints that are choices', () => {
    assert.deepEqual(
      normaliseChartColours({
        lyrics: '#FF8800',
        chords: 'red',
        annotation_private: ' #112233 ',
        annotation_shared: '#123',
        chord_tint: 'Yellow',
        annotation_tint: 'teal; color: red',
        other: '#ffffff',
      }),
      { lyrics: '#ff8800', annotation_private: '#112233', chord_tint: 'yellow' }
    )
    for (const bad of [null, 'x', 3, [], ['#ffffff']])
      assert.deepEqual(normaliseChartColours(bad), {})
  })

  it('round-trip through what is stored', () => {
    const colours = { chords: '#aa0000', annotation_tint: '#ffe08a' }
    assert.deepEqual(readChartColours(writeChartColours(colours), 'dark', null), colours)
    assert.deepEqual(readChartColours('not json', 'light', 'yellow'), {})
  })

  it('carry over the single chord highlight of before, until a theme has its own', () => {
    assert.deepEqual(readChartColours(null, 'light', 'yellow'), { chord_tint: 'yellow' })
    assert.deepEqual(readChartColours(null, 'dark', '#FFE08A'), { chord_tint: '#ffe08a' })
    assert.deepEqual(readChartColours(null, 'light', null), {})
    assert.deepEqual(readChartColours(null, 'light', 'nonsense'), {})
    // (once saved, even with no tint, the old choice is not read again)
    assert.deepEqual(readChartColours('{}', 'light', 'yellow'), {})
  })

  it('give a preset that has gone its own colour in each theme, so the chart does not change', () => {
    for (const preset of LEGACY_TINTS) {
      assert.equal(legacyTint(preset.id, 'light'), preset.light)
      assert.equal(legacyTint(preset.id, 'dark'), preset.dark)
    }
    assert.equal(legacyTint(null, 'light'), '')
  })
})

describe('readable and alike', () => {
  it('reads at 4.5:1 or more', () => {
    assert.equal(readsOn('#000000', '#ffffff'), true)
    assert.equal(readsOn('#fafafa', '#ffffff'), false)
  })

  it('finds two colours alike only when they are near', () => {
    assert.equal(tooAlike('#ff0000', '#ee1111'), true)
    // (the themes' own pencil and ink)
    assert.equal(tooAlike('#4f5b66', '#b8431f'), false)
    assert.equal(tooAlike('#aab4c0', '#ff9f7a'), false)
  })
})
