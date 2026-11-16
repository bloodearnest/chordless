import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { barLayout, barLines, barRows, fitOf, needsOf, spanOf } from '../src/js/bar-columns.ts'

describe('needsOf', () => {
  it('is the width of a typical bar: the 75th percentile, so a few crowded bars do not decide it', () => {
    assert.equal(needsOf([100, 100, 100, 100, 100, 100, 100, 400, 400, 400]), 100)
    assert.equal(needsOf([120]), 120)
    assert.equal(needsOf([]), 0)
  })
})

describe('barLayout', () => {
  it('is 4 cells on a phone, if its bars are short, at a size a little smaller, and 2 where they would be too small', () => {
    assert.deepEqual(barLayout(366, 99, 16), { columns: 4, scale: 0.92, cell: 91 })
    assert.deepEqual(barLayout(300, 99, 16), { columns: 2, scale: 1, cell: 99 })
  })

  it('is 4 cells on anything wider, never more, a cell as wide as a typical bar needs', () => {
    assert.deepEqual(barLayout(900, 99, 16), { columns: 4, scale: 1, cell: 99 })
    assert.deepEqual(barLayout(2400, 99, 16), { columns: 4, scale: 1, cell: 99 })
  })

  it('is not more than the longest section needs: 4 cells for two bars would leave a half-empty line', () => {
    assert.equal(barLayout(1200, 99, 4).columns, 4)
    assert.equal(barLayout(1200, 99, 2).columns, 2)
    assert.equal(barLayout(1200, 99, 6).columns, 4)
  })

  it('is 1 where not even two cells fit, as wide as there is, with the chords a little smaller to fit', () => {
    assert.deepEqual(barLayout(200, 250, 16), { columns: 1, scale: 0.8, cell: 200 })
  })
})

describe('spanOf and fitOf: a bar that is too long for a cell', () => {
  const layout = { columns: 4, scale: 1, cell: 100 }

  it('takes one cell if its chords fit one, two if not, and four if not two', () => {
    assert.equal(spanOf(99, layout), 1)
    assert.equal(spanOf(100, layout), 1)
    assert.equal(spanOf(114, layout), 1)
    assert.equal(spanOf(118, layout), 2)
    assert.equal(spanOf(200, layout), 2)
    assert.equal(spanOf(228, layout), 2)
    assert.equal(spanOf(232, layout), 4)
  })

  it('never takes more than a line: on a line of two cells, a long bar is the line', () => {
    assert.equal(spanOf(300, { columns: 2, scale: 1, cell: 100 }), 2)
    assert.equal(spanOf(300, { columns: 1, scale: 1, cell: 100 }), 1)
  })

  it('has its chords at full size, unless it is wider than a whole line', () => {
    assert.equal(fitOf(300, layout), 1)
    assert.equal(fitOf(400, layout), 1)
    assert.equal(fitOf(500, layout), 0.8)
    assert.equal(fitOf(900, layout), 0.6)
  })
})

describe('barLines', () => {
  const bar = (barline = 'single', repeatStart = false) => ({ barline, repeatStart })
  const shape = (lines: { span: number }[][]) => lines.map(l => `${l.length}x${l[0]?.span}`)

  it('is the lines of the cells, a cell each, where all the bars fit one', () => {
    const bars = Array.from({ length: 6 }, () => bar())
    assert.deepEqual(shape(barLines(bars, 4, () => 1)), ['4x1', '2x1'])
  })

  it('makes two lines of two bars of a line with a bar that takes two cells: all its bars are two cells', () => {
    const bars = Array.from({ length: 8 }, () => bar())
    const lines = barLines(bars, 4, b => (b === bars[2] ? 2 : 1))
    assert.deepEqual(shape(lines), ['2x2', '2x2', '4x1'])
    assert.equal(lines[1]?.[0]?.bar, bars[2])
  })

  it('makes a line of its own of a bar that takes four, and leaves the bars on either side of it as they were', () => {
    const bars = Array.from({ length: 4 }, () => bar())
    const lines = barLines(bars, 4, b => (b === bars[2] ? 4 : 1))
    assert.deepEqual(shape(lines), ['2x1', '1x4', '1x1'])
    assert.equal(lines[1]?.[0]?.bar, bars[2])
  })

  it('keeps a double bar or a repeat at the end of its line, and splits only within a line', () => {
    const bars = [bar(), bar(), bar('double'), bar(), bar()]
    const lines = barLines(bars, 4, b => (b === bars[1] ? 2 : 1))
    assert.deepEqual(shape(lines), ['2x2', '1x2', '2x1'])
    assert.equal(lines[1]?.[0]?.bar, bars[2])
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
