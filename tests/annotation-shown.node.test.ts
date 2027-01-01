/**
 * Annotations as they are drawn: placed on sections, lines and bars (src/js/annotations/shown.ts), and where each is in the view a section is
 * shown in (views.ts).
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { barAnchor, lineAnchor, sectionAnchor } from '../src/js/annotations/anchor.ts'
import { annotationsBySection } from '../src/js/annotations/shown.ts'
import { noSources, putAnnotation } from '../src/js/annotations/store.ts'
import { annotationsInView, barsOfLines, type SectionView } from '../src/js/annotations/views.ts'
import type { PlacedBar } from '../src/js/chart/section-bars.ts'
import type { ChartLine, ChartSection } from '../src/js/data-types.ts'
import { makeAnnotation } from './builders.ts'

const line = (...parts: [string, string][]): ChartLine => ({
  segments: parts.map(([chord, lyrics]) => ({ chord, lyrics })),
})
const shown = (id: string, shared = false) => ({ id, text: id, shared })
const sections: ChartSection[] = [
  { type: 'section', label: 'Verse', lines: [line(['C', 'Amazing '], ['G', 'grace how sweet'])] },
  { type: 'section', label: 'Chorus', lines: [line(['', 'Oh how']), line(['D', 'free'])] },
]

test('annotations are placed on titles, lines, the song and (when their place is gone) the song, marked', () => {
  let s = putAnnotation(noSources(), makeAnnotation('title', sectionAnchor(sections, 1)), 'shared')
  s = putAnnotation(s, makeAnnotation('spot', lineAnchor(sections, 1, 1)), 'private')
  s = putAnnotation(s, makeAnnotation('hit', barAnchor(sections, 1, 2)), 'private')
  s = putAnnotation(s, makeAnnotation('whole', { kind: 'song' }), 'private')
  s = putAnnotation(
    s,
    makeAnnotation('lost', { kind: 'section', label: 'Bridge', nth: 0 }),
    'private'
  )
  const placed = annotationsBySection(sections, s)
  assert.deepEqual(placed.sections[1].title, [shown('title', true)])
  assert.deepEqual(placed.sections[1].lines, [{ line: 1, annotation: shown('spot') }])
  assert.deepEqual(placed.sections[1].bars, [{ bar: 2, annotation: shown('hit') }])
  assert.deepEqual(placed.sections[0], { title: [], lines: [], bars: [] })
  assert.deepEqual(placed.song, [shown('whole'), { ...shown('lost'), orphan: true }])
})

test('annotations can be left out by who they are from, and drawings are not drawn yet', () => {
  let s = putAnnotation(noSources(), makeAnnotation('team', { kind: 'song' }), 'shared')
  s = putAnnotation(s, makeAnnotation('mine', { kind: 'song' }), 'private')
  s = putAnnotation(
    s,
    { ...makeAnnotation('ink', { kind: 'song' }), body: { kind: 'ink', strokes: [], w: 1, h: 1 } },
    'private'
  )
  assert.deepEqual(
    annotationsBySection(sections, s).song.map(n => n.id),
    ['team', 'mine']
  )
  assert.deepEqual(
    annotationsBySection(sections, s, { shared: false, mine: true }).song.map(n => n.id),
    ['mine']
  )
  assert.deepEqual(
    annotationsBySection(sections, s, { shared: true, mine: false }).song.map(n => n.id),
    ['team']
  )
})

/** The bars of a grid from the sheet's bar 4 on, each with these chords */
const bars = (...chords: string[]): PlacedBar[] =>
  chords.map((names, i) => ({
    measure: 4 + i,
    chords: names
      .split(' ')
      .filter(Boolean)
      .map((text, beat) => ({ beat, text, how: 'exact' as const, sheet: text })),
    beats: 4,
    beatType: 4,
    barline: 'single',
    repeatStart: false,
    ending: null,
    section: null,
  }))

test('a line starts in the bar of its first chord, taken in order, whatever one of the two has more of', () => {
  const lines = [
    line(['C', 'Amazing '], ['G', 'grace']),
    line(['', 'how sweet']),
    line(['', 'the '], ['C', 'sound'], ['F', '']),
    line(['G', 'that saved']),
  ]
  assert.deepEqual(barsOfLines(lines, bars('C', 'G', 'C F', 'G')), [0, null, 2, 3])
  // (a pickup the chart has no chord for, one the grid has not, and a chord that is another in it)
  assert.deepEqual(barsOfLines(lines, bars('D', 'C', 'G', 'C F', 'G')), [1, null, 3, 4])
  assert.deepEqual(barsOfLines(lines, bars('G', 'C F', 'G')), [0, null, 1, 2])
  assert.deepEqual(barsOfLines(lines, bars('C', 'G', 'Am F', 'G')), [0, null, 2, 3])
  // (the last chord going on, which is no chord of its bar, and the silence of a pickup)
  const silent = bars('C', 'G')
  silent[0]?.chords.unshift({ beat: 0, text: 'N.C.', how: 'exact' })
  assert.deepEqual(barsOfLines(lines.slice(0, 1), silent), [0])
  assert.deepEqual(barsOfLines(lines, []), [null, null, null, null])
})

