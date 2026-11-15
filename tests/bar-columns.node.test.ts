import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { barLayout } from '../src/js/bar-columns.ts'

describe('barLayout', () => {
  it('is 2 bars on a narrow phone, 4 on a wider one and 8 on a tablet, for long sections, at full size', () => {
    assert.deepEqual(barLayout(360, 150, 16), { columns: 2, scale: 1 })
    assert.deepEqual(barLayout(640, 150, 16), { columns: 4, scale: 1 })
    assert.deepEqual(barLayout(1200, 150, 16), { columns: 8, scale: 1 })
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

  it('is not more than the longest section needs: 8 columns for four bars would leave a half-empty line', () => {
    assert.equal(barLayout(1200, 150, 4).columns, 4)
    assert.equal(barLayout(1200, 150, 2).columns, 2)
    assert.equal(barLayout(1200, 150, 6).columns, 8)
  })

  it('is 1 where not even two bars fit, at the size that fits one', () => {
    assert.deepEqual(barLayout(200, 150, 16), { columns: 1, scale: 1 })
    assert.deepEqual(barLayout(100, 150, 16), { columns: 1, scale: 0.66 })
  })
})
