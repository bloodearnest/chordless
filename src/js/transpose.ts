import type { ParsedChart } from './data-types.ts'

// Musical transposition module for chord charts

interface KeyInfo {
  mode: 'major' | 'minor'
  sharps?: number
  flats?: number
  useFlats: boolean
}

/** Which way to name a note that has two names (C# or Db) */
type Accidental = 'sharp' | 'flat'

/**
 * Key information database
 * Defines which keys are major/minor and whether they use sharps or flats
 */
const KEY_INFO: Record<string, KeyInfo> = {
  // Major keys (sharps)
  C: { mode: 'major', sharps: 0, useFlats: false },
  G: { mode: 'major', sharps: 1, useFlats: false },
  D: { mode: 'major', sharps: 2, useFlats: false },
  A: { mode: 'major', sharps: 3, useFlats: false },
  E: { mode: 'major', sharps: 4, useFlats: false },
  B: { mode: 'major', sharps: 5, useFlats: false },
  'F#': { mode: 'major', sharps: 6, useFlats: false },
  'C#': { mode: 'major', sharps: 7, useFlats: false },

  // Major keys (flats)
  F: { mode: 'major', flats: 1, useFlats: true },
  Bb: { mode: 'major', flats: 2, useFlats: true },
  Eb: { mode: 'major', flats: 3, useFlats: true },
  Ab: { mode: 'major', flats: 4, useFlats: true },
  Db: { mode: 'major', flats: 5, useFlats: true },
  Gb: { mode: 'major', flats: 6, useFlats: true },
  Cb: { mode: 'major', flats: 7, useFlats: true },

  // Minor keys (sharps)
  Am: { mode: 'minor', sharps: 0, useFlats: false },
  Em: { mode: 'minor', sharps: 1, useFlats: false },
  Bm: { mode: 'minor', sharps: 2, useFlats: false },
  'F#m': { mode: 'minor', sharps: 3, useFlats: false },
  'C#m': { mode: 'minor', sharps: 4, useFlats: false },
  'G#m': { mode: 'minor', sharps: 5, useFlats: false },
  'D#m': { mode: 'minor', sharps: 6, useFlats: false },
  'A#m': { mode: 'minor', sharps: 7, useFlats: false },

  // Minor keys (flats)
  Dm: { mode: 'minor', flats: 1, useFlats: true },
  Gm: { mode: 'minor', flats: 2, useFlats: true },
  Cm: { mode: 'minor', flats: 3, useFlats: true },
  Fm: { mode: 'minor', flats: 4, useFlats: true },
  Bbm: { mode: 'minor', flats: 5, useFlats: true },
  Ebm: { mode: 'minor', flats: 6, useFlats: true },
  Abm: { mode: 'minor', flats: 7, useFlats: true },
}

/**
 * Chromatic scale with both sharp and flat names
 */
const NOTES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const NOTES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

/**
 * Convert note to semitone number (C=0, C#=1, etc.)
 */
export function noteToSemitone(note: string): number {
  let normalized = note.replace(/♯/, '#').replace(/♭/, 'b')

  // Handle enharmonic edge cases
  if (normalized === 'E#' || normalized === 'Fb') normalized = normalized === 'E#' ? 'F' : 'E'
  if (normalized === 'B#' || normalized === 'Cb') normalized = normalized === 'B#' ? 'C' : 'B'

  let index = NOTES_SHARP.indexOf(normalized)
  if (index !== -1) return index
  index = NOTES_FLAT.indexOf(normalized)
  return index
}

/**
 * Convert semitone number to note name
 * Special handling: B becomes Cb in very flat keys (Gb, Cb)
 */
