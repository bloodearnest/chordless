import { css, html, LitElement, nothing } from 'lit'
import { ref } from 'lit/directives/ref.js'
import { DialogPopup } from '../js/dialog-popup.ts'
import { t } from '../js/text.ts'
import { placeUnder } from '../js/utils/place-under.ts'
import { popupHeadingStyles, renderPopupHeading, type WhoHas } from './popup-heading.ts'

/** Where a song with no tempo starts, when it is given one */
const FIRST_BPM = 120

/** The tempo was changed: with − or +, or put back to the song's own */
export class BpmChangeEvent extends Event {
  static readonly type = 'tempo-popover:change'
  readonly value: number
  constructor(value: number) {
    super(BpmChangeEvent.type, { bubbles: true, composed: true })
    this.value = value
  }
}

/**
 * The tempo of a song in a setlist, to change: a popup, in a modal <dialog> under the button it is opened from (see DialogPopup), with −
 * and +, and the way back to the song's own tempo where it has another. It shows what it is given: the change is its owner's to make.
 *
 * Usage:
 *   <tempo-popover .value=${90} .original=${72} who="everyone"></tempo-popover>
 *   popover.openFrom(button)
 *
 * @fires BpmChangeEvent - Another tempo was chosen
 */
export class TempoPopover extends LitElement {
  static override properties = {
    value: { type: Number },
    original: { attribute: false },
    who: { type: String },
    min: { type: Number },
    max: { type: Number },
  }

  /** The tempo now, in beats a minute, or null for none: − and + then both start it at 120 */
  declare value: number | null
  /** The song's own, or null where it has none */
  declare original: number | null
  /** Who has the change, said over it; '' where there is nobody else */
  declare who: WhoHas
  declare min: number
  declare max: number

  #popup = new DialogPopup(this, {
    position: dialog => {
      if (this.#from) placeUnder(dialog, this.#from)
    },
  })
  #from: HTMLElement | null = null

  static override styles = [
    popupHeadingStyles,
    css`
      :host {
        display: contents;
      }

      dialog {
        position: fixed;
        inset: unset;
        box-sizing: border-box;
        max-width: calc(100vw - 1rem);
        margin: 0;
        padding: 0.75rem;
        border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
        border-radius: 8px;
        background-color: var(--header-bg, #2c3e50);
        color: var(--header-text, #fff);
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
      }

      dialog::backdrop {
        background-color: rgba(0, 0, 0, 0.3);
      }

      .steps {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
      }

      /* (each a full touch target, with room between them, so a finger lands on the one it means) */
      button {
        min-width: 3.5rem;
        min-height: 3rem;
        padding: 0.4rem 0.6rem;
        border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
        border-radius: 6px;
        background-color: color-mix(in srgb, currentColor 20%, transparent);
        color: inherit;
        font: inherit;
        font-size: var(--font-ui);
        cursor: pointer;
      }

      button:disabled {
        opacity: 0.3;
        cursor: not-allowed;
      }

      .back {
        width: 100%;
        margin-top: 0.75rem;
      }

      .bpm-value {
        min-width: 4ch;
        font-size: var(--font-ui);
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
    `,
  ]

  constructor() {
    super()
    this.value = null
    this.original = null
    this.who = ''
    this.min = 40
    this.max = 240
  }

  /** Open it under a button, which has the focus again when it closes */
  openFrom(button: HTMLElement): void {
    this.#from = button
    this.#popup.show()
  }

  close(): void {
    this.#popup.close()
  }

  get isOpen(): boolean {
    return this.#popup.isOpen
  }

  #step(by: number): void {
    this.dispatchEvent(new BpmChangeEvent(this.value === null ? FIRST_BPM : this.value + by))
  }

  override render() {
    const { original, value } = this
    return html`
      <dialog
        ${ref(this.#popup.ref)}
        aria-label=${t('selector-tempo')}
        @click=${this.#popup.onClick}
        @close=${this.#popup.onClose}
      >
        ${renderPopupHeading(t('selector-tempo'), this.who)}
        <div class="steps">
          <button
            type="button"
            aria-label=${t('settings-bpm-down')}
            ?disabled=${value !== null && value <= this.min}
            @click=${() => this.#step(-1)}
          >−</button>
          <span class="bpm-value">${value ?? '-'}</span>
          <button
            type="button"
            aria-label=${t('settings-bpm-up')}
            ?disabled=${value !== null && value >= this.max}
            @click=${() => this.#step(1)}
          >+</button>
        </div>
        ${
          original && original !== value
            ? html`<button class="back" type="button" @click=${() => this.dispatchEvent(new BpmChangeEvent(original))}>
              ${t('selector-back-to', { value: String(original) })}
            </button>`
            : nothing
        }
      </dialog>
    `
  }
}

customElements.define('tempo-popover', TempoPopover)

declare global {
  interface HTMLElementTagNameMap {
    'tempo-popover': TempoPopover
  }
  interface GlobalEventHandlersEventMap {
    [BpmChangeEvent.type]: BpmChangeEvent
  }
}
