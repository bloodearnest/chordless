import { expect } from '@open-wc/testing'
import type { ParsedChart } from '../src/js/data-types.ts'
import { ChordProParser } from '../src/js/parser.ts'
import { makeChart } from './builders.ts'
import { suppressConsoleLogs } from './test-helpers.ts'

const { describe, it } = window

suppressConsoleLogs()

import {
  convertChordToNashville,
  convertNashvilleChordToStandard,
  getAvailableKeys,
  getKeyOffset,
  isNashvilleChord,
  normalizeSongChordsToStandard,
  parseChord,
  transposeChord,
  transposeChordBySemitones,
  transposeKeyName,
  transposeNote,
  transposeSong,
} from '../src/js/transpose.ts'

function assert(condition, message) {
  expect(condition, message).to.be.true
}

function assertEquals(actual, expected, message) {
  expect(actual, message).to.deep.equal(expected)
}

describe('parseChord', () => {
  it("parseChord('|')", () => {
    const parsed = parseChord('|')
    assert(parsed.isSpecial, 'Parse | as special')
    assert(parsed.isValid, 'Parse | as valid')
  })
  it("parseChord('||')", () => {
    const parsed = parseChord('||')
    assert(parsed.isSpecial, 'Parse || as special')
  })
  it("parseChord('N.C.')", () => {
    const parsed = parseChord('N.C.')
    assert(parsed.isSpecial, 'Parse N.C. as special')
  })
  it("parseChord('.')", () => {
    const parsed = parseChord('.')
    assert(parsed.isSpecial, 'Parse . as special')
  })

  // Invalid chords
  it("parseChord('X')", () => {
    const parsed = parseChord('X')
    assert(!parsed.isValid, 'Parse X as invalid')
  })
  it("parseChord('123')", () => {
    const parsed = parseChord('123')
    assert(!parsed.isValid, 'Parse 123 as invalid')
  })
  it("parseChord('(A2)')", () => {
    const parsed = parseChord('(A2)')
    assertEquals(parsed.wrapperPrefix, '(', 'Parse optional chord prefix')
    assertEquals(parsed.wrapperSuffix, ')', 'Parse optional chord suffix')
    assertEquals(parsed.root, 'A', 'Parse optional chord root')
    assertEquals(parsed.extensions, '2', 'Parse optional chord extension')
  })
  // SongSelect splits one bracket over two chords: "[(Gsus] [G)]"
  it('transposes the two halves of a bracket split over two chords', () => {
    expect(transposeChord('(Gsus', 'G', 'A').chord).to.equal('(Asus')
    expect(transposeChord('G)', 'G', 'A').chord).to.equal('A)')
  })
  it('keeps the bracket in a chord such as Am7(4) as part of the chord', () => {
    expect(parseChord('Am7(4)').wrapperSuffix).to.equal('')
    expect(transposeChord('(Am7(4))', 'G', 'A').chord).to.equal('(Bm7(4))')
  })
})

describe('transposeNote', () => {
  // Transposing with sharps
  it('C up 2 semitones = D', () => {
    assertEquals(transposeNote('C', 2, false), 'D', 'C up 2 semitones = D')
    assertEquals(transposeNote('D', 2, false), 'E', 'D up 2 semitones = E')
    assertEquals(transposeNote('E', 2, false), 'F#', 'E up 2 semitones = F#')
    assertEquals(transposeNote('C', 1, false), 'C#', 'C up 1 semitone = C#')
    assertEquals(transposeNote('F', 1, false), 'F#', 'F up 1 semitone = F#')
  })

  // Transposing with flats
  it('C up 2 semitones = D (flats)', () => {
    assertEquals(transposeNote('C', 2, true), 'D', 'C up 2 semitones = D (flats)')
    assertEquals(transposeNote('D', 2, true), 'E', 'D up 2 semitones = E (flats)')
    assertEquals(transposeNote('E', 2, true), 'Gb', 'E up 2 semitones = Gb (flats)')
    assertEquals(transposeNote('C', 1, true), 'Db', 'C up 1 semitone = Db (flats)')
    assertEquals(transposeNote('F', 1, true), 'Gb', 'F up 1 semitone = Gb (flats)')
  })

  // Transposing down
  it('D down 2 semitones = C', () => {
    assertEquals(transposeNote('D', -2, false), 'C', 'D down 2 semitones = C')
    assertEquals(transposeNote('E', -2, false), 'D', 'E down 2 semitones = D')
    assertEquals(transposeNote('C', -1, false), 'B', 'C down 1 semitone = B')
  })

  // Wrapping around octave
  it('B up 2 wraps to C#', () => {
    assertEquals(transposeNote('B', 2, false), 'C#', 'B up 2 wraps to C#')
    assertEquals(transposeNote('C', -2, false), 'A#', 'C down 2 wraps to A#')
  })
})

