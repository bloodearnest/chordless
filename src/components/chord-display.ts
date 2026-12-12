import { html, LitElement } from 'lit'
import {
  convertChordToNashville,
  DEFAULT_NASHVILLE_MINOR,
  isNashvilleChord,
  type NashvilleMinor,
  plainChord,
  transposeChordBySemitones,
} from '../js/transpose.ts'
import { convertAccidentalsToSymbols, isBarMarker } from '../js/utils/chord-utils.ts'
import {
  type ChordDisplaySegment,
  splitChordDisplaySegments,
} from '../js/utils/lyrics-normalizer.ts'

/**
 * Small utility component that renders a chord with optional extensions.
 * Keeps extension markup consistent across all chord displays.
 */
export class ChordDisplay extends LitElement {
  static override properties = {
    chord: { type: String },
    invalid: { type: Boolean, reflect: true },
    displayAsNashville: { type: Boolean, attribute: 'display-as-nashville' },
    /** Where the numbers of a minor key count from */
    nashvilleMinor: { type: String, attribute: false },
    displayKey: { type: String, attribute: 'display-key' },
    unicodeAccidentals: { type: Boolean, attribute: 'unicode-accidentals' },
    plainNames: { type: Boolean, attribute: 'plain-names' },
    capo: { type: Number },
    capoKey: { type: String, attribute: 'capo-key' },
  }

  declare chord: string
  declare invalid: boolean
  declare displayAsNashville: boolean
  declare nashvilleMinor: NashvilleMinor
  declare displayKey: string
  declare unicodeAccidentals: boolean
  /** Notes named plainly (F, not E♯ in F♯ major): docs/TRANSPOSING.md */
  declare plainNames: boolean
  declare capo: number
  declare capoKey: string

  constructor() {
    super()
    this.chord = ''
    this.invalid = false
    this.displayAsNashville = false
    this.nashvilleMinor = DEFAULT_NASHVILLE_MINOR
    this.displayKey = ''
    this.unicodeAccidentals = false
    this.plainNames = false
    this.capo = 0
    this.capoKey = ''
  }

  override createRenderRoot() {
    // Render into light DOM so existing chord styles continue to apply
    return this
  }

  override render() {
    const text = this._getDisplayText()
    if (!text) {
      return html``
    }
    if (isBarMarker(text)) {
      return html`${text}`
    }
    return html`${this._buildSegments(text).map(segment => {
      const value = this.unicodeAccidentals
        ? convertAccidentalsToSymbols(segment.value)
        : segment.value
      return segment.type === 'extension'
        ? html`<sup class="chord-extension">${value}</sup>`
        : value
    })}`
  }

  _getDisplayText() {
    if (!this.chord) return ''
    if (this.displayAsNashville && this.displayKey) {
      return convertChordToNashville(this.chord, this.displayKey, this.nashvilleMinor)
    }
    const capoShift = this._getCapoShift()
    const shown =
      (capoShift !== 0 &&
        transposeChordBySemitones(this.chord, capoShift, this.capoKey || null)?.chord) ||
      this.chord
    // (last, so a chord moved for the capo is named plainly too)
    return this.plainNames ? plainChord(shown) : shown
  }

  _getCapoShift() {
    const capoValue = Number.isFinite(this.capo) ? Math.round(this.capo) : 0
    if (capoValue <= 0) {
      return 0
    }
    return -Math.min(capoValue, 11)
  }

  _buildSegments(text: string): ChordDisplaySegment[] {
    if (isNashvilleChord(text)) {
      return this._buildNashvilleSegments(text)
    }
    return this._buildStandardSegments(text)
  }

  _buildStandardSegments(text: string): ChordDisplaySegment[] {
    return splitChordDisplaySegments(text)
  }

  _buildNashvilleSegments(text: string): ChordDisplaySegment[] {
    let trimmed = text.trim()
    let prefix = ''
    let suffix = ''
    if (trimmed.startsWith('(') && trimmed.endsWith(')') && trimmed.length > 2) {
      prefix = '('
      suffix = ')'
      trimmed = trimmed.slice(1, -1)
    }

    const [main, bass] = trimmed.split('/')
    const segments: ChordDisplaySegment[] = []

    if (prefix) {
      segments.push({ type: 'base', value: prefix })
    }

    segments.push(...this._buildNashvilleCore(main))

    if (bass) {
      segments.push({ type: 'base', value: '/' })
      segments.push(...this._buildNashvilleCore(bass))
    }

    if (suffix) {
      segments.push({ type: 'base', value: suffix })
    }

    return segments
  }

  _buildNashvilleCore(value: string): ChordDisplaySegment[] {
    const match = value.match(/^([#b♯♭]?)([1-7])(.*)$/)
    if (!match) {
      return [{ type: 'base', value }]
    }
    const [, accidental = '', degree, extension = ''] = match
    const segments: ChordDisplaySegment[] = [{ type: 'base', value: `${accidental}${degree}` }]
    if (extension) {
      segments.push(...this._splitExtensionSegments(extension))
    }
    return segments
  }

  _splitExtensionSegments(extensionText: string): ChordDisplaySegment[] {
    // Read after a root, as a standard chord's extension is
    return splitChordDisplaySegments(`C${extensionText}`).slice(1)
  }
}

customElements.define('chord-display', ChordDisplay)

declare global {
  interface HTMLElementTagNameMap {
    'chord-display': ChordDisplay
  }
}