const LINES = [
  line(['C', 'Amazing '], ['G', 'grace']),
  line(['', 'how sweet']),
  line(['F', 'the sound']),
]
const BARS = bars('C', 'G', 'F', 'F')

/** Where each annotation is in a view: by its text, the place, or 'title' */
function whereIn(
  view: SectionView,
  { lines = LINES, grid = BARS, on = [], over = [] }: { lines?: ChartLine[]; grid?: PlacedBar[]; on?: number[]; over?: number[] } // biome-ignore format: one line
) {
  const { title, at } = annotationsInView(
    {
      title: [],
      lines: on.map(each => ({ line: each, annotation: shown(`line ${each}`) })),
      bars: over.map(each => ({ bar: each, annotation: shown(`bar ${each}`) })),
    },
    view,
    { lines, bars: grid, firstBar: 4 }
  )
  const places = [...at].flatMap(([place, notes]) => notes.map(({ id }) => [id, place]))
  return Object.fromEntries([...places, ...title.map(({ id }) => [id, 'title'])])
}

test('an annotation on a line is over the bar the line starts in, and one on a bar is on the line that bar is in', () => {
  const both = { on: [0, 2], over: [1, 2, 3] }
  assert.deepEqual(whereIn('lines', both), {
    'line 0': 0,
    'line 2': 2,
    'bar 1': 0,
    'bar 2': 2,
    'bar 3': 2,
  })
  assert.deepEqual(whereIn('bars', both), {
    'line 0': 0,
    'line 2': 2,
    'bar 1': 1,
    'bar 2': 2,
    'bar 3': 3,
  })
})

test('one that has no place in a view is with the section’s own', () => {
  // (a line with no chord has no bar, nor has a section with no sheet; a line that is not there; a bar the sheet has not, or before any line)
  assert.deepEqual(whereIn('bars', { on: [1, 9], over: [9, -1] }), {
    'line 1': 'title',
    'line 9': 'title',
    'bar 9': 'title',
    'bar -1': 'title',
  })
  assert.deepEqual(whereIn('lines', { on: [1, 9], over: [0], grid: [] }), {
    'line 1': 1,
    'line 9': 'title',
    'bar 0': 'title',
  })
  assert.deepEqual(whereIn('lines', { over: [0], lines: [line(['F', 'the sound'])] }), {
    'bar 0': 'title',
  })
  assert.deepEqual(whereIn('lines', { on: [0], lines: [{ segments: [] }] }), { 'line 0': 'title' })
  assert.deepEqual(whereIn('neither', { on: [0], over: [0] }), {
    'line 0': 'title',
    'bar 0': 'title',
  })
})

test('whatever the chart and the sheet, every annotation is drawn once in every view, and lines start in the order they are in', async () => {
  const chord = fc.constantFrom('C', 'G', 'F', 'Am', 'x')
  const linesArb = fc.array(
    fc
      .array(chord, { maxLength: 3 })
      .map(chords => line(...chords.map((c): [string, string] => [c, 'la'])))
  )
  const barsArb = fc.array(fc.array(chord, { maxLength: 3 }).map(chords => chords.join(' ')))
  const places = fc.uniqueArray(fc.integer({ min: -1, max: 12 }))
  await fc.assert(
    fc.property(
      linesArb,
      barsArb.map(chords => bars(...chords)),
      places,
      places,
      (lines, grid, on, over) => {
        for (const view of ['lines', 'bars', 'neither'] as const) {
          const drawn = whereIn(view, { lines, grid, on, over })
          assert.equal(Object.keys(drawn).length, on.length + over.length)
          const most = view === 'lines' ? lines.length : grid.length
          for (const place of Object.values(drawn))
            assert.ok(place === 'title' || (Number(place) >= 0 && Number(place) < most))
        }
        const starts = barsOfLines(lines, grid).filter(bar => bar !== null)
        assert.deepEqual(
          starts,
          starts.toSorted((a, b) => a - b)
        )
      }
    )
  )
})