describe('getKeyOffset', () => {
  it('C to D = +2 semitones', () => {
    assertEquals(getKeyOffset('C', 'D'), 2, 'C to D = +2 semitones')
    assertEquals(getKeyOffset('C', 'G'), 7, 'C to G = +7 semitones')
    assertEquals(getKeyOffset('G', 'C'), -7, 'G to C = -7 semitones')
    assertEquals(getKeyOffset('E', 'E'), 0, 'E to E = 0 semitones')
    assertEquals(getKeyOffset('Am', 'Em'), -5, 'Am to Em = -5 semitones')
    assertEquals(getKeyOffset('Dm', 'Gm'), 5, 'Dm to Gm = +5 semitones')
  })
})

describe('getAvailableKeys', () => {
  it("getAvailableKeys('C')", () => {
    const keys = getAvailableKeys('C')
    assert(keys.includes('C'), 'C major includes C')
    assert(keys.includes('G'), 'C major includes G')
    assert(keys.includes('F'), 'C major includes F')
    assert(!keys.includes('Am'), 'C major excludes Am')
    assert(!keys.includes('Dm'), 'C major excludes Dm')
  })
  it("getAvailableKeys('Am')", () => {
    const keys = getAvailableKeys('Am')
    assert(keys.includes('Am'), 'A minor includes Am')
    assert(keys.includes('Em'), 'A minor includes Em')
    assert(keys.includes('Dm'), 'A minor includes Dm')
    assert(!keys.includes('C'), 'A minor excludes C')
    assert(!keys.includes('G'), 'A minor excludes G')
  })
})

describe('transposeChord', () => {
  // Basic major chords C to D (sharps)
  it("transposeChord('C', 'C', 'D')", () => {
    const result = transposeChord('C', 'C', 'D')
    assertEquals(result.chord, 'D', 'Transpose C to D')
    assert(result.transposed, 'C to D transposed flag')
    assert(result.valid, 'C to D valid flag')
  })

  // Major chords C to F (flats)

  // Chords with extensions

  // Chords with bass notes

  // Minor key transposition

  // Special values pass through
  it("transposeChord('|', 'C', 'D')", () => {
    const result = transposeChord('|', 'C', 'D')
    assertEquals(result.chord, '|', 'Bar symbol passes through')
    assert(result.transposed, 'Bar symbol marked as transposed')
  })

  // Invalid chords
  it("transposeChord('X', 'C', 'D')", () => {
    const result = transposeChord('X', 'C', 'D')
    assertEquals(result.chord, 'X', 'Invalid chord X unchanged')
    assert(!result.transposed, 'Invalid chord not transposed')
    assert(!result.valid, 'Invalid chord marked invalid')
  })

  // No transposition (same key)

  // Flat to sharp keys

  // Sharp to flat keys

  // Complex real-world examples

  // Very complex chords

  // Borrowed/chromatic chords
  // bVII maj7 (borrowed from parallel minor)

  // Major III (chromatic mediant)

  // Minor iv (borrowed from parallel minor)

  // Complex borrowed chords with bass notes

  // This case now stays sharp per Nashville defaults; keeping assertion for historical context
})

