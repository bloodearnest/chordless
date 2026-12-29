import { css, html, LitElement } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { LostChoice } from '../js/spaces/lost-library.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'

/** What was chosen in the dialog: start the space again empty, or leave it for now (Esc too) */
export class LostLibraryChoiceEvent extends Event {
  static readonly type = 'lost-library:choice'
  readonly choice: LostChoice
  constructor(choice: LostChoice) {
    super(LostLibraryChoiceEvent.type, { bubbles: true, composed: true })
    this.choice = choice
  }
}

/**
 * The question asked of a Personal space whose library is another account's (lost-library.ts):
 * start it again empty, or not now. It says its choice once, with a LostLibraryChoiceEvent.
 */
export class LostLibraryDialog extends LitElement {
  static override properties = {
    name: { type: String },
  }

  /** The space's name */
  declare name: string

  _modal: Ref<AppModal> = createRef()
  #chosen = false

  static override styles = [
    buttonStyles,
    css`
      .actions { display: flex; gap: 0.75rem; flex-wrap: wrap; }
    `,
  ]

  constructor() {
    super()
    this.name = ''
  }

  override firstUpdated(): void {
    this._modal.value?.show()
  }

  #choose(choice: LostChoice): void {
    if (this.#chosen) return
    this.#chosen = true
    this.dispatchEvent(new LostLibraryChoiceEvent(choice))
  }

  /** The modal closed (Esc, or its close button): not now */
  _closed = (event: Event): void => {
    if (event.target === this._modal.value) this.#choose('later')
  }

  override render() {
    return html`
      <app-modal
        ${ref(this._modal)}
        size="small"
        heading=${t('space-library-lost-heading')}
        @app-modal:close=${this._closed}
      >
        <p>${t('space-library-lost-message', { name: this.name })}</p>
        <div class="actions" slot="actions">
          <button class="btn danger" id="lost-library-empty" @click=${() => this.#choose('empty')}>
            ${t('space-library-lost-empty')}
          </button>
          <button class="btn" id="lost-library-later" @click=${() => this.#choose('later')}>
            ${t('space-library-lost-later')}
          </button>
        </div>
      </app-modal>
    `
  }
}
customElements.define('lost-library-dialog', LostLibraryDialog)

declare global {
  interface HTMLElementTagNameMap {
    'lost-library-dialog': LostLibraryDialog
  }
}
