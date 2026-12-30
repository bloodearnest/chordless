import { css, html, LitElement } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'

/** Go to the song that is there, or add it again; undefined where neither was chosen */
export type TwiceAnswer = 'go' | 'add' | undefined

/**
 * Asks before a song goes in a setlist that has it: going to it is what is offered first, as one that is there twice is most often a mistake
 * (docs/PERSONAL_LAYER.md, "Looking through the library"). It changes nothing itself.
 *
 * Usage:
 *   <song-twice-dialog></song-twice-dialog>
 *   const answer = await dialog.ask(songAlreadyIn(setlist, song).message)
 */
export class SongTwiceDialog extends LitElement {
  static override properties = {
    _message: { state: true },
  }

  declare _message: string

  #modal: Ref<AppModal> = createRef()
  #settle: ((answer: TwiceAnswer) => void) | null = null
  #answer: TwiceAnswer = undefined

  static override styles = [
    buttonStyles,
    css`
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        margin-top: 1.25rem;
      }

      .actions .btn {
        flex: 1 1 auto;
      }
    `,
  ]

  constructor() {
    super()
    this._message = ''
  }

  /** Ask, saying where the song is; settles when it closes */
  async ask(message: string): Promise<TwiceAnswer> {
    this.#settle?.(undefined)
    this._message = message
    this.#answer = undefined
    const answered = new Promise<TwiceAnswer>(resolve => {
      this.#settle = resolve
    })
    await this.updateComplete
    this.#modal.value?.show()
    return answered
  }

  /** The dialog closed, however it was closed */
  #closed(): void {
    const settle = this.#settle
    this.#settle = null
    settle?.(this.#answer)
  }

  #choose(answer: TwiceAnswer): void {
    this.#answer = answer
    this.#modal.value?.close()
  }

  override render() {
    return html`
      <app-modal
        ${ref(this.#modal)}
        size="small"
        heading=${t('song-twice-heading')}
        @app-modal:close=${this.#closed}
      >
        <p>${this._message}</p>
        <div class="actions">
          <button class="btn" id="again" @click=${() => this.#choose('add')}>${t('song-twice-add')}</button>
          <button class="btn primary" id="go" @click=${() => this.#choose('go')}>${t('song-twice-go')}</button>
        </div>
      </app-modal>
    `
  }
}

customElements.define('song-twice-dialog', SongTwiceDialog)

declare global {
  interface HTMLElementTagNameMap {
    'song-twice-dialog': SongTwiceDialog
  }
}
