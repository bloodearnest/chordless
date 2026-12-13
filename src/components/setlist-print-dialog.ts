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
import './icon.ts'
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
        min-width: 0;
      }
      /* Fluid, in the modal's own padding: nothing here has a width of its own, so it fits a phone's, and a long word
         or title wraps and never makes the dialog scroll sideways */
      section {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      p,
      legend {
        margin: 0;
        font-size: var(--font-ui-small);
        line-height: 1.3;
      }
      fieldset {
        border: 0;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
      }
      legend {
        font-weight: 600;
        margin-bottom: 0.25rem;
      }
      label.mode {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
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
        font-size: 0.9em;
        line-height: 1.25;
      }
      label.check {
        display: flex;
        gap: 0.6rem;
        align-items: center;
        font-size: var(--font-ui-small);
      }
      /* A song and its choice side by side, or one under the other where they do not fit */
      .song {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.25rem 0.75rem;
        font-size: var(--font-ui-small);
      }
      .song .title {
        flex: 1 1 8rem;
        min-width: 0;
      }
      details.songs summary {
        font-size: var(--font-ui-small);
        font-weight: 600;
        cursor: pointer;
      }
      details.songs .list {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        margin-top: 0.5rem;
      }
      select {
        font: inherit;
        flex: 0 1 auto;
        min-width: 0;
        max-width: 100%;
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
      .actions .btn {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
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
    // (a PDF made by the Worker has charts only: a lead sheet is not offered, whatever the song has)
    const noSheet = !choice.hasSheet || this.pdfApp
    const chosen = this._contents[choice.songIndex] ?? DEFAULT_PRINT_CONTENT
    return html`<div class="song">
      <span class="title">${choice.songIndex + 1}. ${choice.title}</span>
      ${keyed(
        this._opened,
        html`<select
        aria-label=${choice.title}
        title=${this.pdfApp ? t('print-no-sheet-pdf') : choice.hasSheet ? '' : t('print-no-sheet')}
        @change=${(event: Event) => this._pick(choice.songIndex, event)}
      >
        ${PRINT_CONTENTS.map(
          content => html`<option
            value=${content}
            .selected=${content === chosen}
            ?disabled=${content === 'sheet' && noSheet}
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
                  ${mode('as-set', t('print-mode-as-set'), t(this.pdfApp ? 'print-mode-as-set-note-pdf' : 'print-mode-as-set-note'))}
                </fieldset>
                ${
                  this._mode === 'everything'
                    ? keyed(
                        this._opened,
                        // (closed: lyrics and chords is what nearly every song is, and a long list is what makes a dialog scroll)
                        html`<details class="songs">
                          <summary>${t('print-songs-heading')}</summary>
                          <div class="list">
                            ${this.choices.map(choice => this._renderSong(choice))}
                          </div>
                        </details>`
                      )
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
                    ${
                      // (the share sheet opens on this tap: iOS's own share symbol, as people know it by)
                      this.pdfApp && this.pdfReady && !this.busy
                        ? html`<app-icon name="share-up" size="20"></app-icon>`
                        : nothing
                    }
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
