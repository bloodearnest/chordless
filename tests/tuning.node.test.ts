/** How a guitar is tuned (src/js/chart/tuning.ts), and how that joins the capo */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import * as fc from 'fast-check'
import { PITCHES, pitchSemitones } from '../src/js/chart/instrument-pitch.ts'
import {
  noteToSemitone,
  parseChord,
  plainChord,
  transposeChordBySemitones,
  transposeKeyName,
} from '../src/js/chart/transpose.ts'
import { normalizeTuning, shapesFor, TUNINGS, tuningLabel } from '../src/js/chart/tuning.ts'
import { normalizeCapo } from '../src/js/utils/capo.ts'

describe('tuning', () => {
  test('is standard or down one to five semitones, and standard for anything else', () => {
    assert.deepEqual(
      TUNINGS.map(each => each.semitones),
      [0, 1, 2, 3, 4, 5]
    )
    assert.equal(normalizeTuning(1), 1)
    assert.equal(normalizeTuning('2'), 2)
    assert.equal(normalizeTuning(5), 5)
    assert.equal(normalizeTuning(-1), 0)
    assert.equal(normalizeTuning(6), 0)
    assert.equal(normalizeTuning(1.5), 0)
    assert.equal(normalizeTuning('nope'), 0)
    assert.equal(normalizeTuning(null), 0)
    assert.equal(normalizeTuning(undefined), 0)
  })

  test('is named in words', () => {
    assert.equal(tuningLabel(0), 'Standard (E)')
    assert.equal(tuningLabel(1), 'E♭ standard (-1)')
    assert.equal(tuningLabel(2), 'D standard (-2)')
    assert.equal(tuningLabel(5), 'B standard (-5)')
    assert.equal(tuningLabel('x'), 'Standard (E)')
  })

  test('moves the chords up by the tuning and down by the capo, as one capo and the key to name notes by', () => {
    const key = (semitones: number) => transposeKeyName('G', semitones)
    assert.deepEqual(shapesFor(0, 0, key), { capo: 0, key: '' })
    // (the capo alone is as it was)
    assert.deepEqual(shapesFor(0, 2, key), { capo: 2, key: 'F' })
    // (tuned a half step down, the shapes go up one: the same as a capo at 11)
    assert.deepEqual(shapesFor(1, 0, key), { capo: 11, key: key(1) })
    assert.deepEqual(shapesFor(2, 0, key), { capo: 10, key: 'A' })
    // (and a capo on top of it: tuned a half step down with a capo 2 plays as a capo 1)
    assert.deepEqual(shapesFor(1, 2, key), { capo: 1, key: key(-1) })
    // (the two cancel when they are equal)
    assert.deepEqual(shapesFor(2, 2, key), { capo: 0, key: '' })
  })

  test('takes a capo that is not a fret as none', () => {
    const key = (semitones: number) => transposeKeyName('G', semitones)
    assert.deepEqual(shapesFor(0, -1, key), { capo: 0, key: '' })
    assert.deepEqual(shapesFor(1, 0.4, key), { capo: 11, key: key(1) })
  })
})

describe('shapes for any number of semitones up', () => {
  test('moves the chords by whatever made the shift, as one capo', () => {
    const key = (semitones: number) => transposeKeyName('G', semitones)
    // (an E♭ instrument reads up 9, which is down 3)
    assert.deepEqual(shapesFor(9, 0, key), { capo: 3, key: key(9) })
    // (a B♭ instrument and a guitar tuned a whole step down, together: up 4)
    assert.deepEqual(shapesFor(4, 0, key), { capo: 8, key: key(4) })
    // (and a capo takes from it)
    assert.deepEqual(shapesFor(9, 3, key), { capo: 6, key: key(6) })
    // (up a whole octave is none)
    assert.deepEqual(shapesFor(12, 0, key), { capo: 0, key: '' })
  })
})

