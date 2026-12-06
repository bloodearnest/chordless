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
  type NashvilleMinor,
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
const minorArb = fc.constantFrom<NashvilleMinor>('relative-major', 'tonic')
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

const FLAT_KEYS = ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm'] // biome-ignore format: one line
const BLACK_KEYS = new Set([1, 3, 6, 8, 10])
/** The spelling the app means for a note not written with a sharp or flat, by its distance above the key's tonic: #1, b3, #4, b6 and b7 */
const SPELLING_ABOVE_TONIC: Record<number, '#' | 'b'> = { 1: '#', 3: 'b', 6: '#', 8: 'b', 10: 'b' }
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const

const accidentalOf = (note: string) => note.slice(1)

test('a note written with a sharp or a flat keeps it, wherever it goes', () => {
  // (the one a person chose, so that "Bb" is not turned into "A#" because the key has sharps)
  fc.assert(
    fc.property(
      fc.constantFrom(...LETTERS),
      fc.constantFrom('#', 'b'),
      semitonesArb,
      keyArb,
      (letter, written, n, target) => {
        const out = split(transposeChordBySemitones(letter + written, n, target).chord)
          .root as string
        if (BLACK_KEYS.has(pitchClass(out))) {
          assert.equal(
            accidentalOf(out),
            written,
            `${letter}${written} by ${n} in ${target} gave ${out}`
          )
        }
      }
    ),
    params
  )
})

test('a note written plain is spelled by where it falls in the key it goes to', () => {
  // #1, b3, #4, b6 and b7 above the tonic are spelled so; any other note that needs a sharp or a
  // flat takes the key's own (a chart in Eb has no G# or D#; one in E has no Ab).
  fc.assert(
    fc.property(fc.constantFrom(...LETTERS), semitonesArb, keyArb, (letter, n, target) => {
      const out = split(transposeChordBySemitones(letter, n, target).chord).root as string
      const above = mod12(pitchClass(out) - pitchClass(target.replace(/m$/, '')))
      // (B is Cb in the two keys that have it as a note, Gb and Cb, and B in all others)
      if (pitchClass(out) === 11)
        return assert.equal(out, ['Gb', 'Cb'].includes(target) ? 'Cb' : 'B')
      if (!BLACK_KEYS.has(pitchClass(out))) return assert.equal(accidentalOf(out), '')
      const want = SPELLING_ABOVE_TONIC[above] ?? (FLAT_KEYS.includes(target) ? 'b' : '#')
      assert.equal(accidentalOf(out), want, `${letter} by ${n} in ${target} gave ${out}`)
    }),
    params
  )
})

test('a chord taken apart gives back the root, extension, bass and brackets it was put together from', () => {
  fc.assert(
    fc.property(chordArb, chord => {
      const parsed = split(chord.text)
      assert.equal(parsed.root, chord.root)
      assert.equal(parsed.extensions, chord.ext)
      assert.equal(parsed.bass, chord.bass)
      assert.equal(parsed.wrapperPrefix + parsed.wrapperSuffix, chord.wrapped ? '()' : '')
    }),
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

test('a Nashville number is a degree of the major scale, counted from the relative major or the minor tonic in a minor key, as is chosen', () => {
  const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 7 }),
      fc.constantFrom('', '#', 'b'),
      extensionArb,
      keyArb,
      minorArb,
      (degree, accidental, ext, key, minor) => {
        const relative = key.endsWith('m') && minor === 'relative-major'
        const tonic = pitchClass(key.replace(/m$/, '')) + (relative ? 3 : 0)
        const shift = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0
        const letters = split(
          convertNashvilleChordToStandard(`${accidental}${degree}${ext}`, key, minor)
        )
        assert.equal(
          pitchClass(letters.root as string),
          mod12(tonic + MAJOR_SCALE[degree - 1] + shift),
          `${accidental}${degree} in ${key} (${minor}) gave ${letters.original}`
        )
        assert.equal(letters.extensions, ext)
      }
    ),
    params
  )
})

test('Nashville numbers and letters are the same chord, in any key (numbers count from the major scale, even in a minor key): letters to numbers and back keeps the sound', () => {
  // (a chord in no key: a bar, or anything that is not a chord, is left alone, and it is the
  // same chart that the number is read in)
  fc.assert(
    fc.property(chordArb, keyArb, minorArb, (chord, key, minor) => {
      const numbers = convertChordToNashville(chord.text, key, minor)
      assert.ok(isNashvilleChord(numbers), `${chord.text} in ${key} gave ${numbers}, no number`)
      const letters = split(convertNashvilleChordToStandard(numbers, key, minor))
      assert.equal(
        pitchClass(letters.root as string),
        pitchClass(chord.root),
        `${chord.text} in ${key} (${minor}) -> ${numbers} -> ${letters.original}`
      )
      assert.equal(letters.extensions, chord.ext)
      if (chord.bass) assert.equal(pitchClass(letters.bass as string), pitchClass(chord.bass))
    }),
    params
  )
})

test('a chord and the same chord written in numbers move to the same sound', () => {
  fc.assert(
    fc.property(chordArb, keyArb, keyArb, (chord, from, to) => {
      const asLetters = split(transposeChord(chord.text, from, to).chord)
      const numbers = convertChordToNashville(chord.text, from)
      const asNumbers = split(
        transposeChord(convertNashvilleChordToStandard(numbers, from), from, to).chord
      )
      assert.equal(pitchClass(asNumbers.root as string), pitchClass(asLetters.root as string))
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