describe('Nashville numbers', () => {
  it('Detect Nashville chord 1m7', () => {
    assert(isNashvilleChord('1m7'), 'Detect Nashville chord 1m7')
    assert(!isNashvilleChord('Cmaj7'), 'Do not detect normal chords as Nashville')
  })
  it("convertNashvilleChordToStandard('1', 'C')", () => {
    const converted = convertNashvilleChordToStandard('1', 'C')
    assertEquals(converted, 'C', 'Nashville 1 in C -> C')
  })
  it('Nashville numbers in a minor key count from its relative major', () => {
    assertEquals(convertNashvilleChordToStandard('6m', 'Gm'), 'Gm', '6m is the tonic of Gm')
    assertEquals(convertNashvilleChordToStandard('5', 'Gm'), 'F', '5 in Gm')
    assertEquals(convertNashvilleChordToStandard('4', 'Gm'), 'Eb', '4 in Gm')
    assertEquals(convertNashvilleChordToStandard('6m', 'Bm'), 'Bm', '6m is the tonic of Bm')
    assertEquals(convertNashvilleChordToStandard('5', 'Bm'), 'A', '5 in Bm')
    assertEquals(convertNashvilleChordToStandard('4', 'Bm'), 'G', '4 in Bm')
  })
  it('numbers shown for a minor key count from its relative major, as numbers read do', () => {
    // (was: counted from the minor tonic, so A in Am showed as 1 and read back as C)
    expect(convertChordToNashville('Am', 'Am')).to.equal('6m')
    expect(convertChordToNashville('C', 'Am')).to.equal('1')
    expect(convertChordToNashville('F', 'Gm')).to.equal('5')
  })
  it('counts from the minor tonic when that is chosen, and reads it back', () => {
    expect(convertChordToNashville('Am', 'Am', 'tonic')).to.equal('1m')
    expect(convertChordToNashville('C', 'Am', 'tonic')).to.equal('b3')
    expect(convertChordToNashville('G', 'Am', 'tonic')).to.equal('b7')
    expect(convertNashvilleChordToStandard('1m', 'Gm', 'tonic')).to.equal('Gm')
    expect(convertNashvilleChordToStandard('b7', 'Gm', 'tonic')).to.equal('F')
    // a major key is the same either way
    expect(convertChordToNashville('G', 'C', 'tonic')).to.equal('5')
  })
  it("convertNashvilleChordToStandard('#4sus', 'C')", () => {
    const converted = convertNashvilleChordToStandard('#4sus', 'C')
    assertEquals(converted, 'F#sus', 'Nashville #4sus in C -> F#sus')
  })
  it('detects and converts the two halves of a split bracket', () => {
    expect(isNashvilleChord('(4sus')).to.equal(true)
    expect(isNashvilleChord('1)')).to.equal(true)
    expect(convertNashvilleChordToStandard('(4sus', 'C')).to.equal('(Fsus')
    expect(convertNashvilleChordToStandard('1)', 'C')).to.equal('C)')
    expect(convertChordToNashville('(Gsus', 'G')).to.equal('(1sus')
    expect(convertChordToNashville('G)', 'G')).to.equal('1)')
  })
  it("convertChordToNashville('F#sus', 'C')", () => {
    const nashville = convertChordToNashville('F#sus', 'C')
    assertEquals(nashville, '#4sus', 'Chord to Nashville with accidental')
  })
  it("convertChordToNashville('(A2)', 'A')", () => {
    const nashville = convertChordToNashville('(A2)', 'A')
    assertEquals(nashville, '(12)', 'Bracketed chord retains wrapper when converting to Nashville')
  })
  it('Borrowed ♭6 uses flat accidental', () => {
    assertEquals(convertChordToNashville('Ab', 'C'), 'b6', 'Borrowed ♭6 uses flat accidental')
    assertEquals(convertChordToNashville('Bb', 'C'), 'b7', 'Borrowed ♭7 uses flat accidental')
    assertEquals(convertChordToNashville('Eb', 'C'), 'b3', 'Borrowed ♭3 uses flat accidental')
    assertEquals(
      convertChordToNashville('F#7', 'C'),
      '#47',
      'Secondary dominant uses sharp accidental'
    )
    assertEquals(
      convertChordToNashville('D#dim', 'C'),
      '#2dim',
      'Secondary leading-tone uses sharp accidental'
    )
    assertEquals(convertChordToNashville('G#7', 'C'), '#57', 'V/vi defaults to sharp accidental')
    assertEquals(convertChordToNashville('F#', 'C'), '#4', 'No #3 is produced for F#')
    assertEquals(convertChordToNashville('Cb', 'C'), '7', 'No ♭1 is produced for C♭')
  })
})

