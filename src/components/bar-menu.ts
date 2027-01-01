import { type CSSResultGroup, css, html, LitElement, nothing } from 'lit'
import type { IconName } from '../js/icons.ts'
import { t } from '../js/text.ts'
import './bar-button.ts'
import './icon.ts'

/** A choice in a bar's list */
export interface BarOption {
  value: string
  label: string
  hint?: string
  icon?: IconName
  disabled?: boolean
}

/** Another choice was made in a bar's list */
export class BarMenuChooseEvent extends Event {
  static readonly type = 'bar-menu:choose'
  readonly value: string
  constructor(value: string) {
    super(BarMenuChooseEvent.type, { bubbles: true, composed: true })
    this.value = value
  }
}

/**
 * A button of the bar under the header that opens a list of choices, each an icon or a hint and its name. It shows what it is given:
 * the choice is its owner's to make, for the event.
 *
 * @fires BarMenuChooseEvent - A choice other than the current one was made
 */
export class BarMenu extends LitElement {
  static override properties = {
    icon: { type: String },
    label: { type: String },
    name: { type: String },
    value: { type: String },
    words: { type: String },
    heading: { type: String },
    justYou: { type: Boolean, attribute: 'just-you' },
    current: { type: String },
    options: { attribute: false },
  }

  /** The button's (<bar-button>) */
  declare icon: IconName
  declare label: string
  declare name: string
  declare value: string
  declare words: string
  /** What the list is called */
  declare heading: string
  /** The list says that its choice is for the person alone (it is not said where there is nobody else) */
  declare justYou: boolean
  /** The choice that is made now, by its value */
  declare current: string
  declare options: BarOption[]

  constructor() {
    super()
    this.icon = 'edit'
    this.label = ''
    this.name = ''
    this.value = ''
    this.words = ''
    this.heading = ''
    this.justYou = false
    this.current = ''
    this.options = []
  }

  static override styles: CSSResultGroup = css`
    :host {
      display: inline-flex;
      max-width: 100%;
    }
    /* In the drop-downs' style, in the top layer (the header cannot cut it off) */
    [popover] {
      position: fixed;
      inset: auto;
      margin: 0;
      min-width: 10rem;
      max-width: min(20rem, calc(100vw - 1rem));
      max-height: 70dvh;
      overflow-y: auto;
      padding: 0.35rem;
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 8px;
      background: var(--header-bg, #2c3e50);
      color: var(--header-text, #fff);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
      font-size: var(--font-ui-small);
    }
    .heading {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.25rem 0.6rem 0.4rem;
      opacity: 0.7;
      font-size: 0.85em;
    }
    button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      width: 100%;
      padding: 0.45rem 0.6rem;
      border: 0;
      border-radius: 6px;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    button:hover,
    button:focus-visible {
      background: color-mix(in srgb, currentColor 15%, transparent);
      outline: none;
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    button[aria-selected='true'] {
      background: color-mix(in srgb, currentColor 25%, transparent);
    }
    .option {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
      min-width: 0;
    }
    /* (the icons in a column of their own, so the names line up) */
    .slot {
      display: inline-flex;
      width: 2rem;
      flex: none;
    }
    .hint {
      opacity: 0.7;
    }
  `

  get _list(): HTMLElement {
    return this.renderRoot.querySelector('[popover]') as HTMLElement
  }

  /** Open the list under the button, or over it where there is no room under it, kept on the screen, at the current choice */
  _open(event: Event): void {
    const list = this._list
    const at = (event.currentTarget as HTMLElement).getBoundingClientRect()
    list.showPopover()
    const under = at.bottom + 4
    const fits = under + list.offsetHeight <= innerHeight
    list.style.top = `${fits ? under : Math.max(8, at.top - 4 - list.offsetHeight)}px`
    list.style.left = `${Math.max(8, Math.min(at.left, innerWidth - list.offsetWidth - 8))}px`
    list.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
  }

  /**
   * A key in an open list is the list's, and goes no further (the page takes Esc to leave edit mode, and the arrows to move
   * through the setlist): Esc closes it, up and down move between its choices
   */
  _key(event: KeyboardEvent): void {
    if (!['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.stopPropagation()
    event.preventDefault()
    const list = this._list
    if (event.key === 'Escape') {
      list.hidePopover()
      return
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const choices = [...list.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)')]
    const at = choices.indexOf(this.shadowRoot?.activeElement as HTMLButtonElement)
    const next =
      event.key === 'ArrowDown' ? Math.min(at + 1, choices.length - 1) : Math.max(at - 1, 0)
    choices[next]?.focus()
  }

  _choose(value: string): void {
    this._list.hidePopover()
    if (value !== this.current) this.dispatchEvent(new BarMenuChooseEvent(value))
  }

  /** The button that opens the list */
  _renderButton(): unknown {
    return html`
      <bar-button
        list
        .icon=${this.icon}
        .label=${this.label}
        .name=${this.name}
        .value=${this.value}
        .words=${this.words}
        @click=${this._open}
      ></bar-button>
    `
  }

  override render() {
    const icons = this.options.some(option => option.icon)
    return html`
      ${this._renderButton()}
      <div popover role="listbox" aria-label=${this.heading} @keydown=${this._key}>
        <div class="heading">
          <span>${this.heading}</span>${this.justYou ? html`<span class="who">${t('for-just-you')}</span>` : nothing}
        </div>
        ${this.options.map(
          option => html`<button
            type="button"
            role="option"
            aria-selected=${option.value === this.current ? 'true' : 'false'}
            ?disabled=${option.disabled}
            @click=${() => this._choose(option.value)}
          >
            <span class="option">
              ${icons ? html`<span class="slot">${option.icon ? html`<app-icon name=${option.icon} size="20"></app-icon>` : nothing}</span>` : nothing}
              <span>${option.label}</span>
            </span>
            ${option.hint ? html`<span class="hint">${option.hint}</span>` : nothing}
          </button>`
        )}
      </div>
    `
  }
}

customElements.define('bar-menu', BarMenu)

declare global {
  interface HTMLElementTagNameMap {
    'bar-menu': BarMenu
  }
  interface GlobalEventHandlersEventMap {
    [BarMenuChooseEvent.type]: BarMenuChooseEvent
  }
}