function semitoneToNote(
  semitone: number,
  useFlats: boolean,
  targetKey: string | null | undefined,
  preferredAccidental: Accidental | null = null
): string {
  const normalized = ((semitone % 12) + 12) % 12
  let useFlatNaming = useFlats

  if (preferredAccidental === 'flat') {
    useFlatNaming = true
  } else if (preferredAccidental === 'sharp') {
    useFlatNaming = false
  } else if (targetKey) {
    const keyRoot = extractKeyRoot(targetKey)
    const targetSemitone = keyRoot ? noteToSemitone(keyRoot) : -1
    if (targetSemitone !== -1) {
      const diff = (((normalized - targetSemitone) % 12) + 12) % 12
      const defaultAccidental: Accidental | undefined = DEFAULT_ACCIDENTAL_BY_DIFF[diff]
      if (defaultAccidental === 'flat') {
        useFlatNaming = true
      } else if (defaultAccidental === 'sharp') {
        useFlatNaming = false
      }
    }
  }

  // (a note in a key is named by its scale first, nameInKey: this is for what that cannot name, so the Cb of Gb and Cb
  // major is not needed here)
  return useFlatNaming ? NOTES_FLAT[normalized] : NOTES_SHARP[normalized]
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const LETTER_PITCH = [0, 2, 4, 5, 7, 9, 11]
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]

/** The name of a pitch written on a letter, or nothing if it would need a double sharp or flat (docs/TRANSPOSING.md) */
function nameOnLetter(letter: number, pitch: number): string | undefined {
  const diff = (((pitch - LETTER_PITCH[letter]) % 12) + 12) % 12
  if (diff === 0) return LETTERS[letter]
  if (diff === 1) return `${LETTERS[letter]}#`
  if (diff === 11) return `${LETTERS[letter]}b`
  return undefined
}

/**
 * Notes outside the scale, by semitones above the tonic: the degrees (counted from 0 at the tonic's
 * letter) they can be named on, the usual first. A major key counts from its tonic, a minor key
 * from its own: ♭2, ♯3, ♯4, ♯6 and ♯7 (the notes the natural minor scale has are already named by rule 2)
 */
const OUTSIDE_MAJOR: Record<number, number[]> = {
  1: [0, 1],
  3: [2, 1],
  6: [3, 4],
  8: [5, 4],
  10: [6, 5],
}
const OUTSIDE_MINOR: Record<number, number[]> = {
  1: [1, 0],
  4: [2, 3],
  6: [3, 4],
  9: [5, 6],
  11: [6, 0],
}

/**
 * A note named by its place in the key (docs/TRANSPOSING.md): a note in the key's scale takes the letter
 * of its degree; any other is a raised or lowered degree, the way it was written if it was written
 * with a sharp or a flat. Nothing when the key is not one, or nothing fits without a double accidental.
 */