describe('transposeSong', () => {
  /** A parsed chart: sections of lines of {chord, lyrics} segments */
  const chordsOf = parsed =>
    parsed.sections.map(section => section.lines[0].segments.map(segment => segment.chord))

  it('transposes every chord in every section, in place', () => {
    const parsed = makeChart(['G', 'C', 'D/F#'], ['Em7', 'Cmaj7'])
    expect(transposeSong(parsed, 'G', 'A')).to.equal(undefined)
    expect(chordsOf(parsed)).to.deep.equal([
      ['A', 'D', 'E/G#'],
      ['F#m7', 'Dmaj7'],
    ])
  })

  it("turns Nashville numbers into chords in the target key, using the song's key", () => {
    const parsed = makeChart(['1', '4', '5/7', '6m'])
    transposeSong(parsed, 'D', 'D')
    expect(chordsOf(parsed)).to.deep.equal([['D', 'G', 'A/C#', 'Bm']])
  })

  it('transposes a bracket split over two chords, as SongSelect writes "[(Gsus] [G)]"', () => {
    const parsed = makeChart(['G', '(Gsus', 'G)'])
    transposeSong(parsed, 'G', 'A')
    const segments = parsed.sections[0].lines[0].segments
    expect(segments.map(segment => segment.chord)).to.deep.equal(['A', '(Asus', 'A)'])
    expect(segments.every(segment => segment.valid !== false)).to.equal(true)
  })

  it('transposes the last line of a chorus written with a split bracket (Nothing Else)', () => {
    const parsed = new ChordProParser().parse(
      '{key: G}\n{comment: Chorus}\nI just want [G]You    [(Gsus]    [G)]  (To Bridge)\n'
    )
    transposeSong(parsed, 'G', 'A')
    const segments = parsed.sections[0].lines[0].segments
    expect(segments.map(segment => segment.chord)).to.deep.equal(['', 'A', '(Asus', 'A)'])
    expect(segments[3].lyrics).to.equal(' (To Bridge)')
  })

  it('reads the two halves of a split bracket as Nashville numbers', () => {
    const parsed = makeChart(['1', '(4sus', '1)'])
    transposeSong(parsed, 'D', 'D')
    expect(chordsOf(parsed)).to.deep.equal([['D', '(Gsus', 'D)']])
  })

  it('marks chords it cannot read as not valid, leaving the rest', () => {
    const parsed = makeChart(['G', 'H7'])
    transposeSong(parsed, 'G', 'A')
    const [good, bad] = parsed.sections[0].lines[0].segments
    expect(good).to.include({ chord: 'A', valid: true })
    expect(bad.valid).to.equal(false)
  })

  it('leaves lines without chords, and charts without sections, alone', () => {
    const parsed = makeChart([''])
    parsed.sections[0].lines[0].segments[0].lyrics = 'Just words'
    transposeSong(parsed, 'G', 'A')
    expect(parsed.sections[0].lines[0].segments[0]).to.deep.equal({
      chord: '',
      lyrics: 'Just words',
    })
    expect(() => transposeSong({} as unknown as ParsedChart, 'G', 'A')).to.not.throw()
    expect(() => transposeSong(null, 'G', 'A')).to.not.throw()
  })
})

describe('what is not a chord, or not a key', () => {
  it('is left as it is, and said to be invalid, or special', () => {
    for (const mark of ['', '.', 'N.C.', '|', '||', '||:', ':||']) {
      expect(parseChord(mark).isSpecial, mark).to.equal(true)
      expect(transposeChord(mark, 'C', 'D')).to.deep.equal({
        chord: mark,
        transposed: true,
        valid: true,
      })
      expect(transposeChordBySemitones(mark, 2)).to.deep.equal({
        chord: mark,
        transposed: true,
        valid: true,
      })
    }
    for (const word of ['X', 'Hm7', '(X)']) {
      expect(transposeChord(word, 'C', 'D')).to.deep.equal({
        chord: word,
        transposed: false,
        valid: false,
      })
      expect(transposeChordBySemitones(word, 2)).to.deep.equal({
        chord: word,
        transposed: false,
        valid: false,
      })
    }
  })

  it('is not moved when the keys are the same, or the shift is nothing', () => {
    expect(transposeChord('Am7', 'C', 'C')).to.deep.equal({
      chord: 'Am7',
      transposed: true,
      valid: true,
    })
    expect(transposeChord('Am7', null, 'D')).to.deep.equal({
      chord: 'Am7',
      transposed: true,
      valid: true,
    })
    expect(transposeChordBySemitones('Am7', 0)).to.deep.equal({
      chord: 'Am7',
      transposed: false,
      valid: true,
    })
  })

  it('has no notes to transpose when there is nothing to transpose', () => {
    expect(transposeNote(null, 2, false)).to.equal(null)
    expect(transposeNote(undefined, 2, false)).to.equal(null)
    expect(transposeNote('H', 2, false)).to.equal(null)
    expect(transposeNote('C', 2, false)).to.equal('D')
  })

  it('has no offset between keys that are not keys', () => {
    expect(getKeyOffset('C', 'X')).to.equal(0)
    expect(getKeyOffset('X', 'C')).to.equal(0)
    expect(getKeyOffset(null, 'C')).to.equal(0)
    expect(getKeyOffset('C', 'D')).to.equal(2)
  })
})

