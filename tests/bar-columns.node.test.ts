import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { barLayout, barRows, needsOf } from '../src/js/bar-columns.ts'

describe('needsOf', () => {
  it('is the width of a typical bar (the 90th percentile) and of the most crowded', () => {
    assert.deepEqual(needsOf([100, 100, 100, 100, 100, 100, 100, 100, 100, 400]), {
      typical: 100,
      max: 400,
    })
    assert.deepEqual(needsOf([120]), { typical: 120, max: 120 })
    assert.deepEqual(needsOf([]), { typical: 0, max: 0 })
  })
})

describe('barLayout', () => {
  const needs = (typical: number, max = typical) => ({ typical, max })

  it('is 4 bars on a phone, if its bars are short, and 2 where they would be too small', () => {
    assert.deepEqual(barLayout(366, needs(99), 16), { columns: 4, barWidth: 91 })
    assert.deepEqual(barLayout(300, needs(99), 16), { columns: 2, barWidth: 99 })
  })

  it('is 4 bars on anything wider, never more, with the width a typical bar needs', () => {
    assert.deepEqual(barLayout(900, needs(99), 16), { columns: 4, barWidth: 99 })
    assert.deepEqual(barLayout(2400, needs(99), 16), { columns: 4, barWidth: 99 })
  })

  it('does not make every bar wide for one crowded bar: it has its chords smaller (to 70%)', () => {
    // (a typical bar needs 99 and a crowded one 300: the bars are 210 wide and the crowded one has its chords at 70%)
    assert.deepEqual(barLayout(900, needs(99, 300), 16), { columns: 4, barWidth: 210 })
  })

  it('goes down to fewer bars where the crowded bar would be smaller than that', () => {
    assert.equal(barLayout(700, needs(99, 400), 16).columns, 2)
    assert.equal(barLayout(300, needs(160, 400), 16).columns, 1)
  })

  it('is not more than the longest section needs: 4 columns for two bars would leave a half-empty line', () => {
    assert.equal(barLayout(1200, needs(99), 4).columns, 4)
    assert.equal(barLayout(1200, needs(99), 2).columns, 2)
    assert.equal(barLayout(1200, needs(99), 6).columns, 4)
  })

  it('is 1 where not even two bars fit, at the width that fits', () => {
    assert.deepEqual(barLayout(200, needs(250), 16), { columns: 1, barWidth: 200 })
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
