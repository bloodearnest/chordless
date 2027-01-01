/**
 * Notes and keys as numbers (src/js/chart/pitch.ts), over every note and key (see "Property tests" in docs/TESTING.md). What is
 * true of each, worked out here from the scale and not from the code:
 * - a note named in a key reads back as the same note, octave and all;
 * - the seven notes of a key's scale are named with seven different letters (G major has F♯, never G♭);
 * - a key signature's sharps or flats make exactly its major key's scale, and a key's own tonic is spelled as its signature has it;
 * - a key matches its own signature, and only that one (twelve fifths round);
 * - the step from one key to another is the nearest way round, and lands on that key.
 *
 * Seeded, so every run is the same. To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/pitch.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import {
  describeSignature,
  fifthsOfKey,
  keyAlters,
  midiOf,
  noteName,
  parseKey,
  STEPS,
  type Step,
  semitonesBetween,
  signatureMatchesKey,
} from '../src/js/chart/pitch.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261211),
}

const WHITE: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10]
const pc = (n: number) => ((n % 12) + 12) % 12

/** Every key with at most seven sharps or flats, major and minor */
const MAJORS = 'Cb Gb Db Ab Eb Bb F C G D A E B F# C#'.split(' ')
const MINORS = 'Abm Ebm Bbm Fm Cm Gm Dm Am Em Bm F#m C#m G#m D#m A#m'.split(' ')
const KEYS = [...MAJORS, ...MINORS]
const keyArb = fc.constantFrom(...KEYS)

/** A note's name read: its letter, its sharps or flats, its octave */
function readName(name: string): { step: Step; alter: number; octave: number } {
  const m = /^([A-G])(#{0,2}|b{0,2}|♯|♭)(-?\d+)$/.exec(name)
  assert.ok(m, `not a note name: ${name}`)
  const accidentals = m[2] as string
  const alter =
    accidentals.startsWith('#') || accidentals === '♯' ? accidentals.length : -accidentals.length
  return { step: m[1] as Step, alter: accidentals ? alter : 0, octave: Number(m[3]) }
}
const tonicOf = (key: string) => {
  const parsed = parseKey(key)
  assert.ok(parsed, key)
  return { ...parsed, pc: pc(WHITE[parsed.step] + parsed.alter) }
}

test('a note goes up a semitone with a sharp, and an octave with its octave', async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom(...STEPS),
      fc.integer({ min: -2, max: 2 }),
      fc.integer({ min: -1, max: 9 }),
      (step, alter, octave) => {
        assert.equal(midiOf(step, alter + 1, octave), midiOf(step, alter, octave) + 1)
        assert.equal(midiOf(step, alter, octave + 1), midiOf(step, alter, octave) + 12)
        assert.equal(pc(midiOf(step, alter, octave)), pc(WHITE[step] + alter))
      }
    ),
    params
  )
  assert.equal(midiOf('C', 0, 4), 60)
})

test('a note named in any key reads back as the same note, octave and all', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 12, max: 120 }), keyArb, (midi, key) => {
      const name = noteName(midi, key)
      const { step, alter, octave } = readName(name)
      assert.equal(midiOf(step, alter, octave), midi, `${midi} in ${key} is ${name}`)
    }),
    params
  )
})

test('with plain names, a note reads back as the same note, and is never E♯, B♯, F♭ or C♭', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 12, max: 120 }), keyArb, (midi, key) => {
      const scale = noteName(midi, key)
      const plain = noteName(midi, key, 'plain')
      const { step, alter, octave } = readName(plain)
      assert.equal(midiOf(step, alter, octave), midi, `${midi} in ${key} is ${plain}`)
      assert.doesNotMatch(plain, /^(E#|B#|Fb|Cb)/, `${midi} in ${key}`)
      // (the same name as the scale's, but for those four)
      if (!/^(E#|B#|Fb|Cb)/.test(scale)) assert.equal(plain, scale)
    }),
    params
  )
  assert.equal(noteName(65, 'F#', 'plain'), 'F4')
  assert.equal(noteName(60, 'C#', 'plain'), 'C4')
  assert.equal(noteName(71, 'Abm', 'plain'), 'B4')
})

test('the seven notes of a key’s scale are named with seven different letters', () => {
  for (const key of KEYS) {
    const tonic = tonicOf(key)
    const scale = tonic.minor ? MINOR_SCALE : MAJOR_SCALE
    const names = scale.map(step => noteName(60 + pc(tonic.pc + step), key))
    const letters = names.map(name => readName(name).step)
    assert.equal(new Set(letters).size, 7, `${key}: ${names.join(' ')}`)
    // (and from the tonic's own letter, in order)
    assert.equal(letters[0], tonic.step, `${key}: ${names.join(' ')}`)
  }
})

test('a key signature’s sharps or flats make exactly the scale of its major key, and spell its tonic', () => {
  for (const [at, major] of MAJORS.entries()) {
    const fifths = at - 7
    const alters = keyAlters(fifths)
    assert.equal(Object.values(alters).filter(Boolean).length, Math.abs(fifths), major)
    const tonic = tonicOf(major)
    const made = new Set(STEPS.map(step => pc(WHITE[step] + alters[step])))
    assert.deepEqual(made, new Set(MAJOR_SCALE.map(step => pc(tonic.pc + step))), major)
    assert.equal(alters[tonic.step], tonic.alter, `${major}'s tonic in its signature`)
    assert.equal(fifthsOfKey(major), fifths, major)
    assert.equal(fifthsOfKey(MINORS[at] as string), fifths, MINORS[at])
    assert.match(
      describeSignature(fifths),
      new RegExp(`\\(${major} major or ${MINORS[at]?.replace(/m$/, '')} minor\\)`)
    )
  }
})

test('a key matches its own signature, twelve fifths round, and no other', async () => {
  await fc.assert(
    fc.property(keyArb, fc.integer({ min: -14, max: 14 }), (key, signature) => {
      const fifths = fifthsOfKey(key) as number
      assert.equal(
        signatureMatchesKey(signature, key),
        pc(signature - fifths) === 0,
        `${signature} for ${key}`
      )
    }),
    params
  )
})

test('the step from one key to another is the nearest way round, and lands on it', async () => {
  await fc.assert(
    fc.property(keyArb, keyArb, (from, to) => {
      const n = semitonesBetween(from, to)
      assert.ok(n >= -6 && n <= 5, `${from} to ${to} is ${n}`)
      assert.equal(pc(tonicOf(from).pc + n), tonicOf(to).pc, `${from} to ${to} is ${n}`)
    }),
    params
  )
})

test('a note is named by its place in the key, with the octave of its letter', () => {
  // (found by the property above: these were F4, C4, G♭4, E4 and B4, by the key's sharps or flats)
  assert.equal(noteName(65, 'F#'), 'E#4')
  assert.equal(noteName(60, 'C#'), 'B#3')
  assert.equal(noteName(66, 'G#m'), 'F#4')
  assert.equal(noteName(64, 'Cb'), 'Fb4')
  assert.equal(noteName(71, 'Abm'), 'Cb5')
  // (and a note outside the scale as the rule names it: ♭7 in C, ♯4 in G)
  assert.equal(noteName(70, 'C'), 'Bb4')
  assert.equal(noteName(73, 'G'), 'C#5')
  // (a theoretical key, which would need a double sharp, names that note by its sharps: C𝄪 in D♯ major is D; and what is
  // not a key, by sharps)
  assert.equal(noteName(62, 'D#'), 'D4')
  assert.equal(noteName(60, 'D#'), 'B#3')
  assert.equal(noteName(61, 'H'), 'C#4')
})