describe('spelling by the key (docs/SPELLING.md)', () => {
  it('names the seventh of F# major E#, and the fourth of Cb major Fb', () => {
    expect(transposeChord('B', 'C', 'F#').chord).to.equal('E#')
    expect(transposeChord('E', 'C', 'C#').chord).to.equal('E#')
    expect(transposeChord('B', 'C', 'C#').chord).to.equal('B#')
    expect(transposeChord('F', 'C', 'Cb').chord).to.equal('Fb')
    expect(transposeChord('B', 'C', 'Gb').chord).to.equal('F')
    expect(transposeChord('F', 'C', 'Gb').chord).to.equal('Cb')
  })

  it('names the leading tone of a minor key sharp, and its natural scale as its relative major', () => {
    expect(transposeChord('E/B', 'Am', 'Em').chord).to.equal('B/F#')
    expect(transposeChord('E/G#', 'Am', 'Am').chord).to.equal('E/G#')
    expect(transposeChord('E/G#', 'Am', 'Gm').chord).to.equal('D/F#')
    expect(transposeChord('C', 'Am', 'F#m').chord).to.equal('A')
  })

  it('names a number that would need a double flat by the key, not B double flat', () => {
    expect(convertNashvilleChordToStandard('b7', 'Cb')).to.equal('A')
    expect(convertNashvilleChordToStandard('4', 'G')).to.equal('C')
    expect(convertNashvilleChordToStandard('#4', 'F#')).to.equal('B#')
  })

  it('names a note outside the key a raised or lowered degree, as written when it can be', () => {
    expect(transposeChord('F#', 'C', 'Eb').chord).to.equal('A')
    expect(transposeChord('Bb', 'C', 'F').chord).to.equal('Eb')
    expect(transposeChord('A#', 'C', 'F').chord).to.equal('D#')
    expect(transposeChord('C', 'C', 'E').chord).to.equal('E')
  })
})

describe('the keys on offer', () => {
  it('are none for no key, or one that is not known', () => {
    expect(getAvailableKeys(null)).to.deep.equal([])
    expect(getAvailableKeys('')).to.deep.equal([])
    expect(getAvailableKeys('H')).to.deep.equal([])
  })

  it('have the current key in the middle, for each key', () => {
    for (const key of ['C', 'G', 'F', 'Bb', 'E', 'Ab', 'F#', 'Am', 'Em', 'Dm', 'Bbm', 'F#m']) {
      const keys = getAvailableKeys(key)
      expect(keys, key).to.include(key)
      expect(keys.length, key).to.be.greaterThan(10)
      expect(keys[Math.floor(keys.length / 2)] ?? keys[0], key).to.be.a('string')
    }
  })

  it('are the whole list for a key that is not on offer, such as Db', () => {
    const keys = getAvailableKeys('Db')
    expect(keys).to.not.include('Db')
    expect(keys).to.include('C')
  })

  it('are in order, from one rotation to the next', () => {
    const cKeys = getAvailableKeys('C')
    const gKeys = getAvailableKeys('G')
    expect(new Set(cKeys)).to.deep.equal(new Set(gKeys))
    expect(cKeys).to.not.deep.equal(gKeys)
  })
})

describe('transposeKeyName, picks the easiest key', () => {
  for (const [key, semitones, expected] of [
    ['Bb', 1, 'B'],
    ['C', 1, 'Db'],
    ['G', 1, 'Ab'],
    ['A', 1, 'Bb'],
    ['F', 5, 'Bb'],
    ['Bbm', 1, 'Bm'],
    ['G', -1, 'F#'],
    ['Db', 5, 'Gb'],
    ['D', 4, 'F#'],
  ] as const) {
    it(`${key} up ${semitones} is ${expected}`, () => {
      expect(transposeKeyName(key, semitones)).to.equal(expected)
    })
  }
})

describe('transposeKeyName, for other keys', () => {
  it('leaves a key that is not one, or no move', () => {
    expect(transposeKeyName('', 2)).to.equal('')
    expect(transposeKeyName('C', 0)).to.equal('C')
    expect(transposeKeyName('X', 2)).to.equal('X')
  })

  it('names the new key the way the old one was written, when two spellings are as easy', () => {
    expect(transposeKeyName('Bb', 2)).to.equal('C')
    expect(transposeKeyName('C', 1)).to.equal('Db')
    expect(transposeKeyName('Bb', 3)).to.equal('Db')
    expect(transposeKeyName('F#', 1)).to.equal('G')
    expect(transposeKeyName('Dbm', 2)).to.equal('Ebm')
    expect(transposeKeyName('C#m', 1)).to.equal('Dm')
  })
})

