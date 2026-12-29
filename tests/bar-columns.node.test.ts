import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  barLayout,
  barLines,
  barRows,
  fitOf,
  forgetGrid,
  needsOf,
  reportSize,
  spanOf,
  squeezeOf,
} from '../src/js/chart/bar-columns.ts'

describe('needsOf', () => {
  it('is the width of a typical bar: the 75th percentile, so a few crowded bars do not decide it', () => {
    assert.equal(needsOf([100, 100, 100, 100, 100, 100, 100, 400, 400, 400]), 100)
    assert.equal(needsOf([120]), 120)
    assert.equal(needsOf([]), 0)
  })
})

describe('barLayout', () => {
  it('has the chords at full size when there is no bar yet to measure', () => {
    assert.deepEqual(barLayout(400, 0, 4), { columns: 4, scale: 1, cell: 100 })
  })

  it('is 4 cells on a phone, if its bars are short, at a size a little smaller, and 2 where they would be too small', () => {
    assert.deepEqual(barLayout(366, 99, 16), { columns: 4, scale: 0.92, cell: 91 })
    assert.deepEqual(barLayout(300, 99, 16), { columns: 2, scale: 1, cell: 99 })
  })

  it('is 4 cells on anything wider, never more, a cell as wide as a typical bar needs', () => {
    assert.deepEqual(barLayout(900, 99, 16), { columns: 4, scale: 1, cell: 99 })
    assert.deepEqual(barLayout(2400, 99, 16), { columns: 4, scale: 1, cell: 99 })
    // (a page whose widest bar is no wider than a typical one is not made wider)
    assert.equal(barLayout(2400, 99, 16, 99).cell, 99)
  })

  it('makes a cell wider, where the line has room, for the widest bar of the page to fit one, and not by more than a bar and a half', () => {
    // (a bar of two chords, twice a typical one: a cell for it squeezed to 80%, so a section of them has four bars to a line, not two)
    const wide = barLayout(845, 121, 16, 196)
    assert.deepEqual(wide, { columns: 4, scale: 1, cell: 157 })
    assert.equal(spanOf(196, wide), 1)
    assert.equal(spanOf(196, barLayout(845, 121, 16)), 2)
    // (a bar of three, which would need more than that, takes two cells; and never a cell wider than the line has room for)
    assert.equal(barLayout(845, 121, 16, 315).cell, 194)
    assert.equal(spanOf(315, barLayout(845, 121, 16, 315)), 2)
    assert.equal(barLayout(300, 121, 16, 315).cell, 150)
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

describe('spanOf, squeezeOf and fitOf: a bar that is too long for a cell', () => {
  const layout = { columns: 4, scale: 1, cell: 100 }

  it('takes one cell if its chords fit one, squeezed a little (to 80%), and two if not: never more than two', () => {
    assert.equal(spanOf(99, layout), 1)
    assert.equal(spanOf(100, layout), 1)
    assert.equal(spanOf(125, layout), 1)
    assert.equal(spanOf(126, layout), 2)
    assert.equal(spanOf(500, layout), 2)
  })

  it('takes the whole line, if that is only one cell, or two', () => {
    assert.equal(spanOf(300, { columns: 2, scale: 1, cell: 100 }), 2)
    assert.equal(spanOf(300, { columns: 1, scale: 1, cell: 100 }), 1)
  })

  it('has its chords squeezed across to fit its cells, and not at all where they fit', () => {
    assert.equal(squeezeOf(100, layout, 1), 1)
    assert.equal(squeezeOf(125, layout, 1), 0.8)
    assert.equal(squeezeOf(200, layout, 2), 1)
    assert.equal(squeezeOf(250, layout, 2), 0.8)
  })

  it('never squeezes a chord to less than 70%', () => {
    assert.equal(squeezeOf(400, layout, 2), 0.7)
  })

  it('has its chords smaller only where even squeezed they do not fit: five chords in a bar', () => {
    assert.equal(fitOf(250, layout, 2), 1)
    assert.equal(fitOf(300, layout, 2), 0.95)
    assert.equal(fitOf(900, layout, 2), 0.6)
  })
})

describe('barLines', () => {
  const bar = (barline = 'single', repeatStart = false) => ({ barline, repeatStart })
  const shape = (lines: { span: number }[][]) => lines.map(l => `${l.length}x${l[0]?.span}`)

  it('is the lines of the cells, a cell each, in a section whose bars all fit one', () => {
    const bars = Array.from({ length: 6 }, () => bar())
    assert.deepEqual(shape(barLines(bars, 4, 1)), ['4x1', '2x1'])
  })

  it('is lines of two bars of two cells for the whole section, where its bars take two: every line has the same number', () => {
    const bars = Array.from({ length: 7 }, () => bar())
    assert.deepEqual(shape(barLines(bars, 4, 2)), ['2x2', '2x2', '2x2', '1x2'])
  })

  it('keeps a double bar or a repeat at the end of its line, and splits only within a line', () => {
    const bars = [bar(), bar(), bar('double'), bar(), bar()]
    const lines = barLines(bars, 4, 2)
    assert.deepEqual(shape(lines), ['2x2', '1x2', '2x2'])
    assert.equal(lines[1]?.[0]?.bar, bars[2])
  })

  it('is a line of a bar on a line of two cells, where the bars take two', () => {
    assert.deepEqual(
      shape(
        barLines(
          Array.from({ length: 3 }, () => bar()),
          2,
          2
        )
      ),
      ['1x2', '1x2', '1x2']
    )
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

describe('the page’s layout from the grids on it', () => {
  const tick = () => new Promise(done => setTimeout(done, 0))
  const grid = () => {
    const seen: { columns: number; cell: number }[] = []
    return { seen, setLayout: (layout: { columns: number; cell: number }) => seen.push(layout) }
  }

  it('is made of the grids that have a width: one that is not on a screen (the paper of a print) says nothing, and is not asked', async () => {
    const shown = grid()
    const paper = grid()
    reportSize(shown, { needs: [96], width: 800, longest: 8, sig: false })
    reportSize(paper, { needs: [96], width: 0, longest: 8, sig: false })
    await tick()
    assert.equal(shown.seen.at(-1)?.columns, 4)
    assert.deepEqual(paper.seen, [])
    // (it did not make the page one column wide: the smallest width is the shown grid's, not 0)
    forgetGrid(shown)
  })

  it('forgets a grid that had a width and has none now', async () => {
    const was = grid()
    const other = grid()
    reportSize(was, { needs: [96], width: 100, longest: 8, sig: false })
    reportSize(other, { needs: [96], width: 800, longest: 8, sig: false })
    await tick()
    assert.equal(other.seen.at(-1)?.columns, 1)
    reportSize(was, { needs: [96], width: 0, longest: 8, sig: false })
    // (another report is what asks for the layout again: the one that is left)
    reportSize(other, { needs: [96, 96], width: 800, longest: 8, sig: false })
    await tick()
    assert.equal(other.seen.at(-1)?.columns, 4)
    forgetGrid(other)
  })
})
