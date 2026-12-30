import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markedFromPdf, readMarks } from '../src/js/import/pdf-chart.ts'

test('a chart says that it was read from a PDF, and which lines are not sure, and is the same without', () => {
  const chart = '{title: A}\n\n[G]one two\nG C hold D\n[C]a�b\n'
  const marked = markedFromPdf(chart, ['G C hold D', 'a�b'])
  assert.notEqual(marked, chart)
  assert.deepEqual(readMarks(marked), {
    chordpro: chart,
    fromPdf: true,
    songSelect: false,
    unsure: ['G C hold D', '[C]a�b'],
  })
})

test('it says when SongSelect printed the PDF', () => {
  const marked = markedFromPdf('[G]one', [], { songSelect: true })
  assert.deepEqual(readMarks(marked), {
    chordpro: '[G]one',
    fromPdf: true,
    songSelect: true,
    unsure: [],
  })
})

test('a chart that did not come from a PDF is as it was', () => {
  assert.deepEqual(readMarks('{title: A}\n'), {
    chordpro: '{title: A}\n',
    fromPdf: false,
    songSelect: false,
    unsure: [],
  })
})
