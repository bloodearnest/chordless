import { css, html } from 'lit'
import { BarMenu } from './bar-menu.ts'
import { twoLinesStyles } from './two-lines-styles.ts'

/**
 * A list of choices in the media player, in its manner: the button is one of its keys (`name` in small letters over `value`), and the
 * list is translucent as the player is. It works as a <bar-menu> does.
 */
export class PlayerMenu extends BarMenu {
  static override properties = {
    ...BarMenu.properties,
    name: { type: String },
  }

  /** What the value is of ("Pads") */
  declare name: string

  constructor() {
    super()
    this.name = ''
  }

  static override styles = [
    BarMenu.styles,
    twoLinesStyles,
    css`
      :host {
        display: flex;
      }
      /* (as the player's other keys) */
      button.two-lines {
        align-items: stretch;
        height: 100%;
        color: var(--text-color);
        background: linear-gradient(var(--tint-subtle), var(--tint-strong));
        border: 1px solid var(--tint-border);
        border-radius: 4px;
        box-shadow: 0 2px 0 var(--tint-border);
      }
      button.two-lines:hover {
        background: linear-gradient(var(--tint), var(--tint-border));
      }
      button.two-lines:active {
        background: var(--tint-strong);
        box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.35);
      }
      button.two-lines:focus-visible {
        outline: 2px solid var(--button-bg);
        outline-offset: -2px;
      }
      /* (what is behind is blurred: the list is over the player's own words) */
      [popover] {
        min-width: 12rem;
        padding: 0.25rem;
        border: 1px solid var(--tint-border);
        color: var(--text-color);
        background: color-mix(in srgb, var(--bg-secondary) 88%, transparent);
        backdrop-filter: blur(10px);
      }
      [role='option'] {
        border-radius: 4px;
        overflow-wrap: anywhere;
      }
      .hint {
        flex: none;
      }
      /* (the way to somewhere else, not a choice as the others are) */
      [role='option']:last-child {
        margin-top: 0.25rem;
        border-top: 1px solid var(--tint-border);
        border-radius: 0 0 4px 4px;
      }
    `,
  ]

  override _renderButton() {
    return html`<button
      type="button"
      class="two-lines"
      aria-haspopup="listbox"
      aria-label=${this.label}
      title=${this.label}
      @click=${this._open}
    >
      <span class="small">${this.name}</span>
      <span class="line">${this.value}</span>
    </button>`
  }
}

customElements.define('player-menu', PlayerMenu)

declare global {
  interface HTMLElementTagNameMap {
    'player-menu': PlayerMenu
  }
}
