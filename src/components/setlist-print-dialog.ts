import { css, html, LitElement, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { PrintChoice } from '../js/setlist/print-controller.ts'
import {
  DEFAULT_PRINT_CONTENT,
  PRINT_CONTENTS,
  type PrintContent,
  type PrintMode,
} from '../js/setlist/print-plan.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'

/** What was asked to print: `contents` is what each song prints as (by its place), used by `everything` */
export class PrintRequestEvent extends Event {
  static readonly type = 'setlist-print:print'
  readonly mode: PrintMode
  readonly contents: Record<number, PrintContent>
  readonly blackAndWhite: boolean
  /** The PDF the Worker made for these choices is ready: share it, do not make another */
  readonly share: boolean
  constructor(
    mode: PrintMode,
    contents: Record<number, PrintContent>,
    blackAndWhite = false,
    share = false
  ) {
    super(PrintRequestEvent.type, { bubbles: true, composed: true })
    this.mode = mode
    this.contents = contents
    this.blackAndWhite = blackAndWhite
    this.share = share
  }
}

/**
 * The choices for printing a setlist (docs/PRINTING.md): every part of every song, or each part as it is
 * shown now; and, for the first, what each song prints as. Each time it is opened it starts again from
 * every part of every song, as words and chords. The page asks to print by the event, and says it is
 * busy while it gets the pages ready.
 *
 * @property {PrintChoice[]} choices - The songs of the setlist, in order
 * @property {boolean} busy - The pages are being got ready: the button waits
 */
export class SetlistPrintDialog extends LitElement {
  static override properties = {
    choices: { attribute: false },
    busy: { type: Boolean },
    pdfApp: { type: Boolean },
    pdfReady: { type: Boolean },
    _mode: { state: true },
    _contents: { state: true },
    _blackAndWhite: { state: true },
    _opened: { state: true },
  }

  declare choices: PrintChoice[]
  declare busy: boolean
  /** This device cannot print: the Worker makes a PDF, which is shared (the installed app on an iPhone or iPad) */
  declare pdfApp: boolean
  /** The PDF is made, for what is chosen now: the button shares it. A change of choice makes it not */
  declare pdfReady: boolean
  declare _mode: PrintMode
  declare _contents: Record<number, PrintContent>
  declare _blackAndWhite: boolean
  /** How many times it has been opened: what a person changed in the controls is not kept to the next time */
  declare _opened: number
  _modal: Ref<AppModal> = createRef()

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
      }
      section {
        display: flex;
        flex-direction: column;
        gap: 1rem;
        padding: 1rem;
      }
      p,
      legend {
        margin: 0;
        font-size: var(--font-ui-small);
        line-height: 1.4;
      }
      fieldset {
        border: 0;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
      }
      legend {
        font-weight: 600;
        margin-bottom: 0.5rem;
      }
      label.mode {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 0 0.6rem;
        align-items: start;
        font-size: var(--font-ui-small);
      }
      label.mode input {
        grid-row: span 2;
        margin-top: 0.2rem;
      }
      .note {
        opacity: 0.7;
      }
      label.check {
        display: flex;
        gap: 0.6rem;
        align-items: center;
        font-size: var(--font-ui-small);
      }
      .song {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        font-size: var(--font-ui-small);
      }
      .song .title {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      select {
        font: inherit;
        max-width: 55%;
        padding: 0.3rem;
        border-radius: 4px;
        border: 1px solid var(--tint-strong);
        background: var(--tint);
        color: inherit;
      }
      .actions {
        display: flex;
        justify-content: flex-end;
      }
    `,
  ]

  constructor() {
    super()
    this.choices = []
    this.busy = false
    this.pdfApp = false
    this.pdfReady = false
    this._mode = 'everything'
    this._contents = {}
    this._blackAndWhite = false
    this._opened = 0
  }

  /** Open it, from the start again */
  show() {
    this._mode = 'everything'
    this._contents = {}
    this._blackAndWhite = false
    this._opened++
    this.pdfReady = false
    this._modal.value?.show()
  }

  close() {
    this._modal.value?.close()
  }

  _pick(songIndex: number, event: Event) {
    this.pdfReady = false
    this._contents = {
      ...this._contents,
      [songIndex]: (event.target as HTMLSelectElement).value as PrintContent,
    }
  }

  _print() {
    this.dispatchEvent(
      new PrintRequestEvent(
        this._mode,
        this._contents,
        this._blackAndWhite,
        this.pdfApp && this.pdfReady
      )
    )
  }

  _contentLabel(content: PrintContent) {
    return {
      both: t('print-content-both'),
      lyrics: t('print-content-lyrics'),
      chords: t('print-content-chords'),
      sheet: t('print-content-sheet'),
    }[content]
  }

  _buttonLabel() {
    if (!this.pdfApp) return t('print-button')
    return this.pdfReady ? t('print-share-pdf') : t('print-make-pdf')
  }

  _renderSong(choice: PrintChoice) {
    const chosen = this._contents[choice.songIndex] ?? DEFAULT_PRINT_CONTENT
    return html`<div class="song">
      <span class="title">${choice.songIndex + 1}. ${choice.title}</span>
      ${keyed(
        this._opened,
        html`<select
        aria-label=${choice.title}
        title=${choice.hasSheet ? '' : t('print-no-sheet')}
        @change=${(event: Event) => this._pick(choice.songIndex, event)}
      >
        ${PRINT_CONTENTS.map(
          content => html`<option
            value=${content}
            .selected=${content === chosen}
            ?disabled=${content === 'sheet' && !choice.hasSheet}
          >${this._contentLabel(content)}</option>`
        )}
      </select>`
      )}
    </div>`
  }

  override render() {
    const mode = (value: PrintMode, label: string, note: string) => html`
      <label class="mode">
        <input
          type="radio"
          name="print-mode"
          .checked=${this._mode === value}
          @change=${() => {
            this.pdfReady = false
            this._mode = value
          }}
        />
        <span>${label}</span>
        <span class="note">${note}</span>
      </label>`
    return html`
      <app-modal ${ref(this._modal)} size="large" heading=${t('print-heading')}>
        <section>
          ${
            this.choices.length
              ? html`
                <p>${this.pdfApp ? t('print-intro-pdf') : t('print-intro')}</p>
                <fieldset>
                  <legend>${t('print-mode-heading')}</legend>
                  ${mode('everything', t('print-mode-everything'), t('print-mode-everything-note'))}
                  ${mode('as-set', t('print-mode-as-set'), t('print-mode-as-set-note'))}
                </fieldset>
                ${
                  this._mode === 'everything'
                    ? html`<fieldset>
                        <legend>${t('print-songs-heading')}</legend>
                        ${this.choices.map(choice => this._renderSong(choice))}
                      </fieldset>`
                    : nothing
                }
                <label class="check">
                  ${keyed(
                    this._opened,
                    html`<input
                      type="checkbox"
                      .checked=${this._blackAndWhite}
                      @change=${(event: Event) => {
                        this.pdfReady = false
                        this._blackAndWhite = (event.target as HTMLInputElement).checked
                      }}
                    />`
                  )}
                  <span>${t('print-black-and-white')}</span>
                </label>
                <div class="actions">
                  <button class="btn primary" ?disabled=${this.busy} @click=${this._print}>
                    ${this.busy ? t('print-preparing') : this._buttonLabel()}
                  </button>
                </div>`
              : html`<p>${t('print-empty')}</p>`
          }
        </section>
      </app-modal>
    `
  }
}
customElements.define('setlist-print-dialog', SetlistPrintDialog)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-print-dialog': SetlistPrintDialog
  }
}
