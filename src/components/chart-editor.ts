import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { SongRecord } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import type { EditProblem, SavedEdit } from '../js/edited-chart.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AppModal, ModalCloseEvent } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** A chart was edited, or an edit undone: this is the variant to show now */
export class ChartEditedEvent extends Event {
  static readonly type = 'chart-editor:edited'
  readonly uuid: string
  /** The variant whose chart was edited; none where an edit was undone */
  readonly from: string | null
  /** Whoever hears it can do something more, such as have a setlist play it: what came of that is said with the saving, and undone with it */
  also: Promise<{ said: string; undo?: () => Promise<void> } | null> | null = null
  constructor(uuid: string, from: string | null = null) {
    super(ChartEditedEvent.type, { bubbles: true, composed: true })
    this.uuid = uuid
    this.from = from
  }
}

/** What each problem says: the messages are named here, so that the catalogue can be checked against the code */
const PROBLEM_TEXT: Record<EditProblem, Parameters<typeof t>[0]> = {
  empty: 'chart-edit-empty',
  identity: 'chart-edit-identity',
  key: 'chart-edit-key',
}

/** What was typed and not saved, by the variant: on this device until its tab is closed, so that no way of leaving the editor loses it */
const draftKey = (uuid: string) => `chart-draft:${uuid}`
interface Draft {
  /** The chart it was typed over: over another, it is no use */
  before: string
  text: string
  label: string
}
function draftOf(uuid: string, before: string): Draft | null {
  const kept = sessionStorage.getItem(draftKey(uuid))
  const draft = kept ? (JSON.parse(kept) as Draft) : null
  return draft?.before === before ? draft : null
}

/** What is being edited */
interface Editing {
  db: ChordlessDB
  song: SongRecord
  /** The chart as it was given to be edited */
  before: string
  /** What was typed before and not saved is what is shown */
  resumed: boolean
  /** The key it is written in; none for a chart that does not say */
  key: string
  /** The variant has a lead sheet, which the edited one will not have */
  hasSheet: boolean
  /** Saving changes this variant: it was made by an edit */
  inPlace: boolean
}

/**
 * Editing a song's chart as text (docs/CHART_EDITOR.md): the whole ChordPro, saved as a variant of the one it was made from, with a name,
 * and as the song's default if the person says so. A variant that was made this way is changed itself. Closing it with changes that are not
 * saved keeps them for when it is opened again; saving offers Undo.
 *
 * Usage:
 *   <chart-editor></chart-editor>
 *   editor.edit(song, db)
 *
 * @fires ChartEditedEvent - It was saved, or that was undone: the uuid is the variant to show
 */
export class ChartEditor extends LitElement {
  static override properties = {
    _editing: { state: true },
    _text: { state: true },
    _label: { state: true },
    _byDefault: { state: true },
    _problem: { state: true },
    _saving: { state: true },
    _key: { state: true },
  }

  declare _editing: Editing | null
  declare _text: string
  declare _label: string
  declare _byDefault: boolean
  declare _problem: string
  declare _saving: boolean
  /** The key the text says it is in now */
  declare _key: string

