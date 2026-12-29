import { css, html, LitElement } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import { DEFAULT_NASHVILLE_MINOR, type NashvilleMinor } from '../js/chart/transpose.ts'
import { isBarMarker } from '../js/utils/chord-utils.ts'
import './chord-display.ts'

/** One bar of a chord line: its chords and the bar line that ends it */
export interface Measure {
  chords?: string[]
  bar?: string | null
}

/** A group of chord lines laid out by bar */
export interface BarGroupData {
  measuresPerLine: Measure[][]
  maxMeasures?: number
}

export class BarGroup extends LitElement {
  static override properties = {
    data: { type: Object, attribute: false },
    displayAsNashville: { type: Boolean, attribute: 'display-as-nashville' },
    /** Where the numbers of a minor key count from */
    nashvilleMinor: { type: String, attribute: false },
    /** Show accidentals as ♯ and ♭ */
    unicodeAccidentals: { type: Boolean, attribute: 'unicode-accidentals' },
    plainNames: { type: Boolean, attribute: 'plain-names' },
    displayKey: { type: String, attribute: 'display-key' },
    capo: { type: Number },
    capoKey: { type: String, attribute: 'capo-key' },
  }

  declare data: BarGroupData | null
  declare displayAsNashville: boolean
  declare nashvilleMinor: NashvilleMinor
  declare unicodeAccidentals: boolean
  /** Notes named plainly (F, not E♯ in F♯ major): docs/TRANSPOSING.md */
  declare plainNames: boolean
  declare displayKey: string
  declare capo: number
  declare capoKey: string

  static override styles = css`
    .bar-group {
      margin-bottom: 0.5rem;
      display: grid;
      width: fit-content;
      gap: 0;
    }

    .bar-group .chord-line {
      display: contents;
    }

    .measure {
      display: flex;
      align-items: flex-start;
    }

    .measure.first-measure .bar-marker {
      margin-left: 0;
    }

    .measure.last-measure .bar-marker {
      margin-left: auto;
    }

    .measure:not(.first-measure):not(.last-measure) .bar-marker {
      margin-left: auto;
    }

    .chord-segment {
      display: inline-flex;
      flex-direction: column;
      white-space: pre;
      padding-right: 0.25em;
    }

    .chord-segment.chord-only {
      padding-right: 0.5em;
    }

    .chord-segment.chord-only.bar-marker .chord {
      color: var(--text-tertiary, #95a5a6);
    }

    .chord {
      color: var(--chord-tint-ink, var(--chord-color, #1d6a9c));
      font-weight: bold;
      font-size: var(--font-chords);
      line-height: 1.1em;
      padding-right: 0.25em;
      font-family: var(--font-family-chords, 'Source Sans Pro', 'Segoe UI', sans-serif);
      display: inline-block;
      white-space: nowrap;
    }

    /* A tint behind the chords (Preferences: Chord highlight); the bleed is a shadow, so no chord
       moves or measures wider */
    .chord chord-display {
      background: var(--chord-tint-bg, transparent);
      border-radius: 0.2em;
      box-shadow: 0.12em 0 0 var(--chord-tint-bg, transparent), -0.12em 0 0 var(--chord-tint-bg, transparent);
    }

    .chord.bar {
      color: var(--text-tertiary, #95a5a6);
      font-weight: normal;
    }

    .chord.bar chord-display {
      background: none;
      box-shadow: none;
    }

    .chord sup.chord-extension {
      display: inline-block;
      font-size: calc(var(--font-chords) * 0.75);
      line-height: 1;
      vertical-align: baseline;
      transform: translateY(-0.3em);
      margin-left: 0.05em;
    }
  `

  constructor() {
    super()
    this.data = null
    this.displayAsNashville = false
    this.nashvilleMinor = DEFAULT_NASHVILLE_MINOR
    this.unicodeAccidentals = false
    this.plainNames = false
    this.displayKey = ''
    this.capo = 0
    this.capoKey = ''
  }

  override render() {
    if (!this.data?.measuresPerLine?.length) {
      return html``
    }

    const maxColumns = Math.max(this.data.maxMeasures || 0, 1)

    return html`
      <div class="bar-group" style="grid-template-columns: repeat(${maxColumns}, auto);">
        ${this.data.measuresPerLine.map(
          (measures: Measure[], lineIndex: number) => html`
            <div class="chord-line bar-aligned" data-bar-line-index=${lineIndex}>
              ${Array.from({ length: maxColumns }).map((_, measureIndex) => {
                const measure = measures[measureIndex] || null
                const measureClasses = classMap({
                  measure: true,
                  'first-measure': measureIndex === 0,
                  'last-measure': measureIndex === maxColumns - 1,
                })
                return html`
                  <span class=${measureClasses}>
                    ${
                      measure
                        ? [
                            (measure.chords || []).map((chord: string) =>
                              this._renderChordOnlySegment(chord)
                            ),
                            measure.bar ? this._renderBarMarker(measure.bar) : '',
                          ]
                        : ''
                    }
                  </span>
                `
              })}
            </div>
          `
        )}
      </div>
    `
  }

  _renderChordOnlySegment(chordText: string) {
    if (!chordText) return html``
    return html` <span class="chord-segment chord-only"> ${this._renderChord(chordText)} </span> `
  }

  _renderBarMarker(barText: string) {
    return html`
      <span class="chord-segment chord-only bar-marker">
        <span class="chord bar">${barText}</span>
      </span>
    `
  }

  _renderChord(chordText: string) {
    const classes = classMap({
      chord: true,
      bar: isBarMarker(chordText),
    })
    return html`
      <span class=${classes}>
        <chord-display
          .chord=${chordText}
          .displayKey=${this.displayKey}
          .displayAsNashville=${this.displayAsNashville}
          .nashvilleMinor=${this.nashvilleMinor}
          .unicodeAccidentals=${this.unicodeAccidentals}
          .plainNames=${this.plainNames}
          .capo=${this.capo}
          .capoKey=${this.capoKey}
        ></chord-display>
      </span>
    `
  }
}

customElements.define('bar-group', BarGroup)

declare global {
  interface HTMLElementTagNameMap {
    'bar-group': BarGroup
  }
}
