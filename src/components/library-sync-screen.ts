import { html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import './progress-bar.ts'
import { buttonStyles } from './shared-styles.ts'
import './song-sync-progress.ts'

/** Skip was pressed (or Esc): the check carries on behind, and the app is used */
export class LibrarySyncSkipEvent extends Event {
  static readonly type = 'library-sync:skip'
  constructor() {
    super(LibrarySyncSkipEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * The blocking screen of a library's first check against the server (library-start.ts): what it
 * is for, how far it has got (`done` of `total`), and Skip. It cannot be dismissed but by Skip: Esc
 * is Skip too.
 */
export class LibrarySyncScreen extends LitElement {
  static override properties = {
    done: { type: Number },
    total: { type: Number },
  }

  /** How many libraries are checked */
  declare done: number
  /** How many there are to check: none known yet when 0 */
  declare total: number

  _modal: Ref<AppModal> = createRef()

  static override styles = buttonStyles

  constructor() {
    super()
    this.done = 0
    this.total = 0
  }

  override firstUpdated(): void {
    this._modal.value?.show()
  }

  _skip = (): void => {
    this.dispatchEvent(new LibrarySyncSkipEvent())
  }

  /** The modal closed (Esc): that is Skip */
  _closed = (event: Event): void => {
    if (event.target === this._modal.value) this._skip()
  }

  override render() {
    const { done, total } = this
    return html`
      <app-modal
        ${ref(this._modal)}
        size="small"
        hide-close-button
        heading=${t('library-sync-heading')}
        @app-modal:close=${this._closed}
      >
        <p>${t('library-sync-message')}</p>
        <p>
          ${total > 0 ? t('library-sync-progress', { done: Math.min(done + 1, total), total }) : nothing}
        </p>
        <song-sync-progress>
          <progress-bar
            label=${t('library-sync-heading')}
            .current=${total > 0 ? done : undefined}
            .total=${total > 0 ? total : undefined}
          ></progress-bar>
        </song-sync-progress>
        <button class="btn" id="library-sync-skip" slot="actions" @click=${this._skip}>
          ${t('library-sync-skip')}
        </button>
      </app-modal>
    `
  }
}
customElements.define('library-sync-screen', LibrarySyncScreen)

declare global {
  interface HTMLElementTagNameMap {
    'library-sync-screen': LibrarySyncScreen
  }
}
