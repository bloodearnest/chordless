import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { placesOf, readPart } from '../src/js/chart/section-place.ts'

describe('readPart', () => {
  it('reads the bar and the row, and nothing that is not both', () => {
    assert.deepEqual(readPart('9/2'), { bar: 9, row: 2 })
    for (const value of ['', '9', '9/', '0/1', '9/0', '9/2/1', 'a/b', ' 9/2'])
      assert.equal(readPart(value), null, value)
  })
})

describe('placesOf', () => {
  const places = (...parts: string[]) => placesOf(parts.map(readPart))

  it('is the place in the chart for a chart of no lead sheet, and for one in the sheet’s order', () => {
    assert.deepEqual(places(), [])
    assert.deepEqual(places('', '', ''), [0, 1, 2])
    assert.deepEqual(places('1/1', '1/2', '9/1', '10/1'), [0, 1, 2, 3])
  })

  it('is the place on the sheet, whatever order the chart has its parts in', () => {
    assert.deepEqual(places('1/1', '1/2', '10/1', '9/1', '1/3'), [0, 1, 4, 3, 2])
  })

  it('has a section that a person added, or copied, straight after the one it is written after', () => {
    assert.deepEqual(places('', '1/1', '9/1', '', '1/2'), [0, 1, 3, 4, 2])
    assert.deepEqual(places('1/1', '9/1', '1/1', '1/2'), [0, 2, 3, 1])
  })
})
