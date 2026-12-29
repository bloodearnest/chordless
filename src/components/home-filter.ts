import { css, html, LitElement, nothing } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import { readableOn } from '../js/spaces/colour.ts'
import { t } from '../js/text.ts'

/** A place whose setlists the home page can show alone: a team of a church, the Personal space, or Shared */
export interface HomeChip {
  id: string
  label: string
  /** The colour of the tag its setlists carry */
  colour?: string
}

/** A chip was chosen (an empty id is "All") */
export class HomeFilterEvent extends Event {
  static readonly type = 'home-filter:select'
  readonly id: string
  constructor(id: string) {
    super(HomeFilterEvent.type, { bubbles: true, composed: true })
    this.id = id
  }
}

/**
 * The chips over the home page's setlists: All, then one for each team and the Personal space, the default first (docs/CHURCHES.md).
 * The list is of every place at once, so a chip only narrows it, and a second tap on the chosen one goes back to All. Not drawn
 * for one place, as there is nothing to choose. Never in the header, so it stays clear of the controls that are there in a live
 * setlist.
 *
 * @fires HomeFilterEvent - a chip was chosen ("" for All)
 */
export class HomeFilter extends LitElement {
  static override properties = {
    chips: { attribute: false },
    selected: { type: String },
  }

  declare chips: HomeChip[]
  /** The id of the chip chosen; none is All */
  declare selected: string

  static override styles = css`
    :host {
      display: block;
    }
    .chips {
      display: flex;
      gap: 0.5rem;
      overflow-x: auto;
      scrollbar-width: none;
      padding: 0.25rem 0 0.75rem;
    }
    button {
      flex: 0 0 auto;
      max-width: 14rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-height: 2.75rem;
      padding: 0.25rem 1rem;
      font: inherit;
      font-weight: 600;
      color: var(--text-color, #222);
      background: var(--bg-secondary, #fff);
      border: 2px solid var(--border-light, #ccc);
      border-radius: 2rem;
      cursor: pointer;
    }
    /* A team's chip is its one colour: an outline, filled when chosen */
    button.tagged {
      border-color: var(--tag);
    }
    button[aria-pressed='true'] {
      background: var(--tag, var(--color-primary, #2477ad));
      border-color: var(--tag, var(--color-primary, #2477ad));
      color: var(--tag-text, #fff);
    }
    button:focus-visible {
      outline: 2px solid var(--color-primary, #2477ad);
      outline-offset: 2px;
    }
  `

  constructor() {
    super()
    this.chips = []
    this.selected = ''
  }

  #choose(id: string): void {
    this.dispatchEvent(new HomeFilterEvent(id === this.selected ? '' : id))
  }

  override render() {
    if (this.chips.length < 2) return nothing
    const chip = (id: string, label: string, colour?: string) => html`<button
      type="button"
      class=${colour ? 'tagged' : ''}
      style=${styleMap(colour ? { '--tag': colour, '--tag-text': readableOn(colour) } : {})}
      aria-pressed=${id === this.selected}
      @click=${() => this.#choose(id)}
    >
      ${label}
    </button>`
    return html`
      <div class="chips" role="group" aria-label=${t('home-filter-label')}>
        ${chip('', t('home-filter-all'))}
        ${this.chips.map(each => chip(each.id, each.label, each.colour))}
      </div>
    `
  }
}
customElements.define('home-filter', HomeFilter)

declare global {
  interface HTMLElementTagNameMap {
    'home-filter': HomeFilter
  }
}
