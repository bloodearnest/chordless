import { css, html, LitElement, nothing } from 'lit'
import { t } from '../js/text.ts'

/** A place on the home page: a team of a church, or the Personal space */
export interface HomeTab {
  id: string
  label: string
}

/** A tab was chosen */
export class HomeTabSelectEvent extends Event {
  static readonly type = 'home-tabs:select'
  readonly id: string
  constructor(id: string) {
    super(HomeTabSelectEvent.type, { bubbles: true, composed: true })
    this.id = id
  }
}

/**
 * The tabs over the home page's setlists: one for each team and the Personal space, the default first (docs/CHURCH_UI.md). Not
 * drawn for one place, as there is nothing to choose. A tablist with the arrow keys, never in the header, so it stays clear of
 * the controls that are there in a live setlist.
 *
 * @fires HomeTabSelectEvent - a tab was chosen
 */
export class HomeTabs extends LitElement {
  static override properties = {
    tabs: { attribute: false },
    selected: { type: String },
  }

  declare tabs: HomeTab[]
  /** The id of the tab shown */
  declare selected: string

  static override styles = css`
    :host {
      display: block;
    }
    [role='tablist'] {
      display: flex;
      gap: 0.25rem;
      overflow-x: auto;
      scrollbar-width: none;
      border-bottom: 2px solid var(--border-light, #ccc);
      margin-bottom: 0.5rem;
    }
    [role='tab'] {
      flex: 0 0 auto;
      max-width: 14rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 0.5rem 0.9rem;
      font: inherit;
      font-weight: 600;
      color: var(--text-secondary, #666);
      background: transparent;
      border: 0;
      border-bottom: 3px solid transparent;
      margin-bottom: -2px;
      cursor: pointer;
    }
    [role='tab'][aria-selected='true'] {
      color: var(--text-color, #222);
      border-bottom-color: var(--color-primary, #2477ad);
    }
    [role='tab']:focus-visible {
      outline: 2px solid var(--color-primary, #2477ad);
      outline-offset: -2px;
    }
  `

  constructor() {
    super()
    this.tabs = []
    this.selected = ''
  }

  private _keydown(event: KeyboardEvent): void {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const last = this.tabs.length - 1
    const at = this.tabs.findIndex(tab => tab.id === this.selected)
    const to =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : step
            ? (at + step + last + 1) % (last + 1)
            : -1
    if (to < 0) return
    event.preventDefault()
    this.dispatchEvent(new HomeTabSelectEvent(this.tabs[to].id))
    void this.updateComplete.then(() =>
      this.shadowRoot
        ?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(this.tabs[to].id)}"]`)
        ?.focus()
    )
  }

  override render() {
    if (this.tabs.length < 2) return nothing
    return html`
      <div role="tablist" aria-label=${t('home-tabs-label')} @keydown=${this._keydown}>
        ${this.tabs.map(
          tab => html`<button
            role="tab"
            type="button"
            data-tab=${tab.id}
            aria-selected=${tab.id === this.selected}
            tabindex=${tab.id === this.selected ? 0 : -1}
            @click=${() => this.dispatchEvent(new HomeTabSelectEvent(tab.id))}
          >
            ${tab.label}
          </button>`
        )}
      </div>
    `
  }
}
customElements.define('home-tabs', HomeTabs)

declare global {
  interface HTMLElementTagNameMap {
    'home-tabs': HomeTabs
  }
}
