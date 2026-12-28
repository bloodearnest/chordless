/** A chord as a person types it (docs/CHART_EDITOR.md, "Changing chords"): whether it is one, and what it is in the key it is written down in */
import {
  convertNashvilleChordToStandard,
  isNashvilleChord,
  type NashvilleMinor,
  parseChord,
  transposeChordBySemitones,
  transposeKeyName,
} from './transpose.ts'

/** How the chords of a section are shown to the person who types one */
export interface ChordFrame {
  /** The key the section is shown in */
  key: string
  /** The capo its chords are shapes for: they are shown this many semitones down */
  capo: number
  nashville: boolean
  nashvilleMinor: NashvilleMinor
}

const NO_CHORD = /^\(?n\.?\s?c\.?\)?$/i

/** What can come after a chord's root, the longest first */
const PARTS = /maj|min|sus|add|omit|no|dim|aug|alt|ma|mi|[mMo°øΔ∆+\-#b\d(),]/g

/**
 * Whether what comes after a root is what is played, and not any word that starts with a letter from A to G. (The parts are taken out one after
 * another: a pattern of all of them, repeated, could be read in so many ways that a long text stopped the page)
 */
const isQuality = (text: string): boolean => text.replace(PARTS, '') === ''

/** The chord a person typed, as it is written: `am7/g` is `Am7/G`. Null for what is no chord */
export function readTyped(typed: string): string | null {
  const text = typed.replace(/\s+/g, '').replace(/♯/g, '#').replace(/♭/g, 'b')
  if (NO_CHORD.test(text)) return 'N.C.'
  // (one in brackets is played or not, as the player likes)
  if (/^\(.*\)$/.test(text)) {
    const inside = readTyped(text.slice(1, -1))
    return inside && `(${inside})`
  }
  if (isNashvilleChord(text)) {
    const inC = parseChord(convertNashvilleChordToStandard(text, 'C'))
    return isQuality(inC.extensions) ? text : null
  }
  const [main = '', bass, ...more] = text
    .split('/')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
  if (more.length || (bass !== undefined && !/^[A-G][#b]?$/.test(bass))) return null
  const { root, extensions } = parseChord(main)
  if (!root || !isQuality(extensions)) return null
  return bass === undefined ? main : `${main}/${bass}`
}

/** A typed chord (`readTyped`) in the key a sheet is written in, `semitones` from the one the song is shown in */
export function asWritten(chord: string, frame: ChordFrame, semitones: number): string {
  // (a number is counted from the key, and has no capo in it; a name is read as what is shown is)
  const number = isNashvilleChord(chord)
  const named = number
    ? convertNashvilleChordToStandard(chord, frame.key, frame.nashvilleMinor)
    : chord
  const up = number || frame.nashville ? 0 : frame.capo
  const key = transposeKeyName(frame.key, semitones)
  return transposeChordBySemitones(named, up + semitones, key).chord
}
