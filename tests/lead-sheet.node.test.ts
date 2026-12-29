/** A lead sheet's range, and how it was read, from its melody (src/js/import/lead-sheet.ts) */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Step } from '../src/js/chart/pitch.ts'
import { chartWithLeadSheet, readOfMelody } from '../src/js/import/lead-sheet.ts'
import type { ScoreEvent } from '../src/js/score/score.ts'
import { bar, melodyOf, note, rest } from './score-build.ts'

/** A note sung to `syllable`, or none; `cue` for a small one */
const sung = (step: Step, octave: number, syllable = '', cue = false) =>
  note(step, octave, { syllables: [syllable], cue })
/** A measure of a sheet in F (one flat), by the number the sheet prints */
const at = (number: number, events: ScoreEvent[]) => bar(events, { number, fifths: -1 })

test('the range of the sung notes, what was left out, and the bars of the two ends', () => {
  const read = readOfMelody(
    melodyOf(null, [
      // (a pickup, numbered 0 as the sheet prints it)
      at(0, [sung('C', 2, '', true), sung('C', 2, '', true)]),
      at(1, [sung('D', 4, 'Ho'), rest({ start: 1 }), sung('A', 5, 'ly')]),
      at(2, [sung('D', 4, 'ho'), sung('A', 5, 'ly')]),
      at(3, [sung('C', 6)]),
    ])
  )
  assert.deepEqual(read, {
    low: 62,
    high: 81,
    keySignature: -1,
    notes: 4,
    instrumental: 2,
    unsung: 1,
    bars: 4,
    lowAt: 1,
    highAt: 1,
  })
})

test('no range from a sheet with no sung note', () => {
  assert.equal(readOfMelody(melodyOf(null, [at(1, [sung('C', 4, '', true)])])), null)
  assert.equal(readOfMelody(melodyOf(null, [])), null)
})

test('the score read comes back, in whatever key it is in, where it has a melody to speak of', async () => {
  const melody = melodyOf(null, [at(1, [sung('D', 4, 'Ho'), sung('A', 5, 'ly')])])
  const pdf = new ArrayBuffer(8)
  const read = async () => melody

  const inKey = await chartWithLeadSheet('{title: T}\n{key: F}\n\n[F]Hello', pdf, read)
  assert.equal(inKey.outcome, 'read')
  assert.equal(inKey.sheet, melody)

  // (in another key than the chart, the notes are not the chart's, and the sheet is still the song's)
  const other = await chartWithLeadSheet('{title: T}\n{key: D}\n\n[D]Hello', pdf, read)
  assert.equal(other.outcome, 'other-key')
  assert.equal(other.notes, undefined)
  assert.equal(other.sheet, melody)

  // (a chart with a range of its own keeps it)
  const ranged = await chartWithLeadSheet(
    '{title: T}\n{key: F}\n{x_chordless_range: D4-A5}\n\n[F]Hello',
    pdf,
    read
  )
  assert.equal(ranged.outcome, undefined)
  assert.equal(ranged.sheet, melody)
})

test('no score comes back from a sheet with no melody, one that cannot be read, or none at all', async () => {
  const pdf = new ArrayBuffer(8)
  const instrumental = melodyOf(null, [at(1, [sung('C', 4, '', true)])])
  const none = await chartWithLeadSheet(
    '{title: T}\n{key: F}\n[F]Hello',
    pdf,
    async () => instrumental
  )
  assert.equal(none.outcome, 'no-melody')
  assert.equal(none.sheet, undefined)
  const broken = await chartWithLeadSheet('{title: T}\n{key: F}\n[F]Hello', pdf, async () => {
    throw new Error('unreadable')
  })
  assert.equal(broken.outcome, 'unreadable')
  assert.equal(broken.sheet, undefined)
  const absent = await chartWithLeadSheet('{title: T}\n{key: F}\n[F]Hello', pdf, async () => null)
  assert.equal(absent.outcome, 'no-melody')
  assert.equal(
    (await chartWithLeadSheet('{title: T}\n[F]Hello', pdf, async () => null)).sheet,
    undefined
  )
  assert.equal((await chartWithLeadSheet('x', 'not a pdf', async () => null)).sheet, undefined)
})

test('a chart that has its range keeps it when the sheet cannot be read, and says nothing of it', async () => {
  const read = await chartWithLeadSheet(
    '{title: T}\n{key: F}\n{x_chordless_range: D4-A5}\n[F]Hello',
    new ArrayBuffer(8),
    async () => {
      throw new Error('unreadable')
    }
  )
  assert.deepEqual(read, {
    chordproText: '{title: T}\n{key: F}\n{x_chordless_range: D4-A5}\n[F]Hello',
  })
})
