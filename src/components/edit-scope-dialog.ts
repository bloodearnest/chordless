import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'

/** Who a change to someone else's setlist is for: everyone who has it, or only the person making it */
export type EditScope = 'everyone' | 'me'

/** What the question says: whose setlist it is, if that is known, and whether the change can be kept to oneself */
export interface EditScopeQuestion {
  leader?: string
  /** The change has no personal form (a song's key, the order, the setlist's date): only "everyone" is offered */
  sharedOnly?: boolean
}

/**
 * Asked before someone who may change a setlist, but does not lead it, does (docs/PERSONAL_LAYER.md, "Who controls a setlist"): so
 * that nobody changes another leader's setlist by accident. The other answer keeps what they do to themselves, which is all that
 * someone playing in the band wants when they add a song, and is the one picked out.
 *
 * Usage:
 *   <edit-scope-dialog id="edit-scope-dialog"></edit-scope-dialog>
 *   const scope = await dialog.choose({ leader: 'Ruth' }) // undefined: closed, with no answer
 */
export class EditScopeDialog extends LitElement {
  static override properties = {
    _question: { state: true },
  }

  declare _question: EditScopeQuestion

  _modal: Ref<AppModal> = createRef()
  #settle: ((scope: EditScope | undefined) => void) | null = null
  #chosen: EditScope | undefined = undefined

  constructor() {
    super()
    this._question = {}
  }

  static override styles = [
    buttonStyles,
    css`
      p {
        margin: 0 0 1rem;
        overflow-wrap: anywhere;
      }
      .choices {
        display: grid;
        gap: 0.75rem;
      }
    `,
  ]

  /** Ask; settles when the dialog closes */
  async choose(question: EditScopeQuestion): Promise<EditScope | undefined> {
    this.#settle?.(undefined)
    this._question = question
    this.#chosen = undefined
    const chosen = new Promise<EditScope | undefined>(resolve => {
      this.#settle = resolve
    })
    await this.updateComplete
    this._modal.value?.show()
    return chosen
  }

  /** The dialog closed, however it was closed */
  _closed(): void {
    const settle = this.#settle
    this.#settle = null
    settle?.(this.#chosen)
  }

  _done(scope: EditScope): void {
    this.#chosen = scope
    this._modal.value?.close()
  }

  override render() {
    const { leader, sharedOnly } = this._question
    return html`
      <app-modal
        ${ref(this._modal)}
        size="small"
        heading=${leader ? t('edit-scope-heading', { leader }) : t('edit-scope-heading-unknown')}
        @app-modal:close=${this._closed}
      >
        <p>${sharedOnly ? t('edit-scope-text-shared') : t('edit-scope-text')}</p>
        <div class="choices">
          ${
            sharedOnly
              ? nothing
              : html`<button class="btn primary" id="scope-me" @click=${() => this._done('me')}>
                ${t('edit-scope-me')}
              </button>`
          }
          <button class=${sharedOnly ? 'btn primary' : 'btn'} id="scope-everyone" @click=${() => this._done('everyone')}>
            ${t('edit-scope-everyone')}
          </button>
        </div>
      </app-modal>
    `
  }
}

customElements.define('edit-scope-dialog', EditScopeDialog)

declare global {
  interface HTMLElementTagNameMap {
    'edit-scope-dialog': EditScopeDialog
  }
}
