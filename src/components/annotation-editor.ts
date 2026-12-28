import { css, html, LitElement, nothing } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import { ref } from 'lit/directives/ref.js'
import type { AnnotationKind } from '../js/annotations/store.ts'
import { DialogPopup } from '../js/dialog-popup.ts'
import { hasWords, type LineChanges, type LineChords } from '../js/line-chords.ts'
import { LONGEST_SONG_NOTE } from '../js/setlist-note.ts'
import type { ChordAt } from '../js/sheet-chords.ts'
import { t } from '../js/text.ts'
import { frameBounds } from '../js/utils/frame.ts'
import type { LineChordsEditor } from './line-chords.ts'
import './line-chords.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** What the annotation editor is asked to edit */
export interface AnnotationEditorRequest {
  /** What it opens beside */
  anchorElement: HTMLElement
  /** What the annotation is on: “grace”, or “Chorus” */
  about: string
  text: string
  kind: AnnotationKind
  /** The user can share an annotation with everyone (else "Everyone" is off, with the reason) */
  canShare: boolean
  /** An annotation that is not made yet: there is nothing to delete */
  isNew: boolean
  /** The chords of the line or bar it is on, where the person may change them (docs/CHART_EDITOR.md, "One editor for a line") */
  chords?: LineChords | null
  /** The sections a chord is sung in */
  sungIn?: (at: ChordAt) => string[]
  /** There is no annotation to be had here (the library): the chords alone */
  chordsOnly?: boolean
}

/** What was chosen: kept as this (an annotation with no text is deleted), or deleted; null if closed without either. And the chords and words that were changed */
export type AnnotationEditorResult =
  | { action: 'save'; text: string; kind: AnnotationKind; changes: LineChanges }
  | { action: 'delete'; changes: LineChanges }
  | null

/**
 * The editor for a line, a bar, a section or a song (docs/ANNOTATIONS.md): its annotation, and who sees it (just me, or
 * everyone who has the setlist); and behind "Edit chords and words" those of the line or bar, which are changed far less often. A popup in a modal <dialog> beside what was pressed; on a narrow
 * screen it sits at the top, clear of the on-screen keyboard.
 *
 *   const result = await editor.edit({ anchorElement, about: '“grace”', … })
 */
export class AnnotationEditor extends LitElement {
  static override properties = {
    _request: { state: true },
    _text: { state: true },
    _kind: { state: true },
    chordsOpen: { attribute: false },
  }

  declare _request: AnnotationEditorRequest | null
  declare _text: string
  declare _kind: AnnotationKind
  /** "Edit chords" is open: it stays so for the next line, as chords are changed many at a time, until the page folds it */
  declare chordsOpen: boolean

