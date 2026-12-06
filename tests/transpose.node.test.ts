/**
 * Transposing, checked over thousands of generated chords, keys and charts rather than the few a
 * person thought of (see "Property tests" in docs/TESTING.md). Each test states something that must
 * hold for every input; a failure prints the smallest input fast-check found, and the seed and path
 * to replay it.
 *
 * Seeded, so every run is the same (a flaky check is no check). To look further:
 *   CHORDLESS_FUZZ_RUNS=20000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/transpose.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import type { ParsedChart } from '../src/js/data-types.ts'
import {
  convertChordToNashville,
  convertNashvilleChordToStandard,
  getKeyOffset,
  isNashvilleChord,
  noteToSemitone,
  parseChord,
  transposeChord,
  transposeChordBySemitones,
  transposeKeyName,
  transposeSong,
} from '../src/js/transpose.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 1000),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261206),
}

const pitchClass = (note: string) => noteToSemitone(note)
const mod12 = (n: number) => ((n % 12) + 12) % 12

const MAJOR_KEYS = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F#',
  'C#',
  'F',
  'Bb',
  'Eb',
  'Ab',
  'Db',
  'Gb',
  'Cb',
]
const MINOR_KEYS = ['Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm'] // biome-ignore format: one line
const KEYS = [...MAJOR_KEYS, ...MINOR_KEYS]

const keyArb = fc.constantFrom(...KEYS)
const semitonesArb = fc.integer({ min: -30, max: 30 })
const noteArb = fc
  .tuple(fc.constantFrom('A', 'B', 'C', 'D', 'E', 'F', 'G'), fc.constantFrom('', '#', 'b'))
  .map(([letter, accidental]) => letter + accidental)
const EXTENSIONS = ['', 'm', '7', 'maj7', 'm7', 'sus4', 'sus2', 'add9', '2', '5', 'dim', 'aug', '9', 'm7b5', '7(#9)', 'M7', '6', '4(add2)'] // biome-ignore format: one line
const extensionArb = fc.constantFrom(...EXTENSIONS)

interface Chord {
  root: string
  ext: string
  bass: string | null
  wrapped: boolean
  text: string
}

const chordArb: fc.Arbitrary<Chord> = fc
  .record({
    root: noteArb,
    ext: extensionArb,
    bass: fc.option(noteArb, { nil: null }),
    wrapped: fc.boolean(),
  })
  .map(c => {
    const core = `${c.root}${c.ext}${c.bass ? `/${c.bass}` : ''}`
    return { ...c, text: c.wrapped ? `(${core})` : core }
  })

/** The chord's notes and extension, taken apart again (so a test never trusts what it is checking) */
function split(text: string) {
  const parsed = parseChord(text)
  assert.ok(parsed.isValid && !parsed.isSpecial, `${text} should be a chord`)
  return parsed
}

test('a chord moved by n semitones has its root and bass n semitones higher, and all else the same', () => {
  fc.assert(
    fc.property(chordArb, semitonesArb, fc.option(keyArb, { nil: null }), (chord, n, target) => {
      const out = split(transposeChordBySemitones(chord.text, n, target).chord)
      assert.equal(pitchClass(out.root as string), mod12(pitchClass(chord.root) + n))
      assert.equal(out.extensions, chord.ext)
      assert.equal(out.wrapperPrefix + out.wrapperSuffix, chord.wrapped ? '()' : '')
      if (chord.bass) {
        assert.equal(pitchClass(out.bass as string), mod12(pitchClass(chord.bass) + n))
      } else {
        assert.equal(out.bass, null)
      }
    }),
    params
  )
})

test('moving a chord up n and down n again brings back the same sounds (not always the same spelling)', () => {
  fc.assert(
    fc.property(chordArb, semitonesArb, keyArb, keyArb, (chord, n, up, down) => {
      const there = transposeChordBySemitones(chord.text, n, up).chord
      const back = split(transposeChordBySemitones(there, -n, down).chord)
      assert.equal(pitchClass(back.root as string), pitchClass(chord.root))
      assert.equal(back.extensions, chord.ext)
      if (chord.bass) assert.equal(pitchClass(back.bass as string), pitchClass(chord.bass))
    }),
    params
  )
})

test('a whole number of octaves (12 semitones) changes no sound', () => {
  fc.assert(
    fc.property(chordArb, fc.integer({ min: -3, max: 3 }), keyArb, (chord, octaves, target) => {
      const out = split(transposeChordBySemitones(chord.text, octaves * 12, target).chord)
      assert.equal(pitchClass(out.root as string), pitchClass(chord.root))
    }),
    params
  )
})

