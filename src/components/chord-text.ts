import { html } from 'lit'
import { isNashvilleChord } from '../js/chart/transpose.ts'
import { convertAccidentalsToSymbols, isBarMarker } from '../js/utils/chord-utils.ts'
import {
  type ChordDisplaySegment,
  splitChordDisplaySegments,
} from '../js/utils/lyrics-normalizer.ts'
import { type ChordView, shownChord } from '../js/utils/shown-chord.ts'

/** How a component has its chords shown */
export interface ChordTextView extends ChordView {
  /** Show accidentals as ♯ and ♭ */
  unicodeAccidentals: boolean
}

/**
 * A chord as it is shown, with its extension raised: the one place that every chart's chords are drawn by. A part of a template and not a
 * component, as a song has dozens: each as an element of its own, with its properties and its own update, made a song a seventh slower to
 * draw (docs/SPEED_TEST.md).
 *
 * Its styles are those of the component it is in (`.chord-text`, `.chord-extension`).
 */
export function renderChord(chord: string, view: ChordTextView) {
  return html`<span class="chord-text">${chordParts(shownChord(chord, view), view)}</span>`
}

function chordParts(text: string, { unicodeAccidentals }: ChordTextView) {
  if (!text || isBarMarker(text)) return text
  return segmentsOf(text).map(segment => {
    const value = unicodeAccidentals ? convertAccidentalsToSymbols(segment.value) : segment.value
    return segment.type === 'extension' ? html`<sup class="chord-extension">${value}</sup>` : value
  })
}

/** A chord, or a Nashville number, in the parts that are raised and those that are not */
export function segmentsOf(text: string): ChordDisplaySegment[] {
  return isNashvilleChord(text) ? nashvilleSegments(text) : splitChordDisplaySegments(text)
}

/** (what is in brackets that are a pair is read without them) */
export function nashvilleSegments(text: string): ChordDisplaySegment[] {
  const trimmed = text.trim()
  if (trimmed.startsWith('(') && trimmed.endsWith(')') && trimmed.length > 2) {
    return [
      { type: 'base', value: '(' },
      ...numbersOf(trimmed.slice(1, -1)),
      { type: 'base', value: ')' },
    ]
  }
  return numbersOf(trimmed)
}

/** A number, and the one in the bass if there is one */
function numbersOf(text: string): ChordDisplaySegment[] {
  const [main, bass] = text.split('/')
  return [
    ...numberSegments(main),
    ...(bass ? [{ type: 'base' as const, value: '/' }, ...numberSegments(bass)] : []),
  ]
}

function numberSegments(value: string): ChordDisplaySegment[] {
  const match = value.match(/^([#b♯♭]?)([1-7])(.*)$/)
  if (!match) return [{ type: 'base', value }]
  const [, accidental = '', degree, extension = ''] = match
  return [
    { type: 'base', value: `${accidental}${degree}` },
    // (read after a root, as a standard chord's extension is)
    ...(extension ? splitChordDisplaySegments(`C${extension}`).slice(1) : []),
  ]
}
