import { css, html, LitElement, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { PrintChoice } from '../js/setlist/print-controller.ts'
import {
  DEFAULT_PRINT_CONTENT,
  DEFAULT_PRINT_LAYOUT,
  PRINT_CONTENTS,
  type PrintContent,
  type PrintLayout,
  type PrintMode,
} from '../js/setlist/print-plan.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import './icon.ts'
import './print-layout-picker.ts'
import type { PrintLayoutChangeEvent } from './print-layout-picker.ts'
import { buttonStyles } from './shared-styles.ts'

/** What was asked to print: `contents` is what each song prints as (by its place), used by `everything` */
export class PrintRequestEvent extends Event {
  static readonly type = 'setlist-print:print'
  readonly mode: PrintMode
  readonly contents: Record<number, PrintContent>
  readonly blackAndWhite: boolean
  /** The PDF the Worker made for these choices is ready: share it, do not make another */
  readonly share: boolean
  /** The songs to print, by their place in the setlist; null: all of them */
  readonly songs: number[] | null
  /** The chords as they are played with the capo (as on screen), or those of the key as written */
  readonly useCapo: boolean
  /** The sections a leader's structure leaves out are printed too, after the others */
  readonly notSung: boolean
  /** The page's orientation, and the columns of a chart */
  readonly layout: PrintLayout
  constructor(
    mode: PrintMode,
    contents: Record<number, PrintContent>,
    blackAndWhite = false,
    share = false,
    {
      songs = null,
      useCapo = true,
      notSung = true,
      layout = DEFAULT_PRINT_LAYOUT,
    }: {
      songs?: number[] | null
      useCapo?: boolean
      notSung?: boolean
      layout?: PrintLayout
    } = {}
  ) {
    super(PrintRequestEvent.type, { bubbles: true, composed: true })
    this.mode = mode
    this.contents = contents
    this.blackAndWhite = blackAndWhite
    this.share = share
    this.songs = songs
    this.useCapo = useCapo
    this.notSung = notSung
    this.layout = layout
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
    _left: { state: true },
    _useCapo: { state: true },
    _notSung: { state: true },
    _layout: { state: true },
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
  /** The songs left out, by their place in the setlist: none until a person leaves one out, so every song is in by default */
  declare _left: number[]
  /** Chords for the capo, as on screen (the default), or as written in the key */
  declare _useCapo: boolean
  /** The sections a leader's structure leaves out are printed, in case they are sung after all (the default), or not */
  declare _notSung: boolean
  /** The page's orientation and the columns of a chart: portrait, two columns, until it is chosen */
  declare _layout: PrintLayout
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
      /* On a short screen the explanations go, and what they explain stays: a dialog that scrolls is worse than one that is brief */
      @media (max-height: 700px) {
        .note {
          display: none;
        }
        section {
          gap: 0.4rem;
        }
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
      .song .pick {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex: 1 1 8rem;
        min-width: 0;
      }
      .song .title {
        min-width: 0;
      }
      details.songs summary {
        display: flex;
        justify-content: space-between;
        gap: 0.5rem;
        font-size: var(--font-ui-small);
        font-weight: 600;
        cursor: pointer;
      }
      /* (a flex summary has no marker of its own: this one says that it opens) */
      details.songs summary {
        list-style: none;
      }
      details.songs summary::-webkit-details-marker {
        display: none;
      }
      details.songs summary::before {
        content: '▸';
        flex: none;
      }
      details.songs[open] summary::before {
        content: '▾';
      }
      details.songs summary span:first-of-type {
        flex: 1 1 auto;
        min-width: 0;
      }
      details.songs .count {
        font-weight: 400;
        opacity: 0.7;
        white-space: nowrap;
      }
      details.songs .all {
        display: flex;
        gap: 1rem;
      }
      button.link {
        border: 0;
        background: none;
        padding: 0;
        font: inherit;
        font-size: var(--font-ui-small);
        color: var(--color-primary, #2477ad);
        text-decoration: underline;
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
    this._left = []
    this._useCapo = true
    this._notSung = true
    this._layout = DEFAULT_PRINT_LAYOUT
    this._opened = 0
  }

  /** Open it, from the start again */
  show() {
    this._mode = 'everything'
    this._contents = {}
    this._blackAndWhite = false
    this._left = []
    this._useCapo = true
    this._notSung = true
    this._layout = DEFAULT_PRINT_LAYOUT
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

  /** The songs that are to be printed, in their order */
  _chosen(): PrintChoice[] {
    return this.choices.filter(choice => !this._left.includes(choice.songIndex))
  }

  /** Whether to offer the capo: with the controls on (a song has a capo above 0 only then) and at least one of the songs printed having one */
  _capoOffered(): boolean {
    return this._chosen().some(choice => choice.capo > 0)
  }

  /** Whether to offer to leave out what is not sung: where the structure of a song that is printed leaves something out */
  _notSungOffered(): boolean {
    return this._chosen().some(choice => choice.notSung === true)
  }

  _leave(songIndex: number, left: boolean) {
    this.pdfReady = false
    this._left = left ? [...this._left, songIndex] : this._left.filter(index => index !== songIndex)
  }

  _all(all: boolean) {
    this.pdfReady = false
    this._left = all ? [] : this.choices.map(choice => choice.songIndex)
  }

  _print() {
    const chosen = this._chosen()
    this.dispatchEvent(
      new PrintRequestEvent(
        this._mode,
        this._contents,
        this._blackAndWhite,
        this.pdfApp && this.pdfReady,
        {
          songs: chosen.length === this.choices.length ? null : chosen.map(c => c.songIndex),
          useCapo: this._useCapo,
          notSung: this._notSung,
          layout: this._layout,
        }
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
    const chosen = this._chosen().includes(choice)
    const chosenContent = this._contents[choice.songIndex] ?? DEFAULT_PRINT_CONTENT
    return html`<div class="song">
      <label class="pick">
        <input
          type="checkbox"
          .checked=${chosen}
          @change=${(event: Event) =>
            this._leave(choice.songIndex, !(event.target as HTMLInputElement).checked)}
        />
        <span class="title">${choice.songIndex + 1}. ${choice.title}</span>
      </label>
      ${
        // (what a song prints as is for the everything mode, and for a song that is printed)
        this._mode === 'everything'
          ? keyed(
              this._opened,
              html`<select
                aria-label=${choice.title}
                title=${this.pdfApp ? t('print-no-sheet-pdf') : choice.hasSheet ? '' : t('print-no-sheet')}
                ?disabled=${!chosen}
                @change=${(event: Event) => this._pick(choice.songIndex, event)}
              >
                ${PRINT_CONTENTS.map(
                  content => html`<option
                    value=${content}
                    .selected=${content === chosenContent}
                    ?disabled=${content === 'sheet' && noSheet}
                  >${this._contentLabel(content)}</option>`
                )}
              </select>`
            )
          : nothing
      }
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
                <print-layout-picker
                  .layout=${this._layout}
                  @print-layout:change=${(event: PrintLayoutChangeEvent) => {
                    this.pdfReady = false
                    this._layout = event.layout
                  }}
                ></print-layout-picker>
                ${keyed(
                  this._opened,
                  // (closed: every song is in, and lyrics and chords is what nearly every song is; a long list is what makes a dialog scroll)
                  html`<details class="songs">
                    <summary>
                      <span>${t(this._mode === 'everything' ? 'print-songs-heading' : 'print-songs-heading-as-set')}</span>
                      <span class="count">${t('print-songs-count', { selected: this._chosen().length, total: this.choices.length })}</span>
                    </summary>
                    <div class="list">
                      <div class="all">
                        <button class="link" type="button" @click=${() => this._all(true)}>${t('print-songs-all')}</button>
                        <button class="link" type="button" @click=${() => this._all(false)}>${t('print-songs-none')}</button>
                      </div>
                      ${this.choices.map(choice => this._renderSong(choice))}
                    </div>
                  </details>`
                )}
                ${
                  this._capoOffered()
                    ? html`<label class="check">
                        ${keyed(
                          this._opened,
                          html`<input
                            type="checkbox"
                            .checked=${this._useCapo}
                            @change=${(event: Event) => {
                              this.pdfReady = false
                              this._useCapo = (event.target as HTMLInputElement).checked
                            }}
                          />`
                        )}
                        <span>${t('print-use-capo')}</span>
                      </label>`
                    : nothing
                }
                ${
                  this._notSungOffered()
                    ? html`<label class="check">
                        ${keyed(
                          this._opened,
                          html`<input
                            type="checkbox"
                            .checked=${this._notSung}
                            @change=${(event: Event) => {
                              this.pdfReady = false
                              this._notSung = (event.target as HTMLInputElement).checked
                            }}
                          />`
                        )}
                        <span>${t('print-include-not-sung')}</span>
                      </label>`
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
                  <button
                    class="btn primary"
                    ?disabled=${this.busy || this._chosen().length === 0}
                    @click=${this._print}
                  >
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