test('moves compose: n then m sounds as n + m', () => {
  fc.assert(
    fc.property(chordArb, semitonesArb, semitonesArb, keyArb, (chord, n, m, target) => {
      const twice = transposeChordBySemitones(
        transposeChordBySemitones(chord.text, n, target).chord,
        m,
        target
      ).chord
      const once = transposeChordBySemitones(chord.text, n + m, target).chord
      assert.equal(pitchClass(split(twice).root as string), pitchClass(split(once).root as string))
    }),
    params
  )
})

test('moving a chord from one key to another moves it by the distance between their tonics', () => {
  fc.assert(
    fc.property(chordArb, keyArb, keyArb, (chord, from, to) => {
      const out = split(transposeChord(chord.text, from, to).chord)
      const shift = getKeyOffset(from, to)
      assert.equal(pitchClass(out.root as string), mod12(pitchClass(chord.root) + shift))
      assert.equal(out.extensions, chord.ext)
    }),
    params
  )
})

test("a chord that is in a major key is spelled with that key's sharps or flats, never the other", () => {
  // The notes of the major scale: a chart in Eb has no G# or D# in it, and one in E has no Ab.
  const scale = [0, 2, 4, 5, 7, 9, 11]
  const flatMajor = ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']
  const sharpMajor = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#']
  fc.assert(
    fc.property(
      fc.constantFrom(...MAJOR_KEYS),
      fc.constantFrom(...scale),
      fc.constantFrom('A', 'B', 'C', 'D', 'E', 'F', 'G'), // (a note written with # or b keeps that: it is the one a person chose)
      (target, degree, from) => {
        const semitones = mod12(pitchClass(target) + degree - pitchClass(from))
        const out = transposeChordBySemitones(from, semitones, target).chord
        if (flatMajor.includes(target)) assert.ok(!out.includes('#'), `${out} in ${target}`)
        if (sharpMajor.includes(target)) assert.ok(!/^[A-G]b/.test(out), `${out} in ${target}`)
      }
    ),
    params
  )
})

test('transposing a key by n gives a key of the same mode, n semitones up, that is one a person can name', () => {
  fc.assert(
    fc.property(keyArb, semitonesArb, (key, n) => {
      const out = transposeKeyName(key, n)
      assert.ok(KEYS.includes(out), `${key} by ${n} gave ${out}, which is no key`)
      assert.equal(out.endsWith('m'), key.endsWith('m'), 'the mode changed')
      assert.equal(mod12(getKeyOffset(key, out)), mod12(n), `${key} by ${n} gave ${out}`)
    }),
    params
  )
})

test('a key moved by n and then by -n is the same key sounding, and by a whole octave is the same key', () => {
  fc.assert(
    fc.property(keyArb, semitonesArb, (key, n) => {
      const back = transposeKeyName(transposeKeyName(key, n), -n)
      assert.equal(mod12(getKeyOffset(key, back)), 0)
      assert.equal(mod12(getKeyOffset(key, transposeKeyName(key, 12))), 0)
    }),
    params
  )
})

test('a key is never given more than six sharps or flats', () => {
  const rootsWithSevenAccidentals = new Set(['C#', 'Cb', 'A#m', 'Abm'])
  fc.assert(
    fc.property(keyArb, semitonesArb, (key, n) => {
      fc.pre(mod12(n) !== 0) // (no move leaves the key as it was written, even Abm)
      const out = transposeKeyName(key, n)
      assert.ok(!rootsWithSevenAccidentals.has(out), `${key} by ${n} gave ${out}`)
    }),
    params
  )
})

test('Nashville numbers and letters are the same chord, in a major key: letters to numbers and back keeps the sound', () => {
  // (a chord in no key: a bar, or anything that is not a chord, is left alone, and it is the
  // same chart that the number is read in)
  fc.assert(
    fc.property(chordArb, fc.constantFrom(...MAJOR_KEYS), (chord, key) => {
      const numbers = convertChordToNashville(chord.text, key)
      assert.ok(isNashvilleChord(numbers), `${chord.text} in ${key} gave ${numbers}, no number`)
      const letters = split(convertNashvilleChordToStandard(numbers, key))
      assert.equal(
        pitchClass(letters.root as string),
        pitchClass(chord.root),
        `${chord.text} in ${key} -> ${numbers} -> ${letters.original}`
      )
      assert.equal(letters.extensions, chord.ext)
      if (chord.bass) assert.equal(pitchClass(letters.bass as string), pitchClass(chord.bass))
    }),
    params
  )
})

