import { css, html, LitElement, nothing } from 'lit'
import type { LibraryPlace } from '../js/library/library-spaces.ts'
import { t } from '../js/text.ts'

/** The places left out of the library list changed */
export class LeftOutChangeEvent extends Event {
  static readonly type = 'library-space-filter:change'
  readonly leftOut: string[]
  constructor(leftOut: string[]) {
    super(LeftOutChangeEvent.type, { bubbles: true, composed: true })
    this.leftOut = leftOut
  }
}

/** The list was narrowed to the songs with no lead sheet, or is all of them again */
export class NoLeadSheetChangeEvent extends Event {
  static readonly type = 'library-space-filter:no-lead-sheet'
  readonly on: boolean
  constructor(on: boolean) {
    super(NoLeadSheetChangeEvent.type, { bubbles: true, composed: true })
    this.on = on
  }
}

/**
 * A bar over the library list with a toggle for each space the songs are from: all on to start with,
 * and a space switched off has its songs left out of the list. There are none for one place, as
 * there is nothing to choose. After them, where any song has no lead sheet, is a toggle for only those songs, with how many there are.
 *
 * @fires LeftOutChangeEvent - a place was switched on or off, with the ids now left out
 * @fires NoLeadSheetChangeEvent - only the songs with no lead sheet were asked for, or all of them again
 */
export class LibrarySpaceFilter extends LitElement {
  static override properties = {
    places: { attribute: false },
    leftOut: { attribute: false },
    sheetless: { type: Number },
    onlySheetless: { type: Boolean, attribute: 'only-sheetless' },
  }

  /** The places songs are from */
  declare places: LibraryPlace[]
  /** The ids of the places switched off */
  declare leftOut: string[]
  /** How many songs have no lead sheet */
  declare sheetless: number
  /** The list is of those songs only */
  declare onlySheetless: boolean

  static override styles = css`
    :host {
      display: block;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
      padding: 0.25rem 0 0.5rem;
      font-size: var(--font-ui-small, 0.85rem);
    }
    .label {
      opacity: 0.7;
      margin-right: 0.25rem;
    }
    button {
      font: inherit;
      padding: 0.2rem 0.7rem;
      border-radius: 999px;
      border: 1px solid var(--border-light, #ccc);
      background: transparent;
      color: var(--text-secondary, #666);
      cursor: pointer;
    }
    button[data-place][aria-pressed='false'] {
      text-decoration: line-through;
      opacity: 0.7;
    }
    button[aria-pressed='true'] {
      color: var(--text-color, #222);
      border-color: var(--color-primary, #2477ad);
      background: color-mix(in srgb, var(--color-primary, #2477ad) 12%, transparent);
    }
  `

  constructor() {
    super()
    this.places = []
    this.leftOut = []
    this.sheetless = 0
    this.onlySheetless = false
  }

  private _toggle(id: string): void {
    const leftOut = this.leftOut.includes(id)
      ? this.leftOut.filter(each => each !== id)
      : [...this.leftOut, id]
    this.dispatchEvent(new LeftOutChangeEvent(leftOut))
  }

  private _renderPlaces() {
    if (this.places.length < 2) return nothing
    return html`
      <div class="bar" role="group" aria-label=${t('filter-label')}>
        <span class="label">${t('filter-spaces')}</span>
        ${this.places.map(
          place => html`<button
            type="button"
            data-place=${place.id}
            aria-pressed=${!this.leftOut.includes(place.id)}
            @click=${() => this._toggle(place.id)}
          >
            ${place.label}
          </button>`
        )}
      </div>
    `
  }

  override render() {
    // (it stays while it is on, though the last of the songs was given its lead sheet: it is the way back to the others)
    const sheets = this.sheetless > 0 || this.onlySheetless
    return html`${this._renderPlaces()}${
      sheets
        ? html`<div class="bar">
            <button
              type="button"
              class="no-lead-sheet"
              aria-pressed=${this.onlySheetless}
              @click=${() => this.dispatchEvent(new NoLeadSheetChangeEvent(!this.onlySheetless))}
            >
              ${t('filter-no-lead-sheet', { count: this.sheetless })}
            </button>
          </div>`
        : nothing
    }`
  }
}
customElements.define('library-space-filter', LibrarySpaceFilter)

declare global {
  interface HTMLElementTagNameMap {
    'library-space-filter': LibrarySpaceFilter
  }
}