function nameInKey(pitch: number, key: string, written: Accidental | null): string | undefined {
  const root = extractKeyRoot(key)
  const tonic = root ? noteToSemitone(root) : -1
  if (!root || tonic === -1) return undefined
  const minor = /^[A-G][#b♯♭]?m(?!aj)/i.test(key)
  const tonicLetter = LETTERS.indexOf(root[0])
  // (the scale is the key's own, or a minor key's relative major, two letters and three semitones up)
  const scaleLetter = (tonicLetter + (minor ? 2 : 0)) % 7
  const scalePitch = tonic + (minor ? 3 : 0)
  const above = (((pitch - scalePitch) % 12) + 12) % 12
  const degree = MAJOR_SCALE.indexOf(above)
  if (degree !== -1) return nameOnLetter((scaleLetter + degree) % 7, pitch)

  const fromTonic = (((pitch - tonic) % 12) + 12) % 12
  // (the tables hold every note the scale has not)
  const candidates = (minor ? OUTSIDE_MINOR : OUTSIDE_MAJOR)[minor ? fromTonic : above] as number[]
  const names = candidates
    .map(candidate => nameOnLetter((tonicLetter + candidate) % 7, pitch))
    .filter((name): name is string => name !== undefined)
  const wanted = written === 'sharp' ? '#' : written === 'flat' ? 'b' : null
  return names.find(name => wanted && name.endsWith(wanted)) ?? names[0]
}

/**
 * A note (a pitch, any octave) named in a key by the rule chords are named by (docs/TRANSPOSING.md): its letter from its
 * place in the key's scale, so F♯ major has E♯ and C♭ major F♭; by the key's side (sharps or flats) where the rule has no
 * name without a double sharp or flat, or the key is not one
 */
export function noteInKey(pitch: number, key: string): string {
  return nameInKey(pitch, key, null) ?? semitoneToNote(pitch, usesFlats(key), key, null)
}

/** How notes are named for a person: by the key's scale (E♯ in F♯ major, docs/TRANSPOSING.md), or plain (F) */
export type NoteNames = 'scale' | 'plain'

/** The four names a scale can give that a plain name avoids, and the white notes they sound */
const PLAIN: Record<string, string> = {
  'E#': 'F',
  'E♯': 'F',
  'B#': 'C',
  'B♯': 'C',
  Fb: 'E',
  'F♭': 'E',
  Cb: 'B',
  'C♭': 'B',
}

/** A note's plain name: E♯, B♯, F♭ and C♭ as the white notes they sound (F, C, E, B), any other as it is */
export function plainNote(name: string): string {
  return PLAIN[name] ?? name
}

/** A chord with its root and bass by their plain names (`E#m7/B#` is `Fm7/C`); anything else as it is */
export function plainChord(chord: string): string {
  const parsed = parseChord(chord)
  if (!parsed.isValid || parsed.isSpecial || !parsed.root) return chord
  const root = plainNote(parsed.root)
  const bass = parsed.bass ? plainNote(parsed.bass) : null
  if (root === parsed.root && bass === parsed.bass) return chord
  return `${parsed.wrapperPrefix}${root}${parsed.extensions}${bass ? `/${bass}` : ''}${parsed.wrapperSuffix}`
}

/** A chord taken apart (see parseChord) */
export interface ParsedChord {
  root: string | null
  extensions: string
  bass: string | null
  isValid: boolean
  /** A bar line or other mark that is not a chord to transpose */
  isSpecial?: boolean
  original: string
  /** '(' and ')' when the chord was in brackets, else '' */
  wrapperPrefix: string
  wrapperSuffix: string
}

/** The result of transposing a chord */
export interface TransposeResult {
  chord: string
  transposed: boolean
  valid: boolean
}

/**
 * Parse a chord string into components
 */
/**
 * Split off the brackets round a chord. A chord can be wrapped by one pair, or by half of a pair
 * that spans two chords ("[(Gsus] [G)]"): a leading '(' is always a wrapper, and a trailing ')' is
 * one unless it closes a '(' inside the chord, as in "Am7(4)".
 */
function splitParentheses(text: string): { prefix: string; core: string; suffix: string } {
  let core = text
  let prefix = ''
  let suffix = ''
  if (core.startsWith('(') && core.length > 1) {
    prefix = '('
    core = core.slice(1).trim()
  }
  const opened = core.split('(').length - 1
  const closed = core.split(')').length - 1
  if (core.endsWith(')') && closed > opened) {
    suffix = ')'
    core = core.slice(0, -1).trim()
  }
  return { prefix, core, suffix }
}

export function parseChord(chordString: string): ParsedChord {
  // Skip special non-chord values
  if (
    !chordString ||
    chordString === '.' ||
    chordString === 'N.C.' ||
    chordString === '|' ||
    chordString === '||' ||
    chordString === '||:' ||
    chordString === ':||'
  ) {
    return {
      root: null,
      extensions: '',
      bass: null,
      isValid: true,
      isSpecial: true,
      original: chordString,
      wrapperPrefix: '',
      wrapperSuffix: '',
    }
  }

  const original = chordString
  const {
    prefix: wrapperPrefix,
    core: coreChord,
    suffix: wrapperSuffix,
  } = splitParentheses((chordString || '').trim())

  // Split on slash to separate bass note
  const parts = coreChord.split('/')
  const mainPart = parts[0]
  const bassPart = parts.length > 1 ? parts[1] : null

  // Parse root note (1-2 characters: letter + optional accidental)
  const rootMatch = mainPart.match(/^([A-G][#b♯♭]?)/)
  if (!rootMatch) {
    return {
      root: null,
      extensions: '',
      bass: null,
      isValid: false,
      original,
      wrapperPrefix,
      wrapperSuffix,
    }
  }

  const root = rootMatch[1].replace(/♯/, '#').replace(/♭/, 'b')
  const extensions = mainPart.substring(root.length)

  // Parse bass note if present
  let bass: string | null = null
  if (bassPart) {
    const bassMatch = bassPart.match(/^([A-G][#b♯♭]?)/)
    if (bassMatch) {
      bass = bassMatch[1].replace(/♯/, '#').replace(/♭/, 'b')
    }
  }

  return {
    root,
    extensions,
    bass,
    isValid: true,
    isSpecial: false,
    original,
    wrapperPrefix,
    wrapperSuffix,
  }
}

/**
 * Transpose a single note by semitones
 */
export function transposeNote(
  note: string | null | undefined,
  semitones: number,
  useFlats: boolean,
  targetKey?: string | null,
  preferredAccidental: Accidental | null = null
): string | null {
  if (!note) return null
  const originalSemitone = noteToSemitone(note)
  if (originalSemitone === -1) return null
  const newSemitone = originalSemitone + semitones
  return semitoneToNote(newSemitone, useFlats, targetKey, preferredAccidental)
}

/** The keys a person is offered, from C up a semitone at a time: no Db, Gb or Cb (C#, F# and B stand for them), nor D#m, G#m or A#m */
const OFFERED_MAJOR = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const OFFERED_MINOR = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'Abm', 'Am', 'Bbm', 'Bm']

/**
 * The keys offered for moving a song from a key: the twelve in the key's own mode, one for each
 * note, with the key in the middle (the sixth, so five are above it and six below) and higher keys
 * first. A key that is not offered (Db) has its twin (C#) in its place. None for what is not a key.
 */
export function getAvailableKeys(currentKey: string | null | undefined): string[] {
  const keyInfo = currentKey ? KEY_INFO[currentKey] : undefined
  if (!currentKey || !keyInfo) return []
  const offered = keyInfo.mode === 'major' ? OFFERED_MAJOR : OFFERED_MINOR
  const tonic = noteToSemitone(currentKey.replace(/m$/, ''))
  return offered.map((_, place) => offered[(((tonic + 5 - place) % 12) + 12) % 12])
}

/**
 * Calculate semitone offset between two keys
 */
export function getKeyOffset(
  fromKey: string | null | undefined,
  toKey: string | null | undefined
): number {
  if (!fromKey || !toKey) return 0

  // Get root notes of keys (strip 'm' for minor)
  const fromRoot = fromKey.replace(/m$/, '')
  const toRoot = toKey.replace(/m$/, '')

  const fromSemitone = noteToSemitone(fromRoot)
  const toSemitone = noteToSemitone(toRoot)

  if (fromSemitone === -1 || toSemitone === -1) return 0

  return toSemitone - fromSemitone
}

/**
 * Transpose a chord from one key to another
 */
export function transposeChord(
  chordString: string,
  fromKey: string | null | undefined,
  toKey: string | null | undefined
): TransposeResult {
  const parsed = parseChord(chordString)

  // Special chords pass through unchanged
  if (parsed.isSpecial) {
    return {
      chord: parsed.original,
      transposed: true,
      valid: true,
    }
  }

  // Invalid chords are marked but returned unchanged
  if (!parsed.isValid) {
    return {
      chord: parsed.original,
      transposed: false,
      valid: false,
    }
  }

  // Calculate transposition
  const semitones = getKeyOffset(fromKey, toKey)
  if (semitones === 0) {
    return {
      chord: parsed.original,
      transposed: true,
      valid: true,
    }
  }

  return { chord: shiftChord(parsed, semitones, toKey), transposed: true, valid: true }
}

/**
 * A valid chord with its root and bass moved by semitones, and what comes with them kept: the
 * extensions, and the brackets round it all
 */
function shiftChord(
  parsed: ParsedChord,
  semitones: number,
  targetKey: string | null | undefined
): string {
  // (a valid chord's root and bass are notes we can name: parseChord only takes A to G)
  const shift = (note: string) => {
    const pitch = noteToSemitone(note) + semitones
    const written = determineAccidentalPreference(note)
    return (
      (targetKey && nameInKey(pitch, targetKey, written)) ||
      semitoneToNote(pitch, usesFlats(targetKey), targetKey, written)
    )
  }
  const bass = parsed.bass ? `/${shift(parsed.bass)}` : ''
  return `${parsed.wrapperPrefix}${shift(parsed.root as string)}${parsed.extensions}${bass}${parsed.wrapperSuffix}`
}

export function transposeChordBySemitones(
  chordString: string,
  semitones: number,
  targetKey: string | null = null
): TransposeResult {
  const parsed = parseChord(chordString)

  if (parsed.isSpecial) {
    return {
      chord: parsed.original,
      transposed: true,
      valid: true,
    }
  }

  if (!parsed.isValid) {
    return {
      chord: parsed.original,
      transposed: false,
      valid: false,
    }
  }

  if (!semitones) {
    return {
      chord: parsed.original,
      transposed: false,
      valid: true,
    }
  }

  return {
    chord: shiftChord(parsed, semitones, targetKey),
    transposed: true,
    valid: true,
  }
}

/**
 * Transpose all chords in parsed song structure
 * Modifies the parsed structure in place
 *
 * A section in another key (after a `{keychange}`) moves by as much as the song does, from its own key to that key moved
 * (G to A moves a section in D to E), and its chords are named for that key; its `key` is moved with them.
 */
export function transposeSong(
  parsed: ParsedChart | null | undefined,
  fromKey: string | null | undefined,
  toKey: string | null | undefined,
  minor: NashvilleMinor = DEFAULT_NASHVILLE_MINOR
): void {
  if (!parsed?.sections) return
  const semitones = getKeyOffset(fromKey, toKey)

  for (const section of parsed.sections) {
    const from = section.key || fromKey
    const to = section.key ? transposeKeyName(section.key, semitones) : toKey
    if (section.key) section.key = to as string
    for (const line of section.lines) {
      for (const segment of line.segments) {
        if (segment.chord) {
          if (isNashvilleChord(segment.chord) && from) {
            const converted = convertNashvilleChordToStandard(segment.chord, from, minor)
            segment.chord = converted
          }
          const result = transposeChord(segment.chord, from, to)
          segment.chord = result.chord
          segment.transposed = result.transposed
          segment.valid = result.valid
        }
      }
    }
  }
}

export function transposeKeyName(key: string, semitones: number): string {
  if (!key || !semitones) return key
  const mode = KEY_INFO[key]?.mode || (key.endsWith('m') ? 'minor' : 'major')
  const root = extractKeyRoot(key)
  if (!root) return key
  const targetSemitone = (((noteToSemitone(root) + semitones) % 12) + 12) % 12
  const candidates = Object.keys(KEY_INFO).filter(candidate => {
    const info = KEY_INFO[candidate]
    if (info.mode !== mode) return false
    const candidateRoot = extractKeyRoot(candidate)
    return candidateRoot !== null && noteToSemitone(candidateRoot) === targetSemitone
  })
  // The key with the fewest sharps or flats (Bb up a semitone is B, not Cb): the easiest to play.
  // Where two names tie (F# and Gb), the one that suits the key it came from
  const accidentals = (name: string) => {
    const info = KEY_INFO[name]
    return 'sharps' in info ? (info.sharps ?? 0) : (info.flats ?? 0)
  }
  const fewest = Math.min(...candidates.map(accidentals))
  const easiest = candidates.filter(name => accidentals(name) === fewest)
  const wantFlats = determineAccidentalPreference(root) === 'flat'
  return easiest.find(name => name.includes('b') === wantFlats) ?? easiest[0]
}

const DEGREE_OFFSETS: Record<number, number> = {
  1: 0,
  2: 2,
  3: 4,
  4: 5,
  5: 7,
  6: 9,
  7: 11,
}

const DEFAULT_ACCIDENTAL_BY_DIFF: Record<number, Accidental> = {
  1: 'sharp',
  3: 'flat',
  6: 'sharp',
  8: 'flat',
  10: 'flat',
}

const NASHVILLE_CORE_REGEX = /^([#b♯♭]?)([1-7])(.*)$/

function extractKeyRoot(key: string | null | undefined): string | null {
  if (!key) return null
  const match = key.match(/^([A-G][#b♯♭]?)/)
  return match ? match[1].replace(/♯/, '#').replace(/♭/, 'b') : null
}

/** Whether a key is written with flats (when nothing better says how to name a note in it) */
function usesFlats(key: string | null | undefined): boolean {
  return !!key && !!(KEY_INFO[key] || KEY_INFO[key.replace(/m$/, '')])?.useFlats
}

function accidentToOffset(accidental: string | undefined): number {
  if (!accidental) return 0
  return accidental === '#' || accidental === '♯' ? 1 : -1
}

export function isNashvilleChord(chordText: string | null | undefined): boolean {
  if (!chordText) return false
  const text = splitParentheses(chordText.trim()).core
  const parts = text.split('/')
  if (!NASHVILLE_CORE_REGEX.test(parts[0])) return false
  if (parts[1] && !NASHVILLE_CORE_REGEX.test(parts[1])) return false
  return true
}

/**
 * Where the numbers of a minor key count from. Both are in use:
 * - 'relative-major' (the original system, and the default): the key's relative major, so `6m` is the
 *   tonic of a minor song and `1` is its third
 * - 'tonic': the minor tonic, so `1m` is the tonic, and the minor scale is 1 2 b3 4 5 b6 b7
 * (a major key counts from its tonic either way)
 */
export type NashvilleMinor = 'relative-major' | 'tonic'

export const DEFAULT_NASHVILLE_MINOR: NashvilleMinor = 'relative-major'

/** The semitone Nashville numbers count from in a key */
function nashvilleOrigin(key: string, keyRoot: string, minor: NashvilleMinor): number {
  const isMinor = /^[A-G][#b♯♭]?m(?!aj)/i.test(key)
  return noteToSemitone(keyRoot) + (isMinor && minor === 'relative-major' ? 3 : 0)
}

/**
 * The note a Nashville number is in a key, or null if the key is not one. Numbers count from the
 * major key (the key's relative major, for a minor key: 6m is the tonic of a minor song)
 */
function convertDegreeToNote(
  degreeMatch: RegExpMatchArray,
  key: string,
  minor: NashvilleMinor
): string | null {
  const keyRoot = extractKeyRoot(key)
  if (!keyRoot) return null
  const accidental = accidentToOffset(degreeMatch[1])
  const offset = DEGREE_OFFSETS[Number(degreeMatch[2])]
  const origin = nashvilleOrigin(key, keyRoot, minor)
  const targetSemitone = origin + offset + accidental
  // (a number is a degree, so it takes that degree's letter: 4 in G is C)
  const isMinor = /^[A-G][#b♯♭]?m(?!aj)/i.test(key)
  const originLetter =
    (LETTERS.indexOf(keyRoot[0]) + (isMinor && minor === 'relative-major' ? 2 : 0)) % 7
  const named = nameOnLetter((originLetter + Number(degreeMatch[2]) - 1) % 7, targetSemitone)
  if (named) return named
  return semitoneToNote(targetSemitone, usesFlats(key), key)
}

export function convertNashvilleChordToStandard(
  chordText: string,
  key: string | null | undefined,
  minor: NashvilleMinor = DEFAULT_NASHVILLE_MINOR
): string {
  if (!isNashvilleChord(chordText) || !key) {
    return chordText
  }
  const { prefix, core: text, suffix } = splitParentheses(chordText.trim())
  // (it is a Nashville chord: the root, and the bass if there is one, match)
  const parts = text.split('/')
  const mainMatch = parts[0].match(NASHVILLE_CORE_REGEX) as RegExpMatchArray
  const rootNote = convertDegreeToNote(mainMatch, key, minor)
  if (!rootNote) return chordText
  let chord = rootNote + mainMatch[3]
  if (parts[1]) {
    chord += `/${convertDegreeToNote(parts[1].match(NASHVILLE_CORE_REGEX) as RegExpMatchArray, key, minor)}`
  }
  return `${prefix}${chord}${suffix}`
}

function determineAccidentalPreference(note: string | null | undefined): Accidental | null {
  if (!note) return null
  if (note.includes('b') || note.includes('♭')) return 'flat'
  if (note.includes('#') || note.includes('♯')) return 'sharp'
  return null
}

/** A scale degree as written in Nashville numbers: '#', 'b' or '' before 1 to 7 */
interface Degree {
  accidental: string
  degree: string
}

/**
 * The Nashville number for a distance in semitones above the key. A note that is not in the
 * major scale is a sharpened degree or a flattened one: the preference says which, else the
 * usual one for that distance (#1, b3, #4, b6, b7).
 */
function findDegreeForSemitone(diff: number, preference: Accidental | null = null): Degree {
  const normalized = ((diff % 12) + 12) % 12
  const degrees = Object.entries(DEGREE_OFFSETS)
  const natural = degrees.find(([, offset]) => offset === normalized)
  if (natural) return { accidental: '', degree: natural[0] }

  const accidental = (preference ?? DEFAULT_ACCIDENTAL_BY_DIFF[normalized]) === 'sharp' ? '#' : 'b'
  const next = accidental === '#' ? 1 : 11
  const [degree] = degrees.find(([, offset]) => (offset + next) % 12 === normalized) as [
    string,
    number,
  ]
  return { accidental, degree }
}

export function convertChordToNashville(
  chordText: string,
  key: string | null | undefined,
  minor: NashvilleMinor = DEFAULT_NASHVILLE_MINOR
): string {
  if (!key || !chordText) return chordText
  if (isNashvilleChord(chordText)) {
    return chordText
  }
  const parsed = parseChord(chordText)
  const keyRoot = extractKeyRoot(key)
  // (a bar line, or something that is no chord, or a key that is no key, is left as it is)
  if (!parsed.root || !keyRoot) return chordText
  const keySemitone = nashvilleOrigin(key, keyRoot, minor)
  const degree = (note: string) => {
    const { accidental, degree } = findDegreeForSemitone(
      noteToSemitone(note) - keySemitone,
      determineAccidentalPreference(note)
    )
    return `${accidental}${degree}`
  }
  const bass = parsed.bass ? `/${degree(parsed.bass)}` : ''
  return `${parsed.wrapperPrefix}${degree(parsed.root)}${parsed.extensions}${bass}${parsed.wrapperSuffix}`
}

export function normalizeSongChordsToStandard(
  parsed: ParsedChart | null | undefined,
  key: string | null | undefined,
  minor: NashvilleMinor = DEFAULT_NASHVILLE_MINOR
): void {
  if (!parsed?.sections || !key) {
    return
  }
  for (const section of parsed.sections) {
    // (numbers count from the key of the section: its own, after a `{keychange}`)
    const sectionKey = section.key || key
    for (const line of section.lines) {
      for (const segment of line.segments) {
        if (segment.chord && isNashvilleChord(segment.chord)) {
          segment.chord = convertNashvilleChordToStandard(segment.chord, sectionKey, minor)
        }
      }
    }
  }
}