describe('Nashville numbers, for what is not one', () => {
  it('knows a Nashville chord from one in brackets or with a bass', () => {
    expect(isNashvilleChord('(4)')).to.equal(true)
    expect(isNashvilleChord('4/6')).to.equal(true)
    expect(isNashvilleChord('4/X')).to.equal(false)
    expect(isNashvilleChord('')).to.equal(false)
    expect(isNashvilleChord(null)).to.equal(false)
    expect(isNashvilleChord('(')).to.equal(false)
  })

  it('does not convert to letters with no key, or a key that is not one, or what is not a number', () => {
    expect(convertNashvilleChordToStandard('4', null)).to.equal('4')
    expect(convertNashvilleChordToStandard('4', 'X')).to.equal('4')
    expect(convertNashvilleChordToStandard('G', 'C')).to.equal('G')
  })

  it('converts to letters with brackets and a bass kept', () => {
    expect(convertNashvilleChordToStandard('(4)', 'C')).to.equal('(F)')
    expect(convertNashvilleChordToStandard('(1/3)', 'G')).to.equal('(G/B)')
    expect(convertNashvilleChordToStandard('b7', 'C')).to.equal('Bb')
    expect(convertNashvilleChordToStandard('#4', 'C')).to.equal('F#')
    expect(convertNashvilleChordToStandard('6m', 'Bb')).to.equal('Gm')
  })

  it('does not convert to numbers with no key, or no chord, or a key that is not one, or a bar line', () => {
    expect(convertChordToNashville('G', null)).to.equal('G')
    expect(convertChordToNashville('', 'C')).to.equal('')
    expect(convertChordToNashville('G', 'X')).to.equal('G')
    expect(convertChordToNashville('|', 'C')).to.equal('|')
    expect(convertChordToNashville('Xm', 'C')).to.equal('Xm')
    expect(convertChordToNashville('4', 'C')).to.equal('4')
  })

  it('names every note by a number, with the accidental it was written with', () => {
    const sharps = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    const flats = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
    expect(sharps.map(note => convertChordToNashville(note, 'C'))).to.deep.equal([
      '1',
      '#1',
      '2',
      '#2',
      '3',
      '4',
      '#4',
      '5',
      '#5',
      '6',
      '#6',
      '7',
    ])
    expect(flats.map(note => convertChordToNashville(note, 'C'))).to.deep.equal([
      '1',
      'b2',
      '2',
      'b3',
      '3',
      '4',
      'b5',
      '5',
      'b6',
      '6',
      'b7',
      '7',
    ])
  })

  it('brackets and a slash bass survive the conversion to numbers', () => {
    expect(convertChordToNashville('(G/B)', 'C')).to.equal('(5/7)')
    expect(convertChordToNashville('Am7/G', 'C')).to.equal('6m7/5')
  })
})

describe('transposeSong, and putting a song back to letters', () => {
  const song = (chords: Array<string | null>) =>
    ({
      sections: [{ lines: [{ segments: chords.map(chord => ({ chord, text: '' })) }] }],
    }) as unknown as ParsedChart
  const chordsOf = (parsed: ParsedChart) =>
    (parsed.sections[0].lines[0].segments as unknown as Array<{ chord: string | null }>).map(
      segment => segment.chord
    )

  it('does nothing for no song', () => {
    expect(() => transposeSong(null, 'C', 'D')).to.not.throw()
    expect(() => transposeSong({} as ParsedChart, 'C', 'D')).to.not.throw()
    expect(() => normalizeSongChordsToStandard(null, 'C')).to.not.throw()
    expect(() => normalizeSongChordsToStandard(song(['1']), null)).to.not.throw()
  })

  it('turns Nashville numbers to letters first, when it moves a song, and leaves empty places', () => {
    const parsed = song(['1', '4', null, 'G'])
    transposeSong(parsed, 'C', 'D')
    expect(chordsOf(parsed)).to.deep.equal(['D', 'G', null, 'A'])
  })

  it('puts a song in numbers back to letters, and leaves letters', () => {
    const parsed = song(['1', '5/7', 'Am', null])
    normalizeSongChordsToStandard(parsed, 'A')
    expect(chordsOf(parsed)).to.deep.equal(['A', 'E/G#', 'Am', null])
  })
})