test('a chord and the same chord written in numbers move to the same sound, from a major key', () => {
  fc.assert(
    fc.property(
      chordArb,
      fc.constantFrom(...MAJOR_KEYS),
      fc.constantFrom(...MAJOR_KEYS),
      (chord, from, to) => {
        const asLetters = split(transposeChord(chord.text, from, to).chord)
        const numbers = convertChordToNashville(chord.text, from)
        const asNumbers = split(
          transposeChord(convertNashvilleChordToStandard(numbers, from), from, to).chord
        )
        assert.equal(pitchClass(asNumbers.root as string), pitchClass(asLetters.root as string))
      }
    ),
    params
  )
})

// Found by this test: showing a chart in numbers counts from the minor key's tonic (A in Am is
// '1', convertChordToNashville), but reading numbers counts from its relative major (the same '1'
// in Am is C, convertNashvilleChordToStandard, and 6m is the tonic). Which is meant is a decision
// for the owner, so it is a todo: it runs, and says it fails, until one of them moves.
test('Nashville numbers and letters are the same chord, in a minor key', {
  todo: 'numbers shown and numbers read disagree in minor keys',
}, () => {
  // (a chord in no key: a bar, or anything that is not a chord, is left alone, and it is the
  // same chart that the number is read in)
  fc.assert(
    fc.property(chordArb, fc.constantFrom(...MINOR_KEYS), (chord, key) => {
      const numbers = convertChordToNashville(chord.text, key)
      assert.ok(isNashvilleChord(numbers), `${chord.text} in ${key} gave ${numbers}, no number`)
      const letters = split(convertNashvilleChordToStandard(numbers, key))
      assert.equal(
        pitchClass(letters.root as string),
        pitchClass(chord.root),
        `${chord.text} in ${key} -> ${numbers} -> ${letters.original}`
      )
      assert.equal(letters.extensions, chord.ext)
      if (chord.bass) assert.equal(pitchClass(letters.bass as string), pitchClass(chord.bass))
    }),
    params
  )
})

test('nothing a person might type into a chart makes transposing throw, and what is no chord is left as it is', () => {
  const junk = fc.oneof(
    fc.string({ maxLength: 12 }),
    fc.stringMatching(/^[A-G1-7#b♯♭m/()|.:xN0-9 ]{0,10}$/),
    fc.string({ unit: 'binary', maxLength: 8 })
  )
  fc.assert(
    fc.property(
      junk,
      fc.option(fc.oneof(keyArb, junk), { nil: null }),
      semitonesArb,
      (text, key, n) => {
        const parsed = parseChord(text)
        const bySteps = transposeChordBySemitones(text, n, key)
        const byKey = transposeChord(text, key, 'D')
        transposeKeyName(text, n)
        convertChordToNashville(text, key)
        convertNashvilleChordToStandard(text, key)
        isNashvilleChord(text)
        if (!parsed.isValid) {
          assert.equal(bySteps.valid, false)
          assert.equal(bySteps.chord, text)
          assert.equal(byKey.chord, text)
        }
      }
    ),
    params
  )
})

const lineArb = fc.array(
  fc.record({
    chord: fc.oneof(
      fc.constant(''),
      chordArb.map(c => c.text)
    ),
    lyrics: fc.string({ maxLength: 8 }),
  }),
  { maxLength: 5 }
)

test('transposing a chart changes only its chords: the words, the sections and the lines stay', () => {
  const chartArb = fc.array(
    fc.record({ name: fc.string({ maxLength: 6 }), lines: fc.array(lineArb, { maxLength: 4 }) }),
    { maxLength: 4 }
  )
  fc.assert(
    fc.property(chartArb, keyArb, keyArb, (sections, from, to) => {
      const chart = { metadata: {}, sections: sections.map(s => ({ ...s, lines: s.lines.map(segments => ({ segments })) })) } as unknown as ParsedChart // biome-ignore format: one line
      const words = JSON.stringify(
        chart.sections.map(s => s.lines.map(l => l.segments.map(g => g.lyrics)))
      )
      const shape = chart.sections.map(s => s.lines.map(l => l.segments.map(g => !!g.chord)))
      transposeSong(chart, from, to)
      assert.equal(
        JSON.stringify(chart.sections.map(s => s.lines.map(l => l.segments.map(g => g.lyrics)))),
        words
      )
      assert.deepEqual(
        chart.sections.map(s => s.lines.map(l => l.segments.map(g => !!g.chord))),
        shape
      )
    }),
    params
  )
})