/**
 * Over every tuning, instrument pitch and capo (see "Property tests" in docs/TESTING.md): a chord shown as a shape, moved as
 * the chord display moves it, sounds as the song's chord once the tuning, the pitch and the capo are played. Seeded:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/tuning.node.test.ts
 */
describe('shapes, over every tuning, pitch and capo', () => {
  const params = {
    numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
    seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
  }
  const KEYS = [
    'C',
    'G',
    'D',
    'A',
    'E',
    'B',
    'F#',
    'Db',
    'Ab',
    'Eb',
    'Bb',
    'F',
    'Am',
    'Em',
    'F#m',
    'C#m',
    'Dm',
    'Bbm',
  ]
  const ROOTS = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
  const pc = (n: number) => ((n % 12) + 12) % 12

  test('a chord shown as a shape sounds as the song’s chord, named by the scale or plainly, and the capo is a fret', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...KEYS),
        fc.constantFrom(...ROOTS),
        fc.constantFrom('', 'm', '7', 'maj7', 'sus4', 'm7'),
        fc.option(fc.constantFrom(...ROOTS), { freq: 4 }),
        fc.constantFrom(...TUNINGS.map(each => each.semitones)),
        fc.constantFrom(...PITCHES.map(each => each.id)),
        fc.oneof(fc.integer({ min: 0, max: 11 }), fc.double({ min: -3, max: 14, noNaN: true })),
        fc.boolean(),
        (key, root, quality, bass, tuning, pitch, capo, plain) => {
          const up = tuning + pitchSemitones(pitch)
          // (song-display gives it a fret from 0 to 11, as normalizeCapo makes one)
          const shapes = shapesFor(up, normalizeCapo(capo), semitones =>
            transposeKeyName(key, semitones)
          )
          assert.ok(
            Number.isInteger(shapes.capo) && shapes.capo >= 0 && shapes.capo <= 11,
            String(shapes.capo)
          )
          // (as the chord display moves a chord: down by the capo it is given, in the key it is given)
          const chord = `${root}${quality}${bass ? `/${bass}` : ''}`
          const moved = shapes.capo
            ? transposeChordBySemitones(chord, -shapes.capo, shapes.key || null).chord
            : chord
          // (and named plainly, last, if the person wants: F for E♯)
          const shown = plain ? plainChord(moved) : moved
          const parsed = parseChord(shown)
          assert.equal(parsed.extensions, quality, shown)
          // (the shape, played with the capo the person has on and the guitar tuned down, is the chord a semitone
          // count up for the instrument: what a B♭ player reads, or a guitar tuned down plays, is up)
          const played = (note: string) => pc(noteToSemitone(note) + normalizeCapo(capo) - tuning)
          const sounds = (note: string) => pc(noteToSemitone(note) + pitchSemitones(pitch))
          assert.equal(played(parsed.root as string), sounds(root), `${chord} shown as ${shown}`)
          if (bass)
            assert.equal(played(parsed.bass as string), sounds(bass), `${chord} shown as ${shown}`)
        }
      ),
      params
    )
  })

  test('a stored capo that is not a number or text is no capo', () => {
    // (what the weekly run of these properties found, 2026-12-21: Number() threw)
    for (const value of [{ toString: '' }, Object.create(null), Symbol('2'), [2], true, null])
      assert.equal(normalizeCapo(value), 0)
    assert.equal(normalizeCapo('2'), 2)
  })

  test('a capo from anything stored is a whole fret from 0 to 11, and stays one', async () => {
    await fc.assert(
      fc.property(
        fc.oneof(fc.anything(), fc.double(), fc.integer({ min: -5, max: 20 }).map(String)),
        value => {
          const fret = normalizeCapo(value)
          assert.ok(
            Number.isInteger(fret) && fret >= 0 && fret <= 11,
            `${fc.stringify(value)} is ${fret}`
          )
          assert.equal(normalizeCapo(fret), fret)
        }
      ),
      params
    )
  })
})
