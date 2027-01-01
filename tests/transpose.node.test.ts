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
import * as fc from 'fast-check'
import {
  convertChordToNashville,
  convertNashvilleChordToStandard,
  getAvailableKeys,
  getKeyOffset,
  isNashvilleChord,
  type NashvilleMinor,
  noteToSemitone,
  parseChord,
  plainChord,
  transposeChord,
  transposeChordBySemitones,
  transposeKeyName,
  transposeSong,
} from '../src/js/chart/transpose.ts'
import type { ParsedChart } from '../src/js/data-types.ts'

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

test('a chord moved by n semitones has its root and bass n semitones higher, and all else the same', async () => {
  await fc.assert(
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

test('moving a chord up n and down n again brings back the same sounds (not always the same names)', async () => {
  await fc.assert(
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

test('a whole number of octaves (12 semitones) changes no sound', async () => {
  await fc.assert(
    fc.property(chordArb, fc.integer({ min: -3, max: 3 }), keyArb, (chord, octaves, target) => {
      const out = split(transposeChordBySemitones(chord.text, octaves * 12, target).chord)
      assert.equal(pitchClass(out.root as string), pitchClass(chord.root))
    }),
    params
  )
})

test('moves compose: n then m sounds as n + m', async () => {
  await fc.assert(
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

test('moving a chord from one key to another moves it by the distance between their tonics', async () => {
  await fc.assert(
    fc.property(chordArb, keyArb, keyArb, (chord, from, to) => {
      const out = split(transposeChord(chord.text, from, to).chord)
      const shift = getKeyOffset(from, to)
      assert.equal(pitchClass(out.root as string), mod12(pitchClass(chord.root) + shift))
      assert.equal(out.extensions, chord.ext)
    }),
    params
  )
})

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
const letterOf = (note: string) => LETTERS.indexOf(note[0])
const accidentalOf = (note: string) => note.slice(1)

/** The scale a key's notes are named in (docs/TRANSPOSING.md): its own, or for a minor key its relative major's */
function scaleOf(key: string) {
  const minor = key.endsWith('m')
  const root = key.replace(/m$/, '')
  return {
    minor,
    tonicLetter: letterOf(root),
    tonic: pitchClass(root),
    letter: (letterOf(root) + (minor ? 2 : 0)) % 7,
    pitch: mod12(pitchClass(root) + (minor ? 3 : 0)),
  }
}

/** The note a plain letter becomes, moved to a pitch in a key */
const moved = (letter: string, pitch: number, key: string, written = '') => {
  // (a move of nothing leaves a chord as written, so a whole octave is moved instead)
  const semitones = mod12(pitch - pitchClass(letter + written)) || 12
  return split(transposeChordBySemitones(letter + written, semitones, key).chord).root as string
}

test("the notes of a key are named on seven different letters, in order, from the scale's tonic", async () => {
  // (F# major has E#; C♭ major has F♭; A minor, the scale of C, has no accidentals)
  await fc.assert(
    fc.property(
      keyArb,
      fc.integer({ min: 0, max: 6 }),
      fc.constantFrom(...LETTERS),
      fc.constantFrom('', '#', 'b'),
      (key, degree, letter, written) => {
        const scale = scaleOf(key)
        const pitch = mod12(scale.pitch + MAJOR_SCALE[degree])
        const out = moved(letter, pitch, key, written)
        assert.equal(
          out[0],
          LETTERS[(scale.letter + degree) % 7],
          `${letter}${written} in ${key} gave ${out}`
        )
        assert.equal(pitchClass(out), pitch)
      }
    ),
    params
  )
})

// What a note outside the scale is named: by semitones above the tonic, the degrees it can be on, the usual first
const OUTSIDE_MAJOR: Record<number, number[]> = { 1: [0, 1], 3: [2, 1], 6: [3, 4], 8: [5, 4], 10: [6, 5] } // biome-ignore format: one line
const OUTSIDE_MINOR: Record<number, number[]> = { 1: [1, 0], 4: [2, 3], 6: [3, 4], 9: [5, 6], 11: [6, 0] } // biome-ignore format: one line

/** The names a note outside a key's scale may have, as a person would write them, usual first, none needing a double accidental */
function outsideNames(key: string, pitch: number): string[] {
  const scale = scaleOf(key)
  const place = scale.minor ? mod12(pitch - scale.tonic) : mod12(pitch - scale.pitch)
  const degrees = (scale.minor ? OUTSIDE_MINOR : OUTSIDE_MAJOR)[place] ?? []
  const names: string[] = []
  for (const degree of degrees) {
    const letter = (scale.tonicLetter + degree) % 7
    const diff = mod12(pitch - pitchClassOfLetter(letter))
    if (diff === 0) names.push(LETTERS[letter])
    else if (diff === 1) names.push(`${LETTERS[letter]}#`)
    else if (diff === 11) names.push(`${LETTERS[letter]}b`)
  }
  return names
}
const pitchClassOfLetter = (letter: number) => pitchClass(LETTERS[letter])

test('a note outside the key is a raised or lowered degree, the usual one unless that needs a double accidental', async () => {
  await fc.assert(
    fc.property(
      keyArb,
      fc.integer({ min: 0, max: 11 }),
      fc.constantFrom(...LETTERS),
      (key, pitch, letter) => {
        const scale = scaleOf(key)
        fc.pre(!MAJOR_SCALE.includes(mod12(pitch - scale.pitch)))
        const out = moved(letter, pitch, key)
        const names = outsideNames(key, pitch)
        assert.equal(
          out,
          names[0],
          `${letter} to pitch ${pitch} in ${key} gave ${out}, not ${names}`
        )
      }
    ),
    params
  )
})

test('what a chart wrote as a sharp or a flat picks between the two names of a note outside the key', async () => {
  await fc.assert(
    fc.property(
      keyArb,
      fc.integer({ min: 0, max: 11 }),
      fc.constantFrom(...LETTERS),
      fc.constantFrom('#', 'b'),
      (key, pitch, letter, written) => {
        const scale = scaleOf(key)
        fc.pre(!MAJOR_SCALE.includes(mod12(pitch - scale.pitch)))
        const out = moved(letter, pitch, key, written)
        const names = outsideNames(key, pitch)
        assert.ok(names.includes(out), `${out} is not one of ${names} in ${key}`)
        const wanted = names.filter(name => accidentalOf(name) === written)
        if (wanted.length > 0) assert.equal(out, wanted[0], `${letter}${written} in ${key}`)
      }
    ),
    params
  )
})

test('a note in the key is named by the key, whatever it was written as', async () => {
  // (a flat written in a chart in C, moved to A, is still C#, not Db)
  await fc.assert(
    fc.property(
      keyArb,
      fc.integer({ min: 0, max: 6 }),
      fc.constantFrom(...LETTERS),
      (key, degree, letter) => {
        const pitch = mod12(scaleOf(key).pitch + MAJOR_SCALE[degree])
        const names = new Set(['', '#', 'b'].map(written => moved(letter, pitch, key, written)))
        assert.equal(names.size, 1, `${[...names]} in ${key}`)
      }
    ),
    params
  )
})

test('a key with more than seven sharps or flats (D# major) is named as far as it can be, with the right sounds', async () => {
  // F## and the like are not used: the notes that would need one are named by the key's sharps
  const theoretical = ['D#', 'G#', 'A#', 'Fb', 'Dbm', 'E#m', 'Fbm']
  await fc.assert(
    fc.property(chordArb, semitonesArb, fc.constantFrom(...theoretical), (chord, n, key) => {
      const out = split(transposeChordBySemitones(chord.text, n, key).chord)
      assert.match(out.root as string, /^[A-G][#b]?$/)
      assert.equal(pitchClass(out.root as string), mod12(pitchClass(chord.root) + n))
    }),
    params
  )
})

test('no note is named with more than one sharp or flat, in any key', async () => {
  await fc.assert(
    fc.property(keyArb, semitonesArb, chordArb, (key, n, chord) => {
      const out = split(transposeChordBySemitones(chord.text, n, key).chord)
      for (const note of [out.root, out.bass]) {
        if (note) assert.match(note, /^[A-G][#b]?$/)
      }
    }),
    params
  )
})

test('with plain names, a moved chord sounds the same and keeps all else, but is never named E♯, B♯, F♭ or C♭', async () => {
  await fc.assert(
    fc.property(keyArb, semitonesArb, chordArb, (key, n, chord) => {
      const scale = transposeChordBySemitones(chord.text, n, key).chord
      const plain = plainChord(scale)
      const [a, b] = [split(scale), split(plain)]
      assert.equal(
        pitchClass(b.root as string),
        pitchClass(a.root as string),
        `${scale} / ${plain}`
      )
      assert.equal(b.bass === null, a.bass === null)
      if (a.bass) assert.equal(pitchClass(b.bass as string), pitchClass(a.bass))
      assert.equal(b.extensions, a.extensions)
      assert.equal(b.wrapperPrefix + b.wrapperSuffix, a.wrapperPrefix + a.wrapperSuffix)
      for (const note of [b.root, b.bass])
        if (note) assert.doesNotMatch(note, /^(E#|B#|Fb|Cb)$/, plain)
      // (a chord with none of the four is as it was, letter for letter)
      if (![a.root, a.bass].some(note => note && /^(E#|B#|Fb|Cb)$/.test(note)))
        assert.equal(plain, scale)
    }),
    params
  )
})

test('what is not a chord is left as it is by plain names', () => {
  for (const text of ['', '|', 'N.C.', '%', 'x', 'Hm', '(']) assert.equal(plainChord(text), text)
  // (and the chords the transposer names in F♯ and C♭)
  assert.equal(plainChord('E#m7/B#'), 'Fm7/C')
  assert.equal(plainChord('(Cb/Fb)'), '(B/E)')
})

test('a chord taken apart gives back the root, extension, bass and brackets it was put together from', async () => {
  await fc.assert(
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

test('transposing a key by n gives a key of the same mode, n semitones up, that is one a person can name', async () => {
  await fc.assert(
    fc.property(keyArb, semitonesArb, (key, n) => {
      const out = transposeKeyName(key, n)
      assert.ok(KEYS.includes(out), `${key} by ${n} gave ${out}, which is no key`)
      assert.equal(out.endsWith('m'), key.endsWith('m'), 'the mode changed')
      assert.equal(mod12(getKeyOffset(key, out)), mod12(n), `${key} by ${n} gave ${out}`)
    }),
    params
  )
})

test('a key moved by n and then by -n is the same key sounding, and by a whole octave is the same key', async () => {
  await fc.assert(
    fc.property(keyArb, semitonesArb, (key, n) => {
      const back = transposeKeyName(transposeKeyName(key, n), -n)
      assert.equal(mod12(getKeyOffset(key, back)), 0)
      assert.equal(mod12(getKeyOffset(key, transposeKeyName(key, 12))), 0)
    }),
    params
  )
})

// The keys a person is offered: one for each of the twelve notes, in each mode (no Db, Gb, Cb, D#m, G#m, A#m)
const ON_OFFER = new Set(['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'Abm', 'Am', 'Bbm', 'Bm']) // biome-ignore format: one line

test("the keys on offer are one for each note, in the key's own mode, from five above it down to six below", async () => {
  await fc.assert(
    fc.property(keyArb, key => {
      const keys = getAvailableKeys(key)
      assert.equal(keys.length, 12, `${key}: ${keys}`)
      for (const offered of keys) {
        assert.ok(ON_OFFER.has(offered), `${offered} is not a key on offer`)
        assert.equal(
          offered.endsWith('m'),
          key.endsWith('m'),
          `${offered} is not in the mode of ${key}`
        )
      }
      assert.equal(new Set(keys.map(k => pitchClass(k.replace(/m$/, '')))).size, 12, `${keys}`)
      // each a semitone below the last, with the key itself in the middle (a key not on offer, Db, in the place of its twin, C#)
      keys.forEach((offered, i) => {
        const wanted = mod12(pitchClass(key.replace(/m$/, '')) + 5 - i)
        assert.equal(pitchClass(offered.replace(/m$/, '')), wanted, `${key}: ${keys}`)
      })
      if (ON_OFFER.has(key)) assert.equal(keys[5], key)
    }),
    params
  )
})

test('no keys are offered for no key, or what is not one', async () => {
  await fc.assert(
    fc.property(
      fc.oneof(fc.string({ maxLength: 6 }), fc.constantFrom('', 'H', 'Hm', 'X#')),
      text => {
        fc.pre(!KEYS.includes(text))
        assert.deepEqual(getAvailableKeys(text), [])
      }
    ),
    params
  )
  assert.deepEqual(getAvailableKeys(null), [])
  assert.deepEqual(getAvailableKeys(undefined), [])
})

test('a key is never given more than six sharps or flats', async () => {
  const rootsWithSevenAccidentals = new Set(['C#', 'Cb', 'A#m', 'Abm'])
  await fc.assert(
    fc.property(keyArb, semitonesArb, (key, n) => {
      fc.pre(mod12(n) !== 0) // (no move leaves the key as it was written, even Abm)
      const out = transposeKeyName(key, n)
      assert.ok(!rootsWithSevenAccidentals.has(out), `${key} by ${n} gave ${out}`)
    }),
    params
  )
})

test('a Nashville number is a degree of the major scale, counted from the relative major or the minor tonic in a minor key, as is chosen', async () => {
  const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
  await fc.assert(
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
        // (a number is a degree: it takes that degree's letter, unless that needs a double accidental)
        const letter = (letterOf(key) + (relative ? 2 : 0) + degree - 1) % 7
        const pitchOfLetter = pitchClass(LETTERS[letter])
        const diff = mod12(mod12(tonic + MAJOR_SCALE[degree - 1] + shift) - pitchOfLetter)
        if (diff === 0 || diff === 1 || diff === 11) {
          assert.equal((letters.root as string)[0], LETTERS[letter], letters.original)
        }
      }
    ),
    params
  )
})

test('Nashville numbers and letters are the same chord, in any key (numbers count from the major scale, even in a minor key): letters to numbers and back keeps the sound', async () => {
  // (a chord in no key: a bar, or anything that is not a chord, is left alone, and it is the
  // same chart that the number is read in)
  await fc.assert(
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

test('a chord and the same chord written in numbers move to the same sound', async () => {
  await fc.assert(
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

test('nothing a person might type into a chart makes transposing throw, and what is no chord is left as it is', async () => {
  const junk = fc.oneof(
    fc.string({ maxLength: 12 }),
    fc.stringMatching(/^[A-G1-7#b♯♭m/()|.:xN0-9 ]{0,10}$/),
    fc.string({ unit: 'binary', maxLength: 8 })
  )
  await fc.assert(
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

test('transposing a chart changes only its chords: the words, the sections and the lines stay', async () => {
  const chartArb = fc.array(
    fc.record({ name: fc.string({ maxLength: 6 }), lines: fc.array(lineArb, { maxLength: 4 }) }),
    { maxLength: 4 }
  )
  await fc.assert(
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

test('a section in another key (a modulation) moves by as much as the song, and its chords are named in its key moved', async () => {
  await fc.assert(
    fc.property(
      keyArb,
      keyArb,
      keyArb,
      fc.array(fc.integer({ min: 0, max: 6 }), { minLength: 1, maxLength: 6 }),
      (from, to, sectionKey, degrees) => {
        // (the section's chords are notes of its key's scale, named as the scale names them)
        const scale = scaleOf(sectionKey)
        const named = (key: string, degree: number) => {
          const { pitch, letter } = scaleOf(key)
          const note = mod12(pitch + MAJOR_SCALE[degree])
          const name = LETTERS[(letter + degree) % 7]
          const diff = mod12(note - pitchClass(name))
          return `${name}${diff === 1 ? '#' : diff === 11 ? 'b' : ''}`
        }
        const chart = {
          metadata: { key: from },
          sections: [
            {
              type: 'section',
              label: 'Verse',
              lines: [{ segments: [{ chord: named(from, 0), lyrics: '' }] }],
            },
            {
              type: 'section',
              label: 'Chorus',
              key: sectionKey,
              lines: [
                {
                  segments: degrees.map(degree => ({
                    chord: named(sectionKey, degree),
                    lyrics: '',
                  })),
                },
              ],
            },
          ],
        } as ParsedChart
        transposeSong(chart, from, to)
        const n = getKeyOffset(from, to)
        const moved = transposeKeyName(sectionKey, n)
        const section = chart.sections[1]
        assert.equal(section?.key, moved)
        section?.lines[0]?.segments.forEach((segment, i) => {
          const degree = degrees[i] as number
          assert.equal(
            pitchClass(segment.chord),
            mod12(scale.pitch + MAJOR_SCALE[degree] + n),
            `${segment.chord} pitch`
          )
          assert.equal(
            segment.chord,
            named(moved, degree),
            `degree ${degree} of ${sectionKey}, moved ${n} to ${moved}`
          )
        })
      }
    ),
    params
  )
})

test('a modulated section is named in its own key, not the song’s: G to F moves a chorus in B to A, with C#m', () => {
  const chart = {
    metadata: { key: 'G' },
    sections: [
      { type: 'section', label: 'Verse', lines: [{ segments: [{ chord: 'G', lyrics: '' }] }] },
      {
        type: 'section',
        label: 'Chorus',
        key: 'B',
        lines: [{ segments: ['B', 'E', 'F#', 'D#m', 'G#m'].map(chord => ({ chord, lyrics: '' })) }],
      },
    ],
  } as ParsedChart
  transposeSong(chart, 'G', 'F')
  assert.equal(chart.sections[0]?.lines[0]?.segments[0]?.chord, 'F')
  assert.equal(chart.sections[1]?.key, 'A')
  assert.deepEqual(
    chart.sections[1]?.lines[0]?.segments.map(segment => segment.chord),
    ['A', 'D', 'E', 'C#m', 'F#m']
  )
})
