import { css, html, LitElement, nothing } from 'lit'
import type { IconName } from '../js/icons.ts'
import { t } from '../js/text.ts'
import './icon.ts'
import { forEveryoneStyles } from './shared-styles.ts'

/**
 * A button of the bar under the header (<song-bar>): an icon in a box, as the header's "Key: G" is in edit mode, with a value on it
 * ("2" for the capo), or its words beside it where there is room (a tablet). A click is the button's own: listen for `click`.
 *
 * Its colours are the text's round it (currentColor).
 */
export class BarButton extends LitElement {
  static override shadowRootOptions: ShadowRootInit = {
    ...LitElement.shadowRootOptions,
    delegatesFocus: true,
  }

  static override properties = {
    icon: { type: String },
    label: { type: String },
    name: { type: String },
    value: { type: String },
    words: { type: String },
    everyone: { type: Boolean },
    list: { type: Boolean },
  }

  declare icon: IconName
  /** What it is, and what is chosen, in full: for a screen reader, and on hover */
  declare label: string
  /** What the value is of ("Capo"), before it where there is room */
  declare name: string
  /** What is chosen, short enough to be there on a phone too */
  declare value: string
  /** What it is, or what is chosen, shown only where there is room */
  declare words: string
  /** What it changes is changed for everyone: the box has the edge that says so, and its name the words */
  declare everyone: boolean
  /** It opens a list */
  declare list: boolean

  constructor() {
    super()
    this.icon = 'edit'
    this.label = ''
    this.name = ''
    this.value = ''
    this.words = ''
    this.everyone = false
    this.list = false
  }

  static override styles = [
    forEveryoneStyles,
    css`
    :host {
      display: inline-flex;
      max-width: 100%;
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      /* (as high as the header's round buttons) */
      min-width: var(--header-button, 2.5rem);
      min-height: var(--header-button, 2.5rem);
      max-width: 100%;
      padding: 0.2rem 0.45rem;
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 6px;
      background: color-mix(in srgb, currentColor 20%, transparent);
      color: inherit;
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    button:hover {
      background: color-mix(in srgb, currentColor 30%, transparent);
      border-color: color-mix(in srgb, currentColor 50%, transparent);
    }
    button:focus-visible {
      outline: none;
      border-color: currentColor;
    }
    app-icon {
      flex: none;
    }
    .value,
    .name,
    .words {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .name,
    .words {
      display: none;
    }
    @media (min-width: 48rem) {
      .name,
      .words {
        display: inline;
      }
      button {
        padding: 0.2rem 0.6rem;
      }
    }
  `,
  ]

  override render() {
    const label = this.everyone ? t('label-for-everyone', { label: this.label }) : this.label
    return html`<button
      type="button"
      class=${this.everyone ? 'for-everyone' : ''}
      aria-haspopup=${this.list ? 'listbox' : nothing}
      aria-label=${label}
      title=${label}
    ><app-icon name=${this.icon} size="20"></app-icon>${this.name ? html`<span class="name">${this.name}</span>` : nothing}${this.value ? html`<span class="value">${this.value}</span>` : nothing}${this.words ? html`<span class="words">${this.words}</span>` : nothing}</button>`
  }
}

customElements.define('bar-button', BarButton)

declare global {
  interface HTMLElementTagNameMap {
    'bar-button': BarButton
  }
}
