/** What is in a section, and so how it is best shown (src/js/chart/section-content.ts) */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chordsAndWords, openModeOf, suits } from '../src/js/chart/section-content.ts'
import type { ChartLine, ChartSection } from '../src/js/data-types.ts'

const line = (...segments: [chord: string, lyrics: string][]): ChartLine => ({
  segments: segments.map(([chord, lyrics]) => ({ chord, lyrics })),
})
const section = (lines: ChartLine[], more: Partial<ChartSection> = {}): ChartSection => ({
  type: 'section',
  label: 'Verse',
  lines,
  ...more,
})
const CHORDS = line(['G', ''], ['C', ' '])
const WORDS = line(['', 'Just words'])
const BOTH = line(['G', 'Amazing '], ['C', 'grace'])

test('a section with only chords is best shown as them, one with only words as those, and any other whole', () => {
  assert.equal(suits(section([CHORDS])), 'lyrics')
  assert.equal(suits(section([WORDS])), 'chords')
  assert.equal(suits(section([BOTH])), 'none')
  assert.equal(suits(section([CHORDS, WORDS])), 'none')
  assert.equal(suits(section([])), 'none')
})

test('one whose words are not the song’s is best shown as its chords, if it has any', () => {
  assert.equal(suits(section([BOTH], { chordsOnly: true })), 'lyrics')
  assert.equal(suits(section([WORDS], { chordsOnly: true })), 'chords')
})

test('a section opens to all of it, or to its chords where its words are not the song’s', () => {
  assert.equal(openModeOf(section([BOTH])), 'none')
  assert.equal(openModeOf(section([CHORDS])), 'none')
  assert.equal(openModeOf(section([BOTH], { chordsOnly: true })), 'lyrics')
})

test('a line with nothing in it has no chords and no words', () => {
  assert.deepEqual(chordsAndWords([{} as ChartLine, line()]), { chords: false, words: false })
})