  #popup = new DialogPopup(this, { position: dialog => this.#place(dialog) })
  #settle: ((result: AnnotationEditorResult) => void) | null = null
  #answer: AnnotationEditorResult = null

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
        top: -9999px;
        left: -9999px;
        margin: 0;
        padding: 1rem;
        width: min(22rem, calc(100vw - 1rem));
        max-width: calc(100vw - 1rem);
        /* (never taller than the screen, or the on-screen keyboard's: the buttons stay reachable) */
        max-height: calc(100dvh - 4rem);
        overflow-x: hidden;
        overflow-y: auto;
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
      }

      textarea {
        line-height: 1.3;
        resize: vertical;
        min-height: 4.5em;
      }

      textarea.short {
        min-height: 0;
      }

      .chords {
        margin-top: 0.75rem;
        border-top: 1px solid var(--border-color, #d5dbdb);
      }

      summary {
        padding: 0.75rem 0;
        font-size: var(--font-ui-small);
        font-weight: 600;
        cursor: pointer;
      }

      fieldset {
        border: none;
        padding: 0;
        margin: 0.75rem 0 0;
      }

      legend {
        padding: 0;
        font-size: var(--font-ui-small);
        opacity: 0.75;
      }

      .choices {
        display: flex;
        gap: 0.25rem;
        margin-top: 0.25rem;
      }

      .choices label {
        flex: 1;
        text-align: center;
        padding: 0.5rem 0.4rem;
        border: 1px solid var(--border-color, #d5dbdb);
        border-radius: 6px;
        cursor: pointer;
        font-size: var(--font-ui-small);
      }

      .choices label:has(input:checked) {
        background: var(--button-bg, #2477ad);
        border-color: var(--button-bg, #2477ad);
        color: var(--button-text, white);
      }

      .choices label:has(input:disabled) {
        opacity: 0.45;
        cursor: not-allowed;
      }

      .choices label:has(input:focus-visible) {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: 2px;
      }

      .choices input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }

      .hint {
        margin: 0.35rem 0 0;
        font-size: var(--font-ui-small);
        opacity: 0.75;
      }

      /* Delete alone on the left, Cancel and Done together on the right; on a very narrow screen
         Delete takes a row of its own rather than crowding the other two off the edge */
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 0.5rem;
        margin-top: 1rem;
      }

      .actions .btn {
        padding: 0.55rem 0.9rem;
        font-size: var(--font-ui-small);
      }

      .actions .delete {
        margin-right: auto;
      }
    `,
  ]

  constructor() {
    super()
    this._request = null
    this._text = ''
    this._kind = 'private'
    this.chordsOpen = false
  }

  /** Open it; resolves when it is closed */
  edit(request: AnnotationEditorRequest): Promise<AnnotationEditorResult> {
    this.#settle?.(null)
    this._request = request
    this._text = request.text
    this._kind = request.kind
    this.#answer = null
    return new Promise(resolve => {
      this.#settle = resolve
      void this.updateComplete.then(() => {
        this.#popup.show()
        if (this.#showsChords) void this.#lineChords?.edit()
        else this.renderRoot.querySelector('textarea')?.focus()
      })
    })
  }

  /** Beside what was pressed (below it, or above if there is no room); at the top on a narrow screen */
  #place(dialog: HTMLDialogElement) {
    const frame = frameBounds()
    const width = dialog.offsetWidth
    const target = this._request?.anchorElement.getBoundingClientRect()
    const narrow = window.innerWidth < 640
    if (!target || narrow) {
      dialog.style.top = '3rem'
      dialog.style.left = `${Math.max(frame.left + 8, (frame.left + frame.right - width) / 2)}px`
      return
    }
    const below = target.bottom + 6
    const room = window.innerHeight - below
    dialog.style.top = `${room >= dialog.offsetHeight ? below : Math.max(8, target.top - dialog.offsetHeight - 6)}px`
    dialog.style.left = `${Math.max(frame.left + 8, Math.min(target.left, frame.right - width - 8))}px`
  }

  #finish(result: AnnotationEditorResult) {
    this.#answer = result
    this.#popup.close()
  }

  #closed = () => {
    this.#popup.onClose()
    // (a request that came in just after one was closed has reopened it: this is the old one's event)
    if (this.#popup.isOpen) return
    const settle = this.#settle
    this.#settle = null
    settle?.(this.#answer)
  }

  get #showsChords(): boolean {
    return Boolean(this._request?.chords && (this.chordsOpen || this._request.chordsOnly))
  }

  get #lineChords(): LineChordsEditor | null {
    return this.renderRoot.querySelector('line-chords')
  }

  /** The chords and words that were changed, whether they are folded away again or not; null where one cannot be, and is shown */
  #changes(): LineChanges | null {
    const editor = this.#lineChords
    const changes = editor ? editor.take() : { chords: [], words: [] }
    if (!changes) this.chordsOpen = true
    return changes
  }

  #save() {
    const changes = this.#changes()
    if (changes)
      this.#finish({ action: 'save', text: this._text.trim(), kind: this._kind, changes })
  }

  #delete() {
    const changes = this.#changes()
    if (changes) this.#finish({ action: 'delete', changes })
  }

  async #toggleChords(event: Event) {
    // (opened by its property, so that what is in it can be gone to at once)
    event.preventDefault()
    this.chordsOpen = !this.chordsOpen
    await this.updateComplete
    this.#place(this.#popup.element as HTMLDialogElement)
    if (this.chordsOpen) await this.#lineChords?.edit()
  }

  override render() {
    const request = this._request
    if (!request) return html``
    const hint = !request.canShare
      ? t('annotation-hint-cannot-share')
      : this._kind === 'shared'
        ? t('annotation-hint-shared')
        : ''
    const { chords, sungIn = () => [], chordsOnly = false } = request
    const isWorded = chords && hasWords(chords)
    const fold = isWorded ? 'line-words' : 'line-chords'
    const heading = isWorded ? 'line-words-heading' : 'line-chords-heading'
    const line = chords
      ? html`<line-chords
          .line=${chords}
          .sungIn=${sungIn}
          @keydown=${(event: KeyboardEvent) => {
            // (Enter in the box, not on a chord)
            if (event.key !== 'Enter' || !(event.composedPath()[0] instanceof HTMLInputElement))
              return
            event.preventDefault()
            this.#save()
          }}
        ></line-chords>`
      : nothing
    // (with the chords open there is little room above an on-screen keyboard)
    const isShort = this.#showsChords && !this._text.trim()
    return html`
      <dialog
        ${ref(this.#popup.ref)}
        aria-label=${chordsOnly ? t(fold) : t('annotation-label')}
        @click=${this.#popup.onClick}
        @close=${this.#closed}
      >
        <h2>${t(chordsOnly ? heading : request.isNew ? 'annotation-heading-new' : 'annotation-heading', { about: request.about })}</h2>
        ${
          chordsOnly
            ? line
            : html`<textarea
          class=${classMap({ field: true, short: isShort })}
          rows=${isShort ? 1 : 3}
          maxlength=${LONGEST_SONG_NOTE}
          aria-label=${t('annotation-text-label')}
          placeholder=${t('annotation-example')}
          .value=${this._text}
          @input=${(event: Event) => {
            this._text = (event.target as HTMLTextAreaElement).value
          }}
          @keydown=${(event: KeyboardEvent) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) this.#save()
          }}
        ></textarea>
        <fieldset ?hidden=${isShort}>
          <legend>${t('annotation-seen-by')}</legend>
          <div class="choices">
            ${this.#radio('private', t('annotation-seen-me'))}
            ${this.#radio('shared', t('annotation-seen-everyone'), !request.canShare)}
          </div>
          ${hint ? html`<p class="hint">${hint}</p>` : ''}
        </fieldset>
        ${
          chords
            ? html`<details class="chords" ?open=${this.chordsOpen}>
              <summary @click=${(event: Event) => this.#toggleChords(event)}>${t(fold)}</summary>
              ${line}
            </details>`
            : nothing
        }`
        }
        <div class="actions">
          ${
            request.isNew || chordsOnly
              ? ''
              : html`<button class="btn danger delete" @click=${() => this.#delete()}>
                  ${t('action-delete')}
                </button>`
          }
          <button class="btn" @click=${() => this.#finish(null)}>${t('action-cancel')}</button>
          <button class="btn primary" @click=${() => this.#save()}>${t('action-done')}</button>
        </div>
      </dialog>
    `
  }

  #radio(kind: AnnotationKind, label: string, disabled = false) {
    return html`<label>
      <input
        type="radio"
        name="seen-by"
        .value=${kind}
        .checked=${this._kind === kind}
        ?disabled=${disabled}
        @change=${() => {
          this._kind = kind
        }}
      />
      ${label}
    </label>`
  }
}

customElements.define('annotation-editor', AnnotationEditor)

declare global {
  interface HTMLElementTagNameMap {
    'annotation-editor': AnnotationEditor
  }
}