  _modal: Ref<AppModal> = createRef()

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      form {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        flex: 1;
      }
      app-modal::part(body) {
        display: flex;
        flex-direction: column;
        padding: min(1.5rem, 4vw);
      }
      p {
        margin: 0;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .note {
        color: var(--text-color);
      }
      .error {
        color: var(--color-danger);
      }
      /* (it has the room that is left, and a few lines where there is little) */
      textarea.field {
        flex: 1;
        min-height: 7rem;
        resize: vertical;
        font-family: var(--font-family-mono, ui-monospace, monospace);
        font-size: var(--font-ui-small);
        line-height: 1.5;
      }
      label {
        font-size: var(--font-ui-small);
      }
      label.default {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      .name .field {
        margin-top: 0.25rem;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      .actions .btn {
        padding: 0.6rem 0.9rem;
        font-size: var(--font-ui-small);
      }
    `,
  ]

  constructor() {
    super()
    this._editing = null
    this._text = ''
    this._label = ''
    this._byDefault = false
    this._problem = ''
    this._saving = false
    this._key = ''
  }

  /** Open a variant's chart to be edited */
  async edit(song: SongRecord, db: ChordlessDB): Promise<void> {
    try {
      const { isEdited, keyOf, textToEdit } = await import('../js/edited-chart.ts')
      const chart = await db.getChordPro(song.chordproFileId)
      if (!chart) throw new Error('The chart is not on this device')
      const before = textToEdit(chart.content)
      const inPlace = isEdited(song)
      const draft = draftOf(song.uuid, before)
      this._editing = {
        db,
        song,
        before,
        resumed: draft !== null,
        key: keyOf(before),
        inPlace,
        hasSheet: Boolean(await db.getScore(song.uuid)),
      }
      this._text = draft?.text ?? before
      this._key = keyOf(this._text)
      this._label = draft?.label ?? (inPlace ? song.variantLabel : t('chart-edit-name-default'))
      this._byDefault = inPlace && song.isDefault
      this._problem = ''
      await this.#open()
    } catch (error) {
      console.error('[ChartEditor] Could not open the chart:', error)
      toast(t('toast-chart-open-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  async #open(): Promise<void> {
    await this.updateComplete
    this._modal.value?.show()
  }

  get #changed(): boolean {
    return this._editing !== null && this._text !== this._editing.before
  }

  /** The text was changed: it is kept as it is typed */
  async #typed(text: string): Promise<void> {
    this._text = text
    const { song, before } = this._editing as Editing
    this.#keepDraft()
    const { keyOf } = await import('../js/edited-chart.ts')
    if (this._editing?.song === song && this._editing.before === before)
      this._key = keyOf(this._text)
  }

  #keepDraft(): void {
    const { song, before } = this._editing as Editing
    if (!this.#changed) {
      sessionStorage.removeItem(draftKey(song.uuid))
      return
    }
    const draft: Draft = { before, text: this._text, label: this._label }
    try {
      sessionStorage.setItem(draftKey(song.uuid), JSON.stringify(draft))
    } catch (error) {
      // (no room for it: it is still in the editor, until the page is left)
      console.warn('[ChartEditor] Could not keep what was typed:', error)
    }
  }

  /** Give up what was typed before, for the chart as it is */
  #startAgain(): void {
    const editing = this._editing as Editing
    this._text = editing.before
    this._key = editing.key
    this._editing = { ...editing, resumed: false }
    this.#keepDraft()
  }

  /** Closed, however it was: changes that are not saved are not lost by a stray Escape */
  #closed(event: ModalCloseEvent): void {
    // (it is in another dialog, which is not the one that closed)
    event.stopPropagation()
    if (!this.#changed) return
    toast(t('toast-chart-not-saved'))
  }

  async #save(event: Event): Promise<void> {
    event.preventDefault()
    if (!this._editing || this._saving) return
    const { db, song, before } = this._editing
    this._saving = true
    this._problem = ''
    try {
      const { problemWith, saveEdit } = await import('../js/edited-chart.ts')
      const problem = problemWith(song, before, this._text)
      if (problem) {
        this._problem = t(PROBLEM_TEXT[problem])
        return
      }
      const { getSignedInUser } = await import('../js/people.ts')
      const label = this._label.trim() || t('chart-edit-name-default')
      const saved = await saveEdit(db, song.uuid, this._text, {
        label,
        byDefault: this._byDefault,
        by: (await getSignedInUser())?.name,
      })
      // (it is saved: closing it has nothing to say)
      sessionStorage.removeItem(draftKey(song.uuid))
      const modal = this._modal.value
      this._editing = null
      modal?.close()
      const event = new ChartEditedEvent(saved.song.uuid, song.uuid)
      this.dispatchEvent(event)
      void this.#say(saved, label, event.also, this._byDefault ? db : null)
    } catch (error) {
      console.error('[ChartEditor] Could not save the chart:', error)
      this._problem = t('chart-edit-failed', { reason: errorMessage(error) })
    } finally {
      this._saving = false
    }
  }

  /** Say that it is saved, at once; and then what more came of it, with one Undo for both */
  async #say(
    saved: SavedEdit,
    variant: string,
    also: ChartEditedEvent['also'],
    /** The library, where the edit was made the song's default: setlists go on playing what they name */
    defaultIn: ChordlessDB | null
  ): Promise<void> {
    let undone = false
    const said = t('toast-chart-saved', { variant })
    const undo = (more?: () => Promise<void>) => ({
      action: {
        label: t('action-undo'),
        run: () => {
          undone = true
          void this.#undo(saved, more)
        },
      },
    })
    toast(said, undo())
    try {
      const more = await also
      // (undone while the setlist was being changed: that goes back too)
      if (undone) {
        await more?.undo?.()
        return
      }
      const { playingAnother, setlistsOnAnother } = await import('../js/setlist-versions.ts')
      const others = defaultIn && (await setlistsOnAnother(defaultIn, saved.song.id))
      const count = others ? playingAnother(others, saved.song).length : 0
      const words = [more?.said, count ? t('chart-edit-other-setlists', { count }) : null]
      if (!undone && words.some(Boolean))
        toast([said, ...words].filter(Boolean).join(' '), undo(more?.undo))
    } catch (error) {
      console.error('[ChartEditor] The setlist could not play the edited chart:', error)
      toast(t('toast-setlist-version-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  async #undo(saved: SavedEdit, more?: () => Promise<void>): Promise<void> {
    try {
      // (the setlist first: it is not to play a variant that has gone)
      await more?.()
      this.dispatchEvent(new ChartEditedEvent(await saved.undo()))
    } catch (error) {
      console.error('[ChartEditor] Could not undo the edit:', error)
      toast(t('toast-chart-undo-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  #form({ song, key, hasSheet, inPlace, resumed }: Editing) {
    return html`
      <form @submit=${(event: Event) => this.#save(event)}>
        <p>
          ${t('chart-edit-brackets')} ${key ? t('chart-edit-in-key', { key }) : nothing}
          ${t(inPlace ? 'chart-edit-saves-here' : 'chart-edit-saves-new')}
        </p>
        ${
          resumed
            ? html`<p class="note resumed">
                ${t('chart-edit-resumed')}
                <button class="btn again" type="button" @click=${() => this.#startAgain()}>${t('chart-edit-start-again')}</button>
              </p>`
            : nothing
        }
        <textarea
          class="field"
          aria-label=${t('chart-edit-label')}
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          .value=${this._text}
          @input=${(event: Event) => {
            void this.#typed((event.target as HTMLTextAreaElement).value)
          }}
        ></textarea>
        ${hasSheet ? html`<p class="note">${t('chart-edit-no-sheet')}</p>` : nothing}
        ${
          key && this._key && this._key !== key
            ? html`<p class="note new-key" role="status">${t('chart-edit-new-key', { from: key, to: this._key })}</p>`
            : nothing
        }
        <label class="name">
          ${t('versions-variant-name')}
          <input class="field" type="text" .value=${this._label} @input=${(event: Event) => {
            this._label = (event.target as HTMLInputElement).value
          }} />
        </label>
        ${
          inPlace && song.isDefault
            ? nothing
            : html`<label class="default">
              <input type="checkbox" .checked=${this._byDefault} @change=${(event: Event) => {
                this._byDefault = (event.target as HTMLInputElement).checked
              }} />
              ${t('chart-edit-default')}
            </label>`
        }
        ${this._problem ? html`<p class="error" role="alert">${this._problem}</p>` : nothing}
        <div class="actions">
          <button class="btn primary save" type="submit" ?disabled=${this._saving || !this.#changed}>
            ${t(inPlace ? 'action-save' : 'chart-edit-save-new')}
          </button>
          <button class="btn cancel" type="button" @click=${() => this._modal.value?.close()}>${t('action-cancel')}</button>
        </div>
      </form>
    `
  }

  override render() {
    // (there is no dialog until a chart is opened: this is in the details of every song)
    if (!this._editing) return nothing
    return html`<app-modal
      ${ref(this._modal)}
      size="fullscreen"
      heading=${t('chart-edit-heading', { title: this._editing.song.title })}
      @app-modal:close=${(event: ModalCloseEvent) => this.#closed(event)}
    >${this.#form(this._editing)}</app-modal>`
  }
}

customElements.define('chart-editor', ChartEditor)

declare global {
  interface HTMLElementTagNameMap {
    'chart-editor': ChartEditor
  }
  interface GlobalEventHandlersEventMap {
    [ChartEditedEvent.type]: ChartEditedEvent
  }
}
