import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { barLayout, barRows } from '../src/js/bar-columns.ts'

describe('barLayout', () => {
  it('is 2 bars on a narrow phone and 4 on anything wider, never more, for long sections, at full size', () => {
    assert.deepEqual(barLayout(360, 150, 16), { columns: 2, scale: 1 })
    assert.deepEqual(barLayout(640, 150, 16), { columns: 4, scale: 1 })
    assert.deepEqual(barLayout(1200, 150, 16), { columns: 4, scale: 1 })
    assert.deepEqual(barLayout(2400, 100, 16), { columns: 4, scale: 1 })
  })

  it('keeps two bars of full size on a phone before four small ones', () => {
    // (four bars of 120 need 480: the chords would shrink to 81% to fit 390, and two at full size are better)
    assert.deepEqual(barLayout(390, 120, 16), { columns: 2, scale: 1 })
    // (a hair under is fine: the barlines of four are worth 5% of the size)
    assert.deepEqual(barLayout(470, 120, 16), { columns: 4, scale: 0.97 })
  })

  it('shrinks the chords a little to keep two bars on a phone where one bar is tight', () => {
    // (a bar of chords on adjacent beats needs 204 pixels: two do not fit 390 at full size)
    const { columns, scale } = barLayout(390, 204, 16)
    assert.equal(columns, 2)
    assert.ok(scale < 1 && scale >= 0.8)
  })

  it('goes down a column, not further down in size, where the chords would shrink too much', () => {
    assert.deepEqual(barLayout(390, 300, 16), { columns: 1, scale: 1 })
    assert.equal(barLayout(1200, 1000, 16).columns, 1)
    // (four bars at a little under full size is better than two at full size)
    assert.equal(barLayout(1200, 320, 16).columns, 4)
  })

  it('is not more than the longest section needs: 4 columns for two bars would leave a half-empty line', () => {
    assert.equal(barLayout(1200, 150, 4).columns, 4)
    assert.equal(barLayout(1200, 150, 2).columns, 2)
    assert.equal(barLayout(1200, 150, 6).columns, 4)
  })

  it('is 1 where not even two bars fit, at the size that fits one', () => {
    assert.deepEqual(barLayout(200, 150, 16), { columns: 1, scale: 1 })
    assert.deepEqual(barLayout(100, 150, 16), { columns: 1, scale: 0.66 })
  })
})

describe('barRows', () => {
  const bar = (barline = 'single', repeatStart = false) => ({ barline, repeatStart })
  const shape = (rows: unknown[][]) => rows.map(r => r.length)

  it('makes lines of the number of bars chosen', () => {
    assert.deepEqual(
      shape(
        barRows(
          Array.from({ length: 10 }, () => bar()),
          4
        )
      ),
      [4, 4, 2]
    )
  })

  it('ends a line at a double bar, a final bar and the end of a repeat, though it is not full', () => {
    const bars = [bar(), bar('double'), bar(), bar(), bar('repeat-end'), bar(), bar('final')]
    assert.deepEqual(shape(barRows(bars, 4)), [2, 3, 2])
  })

  it('begins a line at the start of a repeat', () => {
    const bars = [bar(), bar(), bar('single', true), bar()]
    assert.deepEqual(shape(barRows(bars, 4)), [2, 2])
  })

  it('does not leave an empty line where a repeat starts a line that the one before ended', () => {
    assert.deepEqual(
      shape(barRows([bar('double'), bar('single', true), bar('repeat-end')], 4)),
      [1, 2]
    )
  })
})
