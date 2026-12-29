import { css, html, LitElement } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { LONGEST_SETLIST_NOTE } from '../js/setlist/setlist-note.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/**
 * Writes the note on a whole setlist (docs/ANNOTATIONS.md, "A note on the whole setlist"). It saves nothing itself.
 *
 * Usage:
 *   <setlist-note-dialog id="setlist-note-dialog"></setlist-note-dialog>
 *   const note = await dialog.edit(before) // '' takes the note off; undefined: closed, with nothing to change
 */
export class SetlistNoteDialog extends LitElement {
  static override properties = {
    _text: { state: true },
  }

  declare _text: string

  _modal: Ref<AppModal> = createRef()
  #settle: ((note: string | undefined) => void) | null = null
  #answer: string | undefined = undefined

  constructor() {
    super()
    this._text = ''
  }

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      textarea {
        display: block;
        min-height: 6em;
        max-height: 40dvh;
        line-height: 1.4;
        resize: vertical;
      }

      p {
        margin: 0.5rem 0 0;
        font-size: var(--font-ui-small);
        opacity: 0.75;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 0.5rem;
        margin-top: 1rem;
      }
    `,
  ]

  /** Open it with the note as it is; settles when it closes */
  async edit(note: string): Promise<string | undefined> {
    this.#settle?.(undefined)
    this._text = note
    this.#answer = undefined
    const answered = new Promise<string | undefined>(resolve => {
      this.#settle = resolve
    })
    await this.updateComplete
    this._modal.value?.show()
    this.renderRoot.querySelector('textarea')?.focus()
    return answered
  }

  /** The dialog closed, however it was closed */
  _closed(): void {
    const settle = this.#settle
    this.#settle = null
    settle?.(this.#answer)
  }

  _save(): void {
    this.#answer = this._text.trim()
    this._modal.value?.close()
  }

  override render() {
    return html`
      <app-modal
        ${ref(this._modal)}
        size="medium"
        heading=${t('setlist-note-heading')}
        @app-modal:close=${this._closed}
      >
        <textarea
          class="field"
          rows="5"
          maxlength=${LONGEST_SETLIST_NOTE}
          aria-label=${t('setlist-note-heading')}
          aria-describedby="seen-by"
          placeholder=${t('setlist-note-example')}
          .value=${this._text}
          @input=${(event: Event) => {
            this._text = (event.target as HTMLTextAreaElement).value
          }}
        ></textarea>
        <p id="seen-by">${t('setlist-note-seen-by')}</p>
        <div class="actions">
          <button class="btn" id="cancel" @click=${() => this._modal.value?.close()}>${t('action-cancel')}</button>
          <button class="btn primary" id="save" @click=${this._save}>${t('action-save')}</button>
        </div>
      </app-modal>
    `
  }
}

customElements.define('setlist-note-dialog', SetlistNoteDialog)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-note-dialog': SetlistNoteDialog
  }
}
