import { css, html, LitElement, nothing } from 'lit'
import { ref } from 'lit/directives/ref.js'
import { DialogPopup } from '../js/dialog-popup.ts'
import { t } from '../js/text.ts'
import { readTyped } from '../js/typed-chord.ts'
import { frameBounds } from '../js/utils/frame.ts'
import { nameList } from '../js/utils/name-list.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

export interface ChordRequest {
  /** What it opens beside */
  element: HTMLElement
  /** The chord as it is shown */
  shown: string
  /** The word it is on, or none */
  word: string
  /** The sections it is sung in, where that is more than once: it is printed once, and changes in them all */
  sungIn: string[]
}

/** The chord to put there, as it was typed (`readTyped`), or null for none; undefined if it was closed without either */
export type ChordChoice = string | null | undefined

/**
 * What to change a chord to (docs/CHART_EDITOR.md, "Changing chords"): it is typed, as the person sees the chords. A popup beside what was
 * pressed; on a narrow screen it is at the top, clear of the on-screen keyboard.
 *
 *   const chord = await picker.ask({ element, shown: 'G', word: 'grace', sungIn: [] })
 *
 * @element chord-picker
 */
export class ChordPicker extends LitElement {
  static override properties = {
    _request: { state: true },
    _wrong: { state: true },
  }

  declare _request: ChordRequest | null
  /** What was typed is no chord */
  declare _wrong: boolean

  #popup = new DialogPopup(this, { position: dialog => this.#place(dialog) })
  #settle: ((choice: ChordChoice) => void) | null = null
  #answer: ChordChoice

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: contents;
      }

      dialog {
        position: fixed;
        inset: unset;
        margin: 0;
        padding: 1rem;
        width: min(20rem, calc(100vw - 1rem));
        max-height: calc(100dvh - 4rem);
        overflow: hidden auto;
        box-sizing: border-box;
        background: var(--modal-bg, white);
        color: var(--text-color, #1a1a1a);
        border: 1px solid var(--modal-border, transparent);
        border-radius: 8px;
        box-shadow: var(--modal-shadow, 0 4px 20px rgba(0, 0, 0, 0.3));
        font-size: var(--font-ui);
      }

      dialog::backdrop {
        background: rgba(0, 0, 0, 0.25);
      }

      h2 {
        margin: 0 0 0.5rem;
        font-size: var(--font-ui);
        font-weight: 600;
        overflow-wrap: anywhere;
      }

      p {
        margin: 0 0 0.5rem;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .error {
        margin: 0.5rem 0 0;
        color: var(--color-danger);
      }

      /* (16px at least: iOS zooms into a smaller one) */
      .field {
        font-size: max(16px, var(--font-ui));
        font-weight: 600;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 0.5rem;
        margin-top: 0.75rem;
      }

      .actions .btn {
        padding: 0.55rem 0.9rem;
        font-size: var(--font-ui-small);
      }

      .none {
        margin-right: auto;
      }
    `,
  ]

  constructor() {
    super()
    this._request = null
    this._wrong = false
  }

  /** Open it; resolves when it is closed */
  async ask(request: ChordRequest): Promise<ChordChoice> {
    this._request = request
    this._wrong = false
    this.#answer = undefined
    await this.updateComplete
    this.#popup.show()
    const field = this.renderRoot.querySelector('input') as HTMLInputElement
    field.value = request.shown
    field.focus()
    field.select()
    return new Promise(resolve => {
      this.#settle = resolve
    })
  }

  /** Beside what was pressed (below it, or above if there is no room); at the top on a narrow screen */
  #place(dialog: HTMLDialogElement): void {
    const frame = frameBounds()
    const width = dialog.offsetWidth
    const target = (this._request as ChordRequest).element.getBoundingClientRect()
    if (window.innerWidth < 640) {
      dialog.style.top = '3rem'
      dialog.style.left = `${Math.max(frame.left + 8, (frame.left + frame.right - width) / 2)}px`
      return
    }
    const below = target.bottom + 6
    const fits = window.innerHeight - below >= dialog.offsetHeight
    dialog.style.top = `${fits ? below : Math.max(8, target.top - dialog.offsetHeight - 6)}px`
    dialog.style.left = `${Math.max(frame.left + 8, Math.min(target.left, frame.right - width - 8))}px`
  }

  #finish(choice: ChordChoice): void {
    this.#answer = choice
    this.#popup.close()
  }

  #use(event: Event): void {
    event.preventDefault()
    const field = this.renderRoot.querySelector('input') as HTMLInputElement
    const chord = readTyped(field.value)
    if (chord) this.#finish(chord)
    else this._wrong = true
  }

  #closed = (): void => {
    this.#popup.onClose()
    this.#settle?.(this.#answer)
    this.#settle = null
  }

  override render() {
    if (!this._request) return nothing
    const { shown, word, sungIn } = this._request
    return html`<dialog
      ${ref(this.#popup.ref)}
      aria-labelledby="heading"
      @click=${this.#popup.onClick}
      @close=${this.#closed}
    >
      <form @submit=${(event: Event) => this.#use(event)}>
        <h2 id="heading">${word ? t('chord-heading-on', { chord: shown, word }) : t('chord-heading', { chord: shown })}</h2>
        ${sungIn.length > 1 ? html`<p class="sung-in">${t('chord-sung-in', { sections: nameList([...new Set(sungIn)]) })}</p>` : nothing}
        <input
          class="field"
          type="text"
          aria-label=${t('chord-label')}
          aria-invalid=${this._wrong}
          autocapitalize="off"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="done"
          @input=${() => {
            this._wrong = false
          }}
        />
        ${this._wrong ? html`<p class="error" role="alert">${t('chord-wrong')}</p>` : nothing}
        <div class="actions">
          <button class="btn none" type="button" @click=${() => this.#finish(null)}>${t('chord-none')}</button>
          <button class="btn cancel" type="button" @click=${() => this.#finish(undefined)}>${t('action-cancel')}</button>
          <button class="btn primary" type="submit">${t('chord-use')}</button>
        </div>
      </form>
    </dialog>`
  }
}

customElements.define('chord-picker', ChordPicker)

declare global {
  interface HTMLElementTagNameMap {
    'chord-picker': ChordPicker
  }
}
