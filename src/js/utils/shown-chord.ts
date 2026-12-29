import {
  convertChordToNashville,
  type NashvilleMinor,
  plainChord,
  transposeChordBySemitones,
} from '../chart/transpose.ts'

/** How a person has chords shown */
export interface ChordView {
  displayAsNashville: boolean
  /** Where the numbers of a minor key count from */
  nashvilleMinor: NashvilleMinor
  displayKey: string
  /** Notes named plainly (F, not E♯ in F♯ major): docs/TRANSPOSING.md */
  plainNames: boolean
  capo: number
  capoKey: string
}

/** A chord as it is shown: as a number, or in the shapes of a capo */
export function shownChord(chord: string, view: ChordView): string {
  if (!chord) return ''
  if (view.displayAsNashville && view.displayKey) {
    return convertChordToNashville(chord, view.displayKey, view.nashvilleMinor)
  }
  const capo = Number.isFinite(view.capo) ? Math.round(view.capo) : 0
  const shown =
    (capo > 0 &&
      transposeChordBySemitones(chord, -Math.min(capo, 11), view.capoKey || null)?.chord) ||
    chord
  // (last, so a chord moved for the capo is named plainly too)
  return view.plainNames ? plainChord(shown) : shown
}
