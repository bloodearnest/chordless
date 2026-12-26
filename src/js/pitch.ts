/**
 * Notes and keys as numbers: the letters, sharps and flats that the chart's range, the melody and
 * its readers and writers all need. A note is a MIDI number (60 is middle C, C4); a key signature
 * is its count of sharps (positive) or flats (negative), MusicXML's `fifths`.
 */
import { getKeyOffset, type NoteNames, noteInKey, plainNote } from './transpose.ts'

export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B'

/** The letters from C, as a note's step counts them (C is 0, B is 6) */
export const STEPS: readonly Step[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B']

/** Semitones above C of each white note */
const SEMITONES: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** The letters a key signature's sharps fall on, in the order they are added; its flats are the reverse */
const SHARP_ORDER: readonly Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B']

/** Fifths from C of each letter's major key */
const FIFTHS_OF_LETTER: Record<Step, number> = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 }

/** The MIDI number of a named note */
export function midiOf(step: Step, alter: number, octave: number): number {
  return (octave + 1) * 12 + SEMITONES[step] + alter
}

/** What a written sharp or flat ('#', '♯', 'b', '♭', or none) does to a note */
export function alterOf(accidental: string | undefined): number {
  return accidental === '#' || accidental === '♯' ? 1 : accidental ? -1 : 0
}

/** A key name read: 'F#m' is F, a sharp, minor. Null if it is not a key */
export function parseKey(key: string): { step: Step; alter: number; minor: boolean } | null {
  const m = /^([A-G])([#b♯♭]?)(m|min|minor)?$/.exec(key.trim())
  return m ? { step: m[1] as Step, alter: alterOf(m[2]), minor: Boolean(m[3]) } : null
}

/** Key signature of a key name, sharps positive: 'Bb' is -2, 'Em' is 1. Null if it is not a key */
export function fifthsOfKey(key: string): number | null {
  const parsed = parseKey(key)
  if (!parsed) return null
  return FIFTHS_OF_LETTER[parsed.step] + 7 * parsed.alter - (parsed.minor ? 3 : 0)
}

/**
 * Whether a key signature (sharps positive, flats negative) is a key's: the major key of the
 * signature, or the minor of the same, by pitch, so D flat and C sharp are the same. A key that is
 * not one to be read (no way to tell) is taken to match.
 */
export function signatureMatchesKey(signature: number, key: string): boolean {
  const fifths = fifthsOfKey(key)
  // (signatures twelve fifths apart are the same keys named another way)
  return fifths === null || (((signature - fifths) % 12) + 12) % 12 === 0
}

/** The alteration each letter has from a key signature: in G major F is 1 and the rest are 0 */
export function keyAlters(fifths: number): Record<Step, number> {
  const out: Record<Step, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 }
  const order = fifths >= 0 ? SHARP_ORDER : [...SHARP_ORDER].reverse()
  for (const step of order.slice(0, Math.abs(fifths))) out[step] = fifths >= 0 ? 1 : -1
  return out
}

/** The major key, and its relative minor, of each key signature from seven flats to seven sharps */
const MAJOR_OF_SIGNATURE = 'Cb Gb Db Ab Eb Bb F C G D A E B F# C#'.split(' ')
const MINOR_OF_SIGNATURE = 'Ab Eb Bb F C G D A E B F# C# G# D# A#'.split(' ')

/** The major key of a key signature: 2 is D. A minor key's signature says its relative major */
export const majorKeyOf = (signature: number): string =>
  MAJOR_OF_SIGNATURE[Math.max(-7, Math.min(7, signature)) + 7] as string

/** A key signature in words: '1 sharp (G major or E minor)' */
export function describeSignature(signature: number): string {
  const count = Math.abs(signature)
  const accidentals =
    signature === 0
      ? 'no sharps or flats'
      : `${count} ${signature > 0 ? 'sharp' : 'flat'}${count > 1 ? 's' : ''}`
  const at = Math.max(-7, Math.min(7, signature)) + 7
  return `${accidentals} (${MAJOR_OF_SIGNATURE[at]} major or ${MINOR_OF_SIGNATURE[at]} minor)`
}

/**
 * A note's name in a key, with its octave: 'F#5' in G, 'Eb5' in Bb, 'E#4' in F# (docs/TRANSPOSING.md, "Naming notes"), or
 * 'F4' there when the person wants plain names. A score is written by the scale whatever is wanted: on a staff E♯ in F♯
 * major needs no sign, and F would need a natural.
 */
export function noteName(midi: number, key: string, names: NoteNames = 'scale'): string {
  const scale = noteInKey(midi, key)
  const name = names === 'plain' ? plainNote(scale) : scale
  const step = name[0] as Step
  // (the octave of the letter: B♯3 is the C of octave 4 by its number, C♭5 the B of octave 4)
  const octave = (midi - SEMITONES[step] - alterOf(name[1])) / 12 - 1
  return `${name}${octave}`
}

/**
 * The semitones from one key to another by the nearest way round, as the key picker lists them:
 * G to A is up two, and B to C up one, not down eleven. A melody moved the long way would be an
 * octave out.
 */
export function semitonesBetween(from: string, to: string): number {
  return ((((getKeyOffset(from, to) + 6) % 12) + 12) % 12) - 6
}
