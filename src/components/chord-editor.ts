import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { DEFAULT_ANNOTATION_KIND } from '../js/annotations/store.ts'
import { tellEdited } from '../js/chart-edited.ts'
import type { ChordSession } from '../js/chord-session.ts'
import type { ChordlessDB } from '../js/db.ts'
import type { LineChanges } from '../js/line-chords.ts'
import { getSpaceById } from '../js/space.ts'
import { mayEditCharts } from '../js/team-roles.ts'
import { reportError } from '../js/telemetry/telemetry.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { getKeyOffset } from '../js/transpose.ts'
import { asWritten, type ChordFrame } from '../js/typed-chord.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AnnotationEditor } from './annotation-editor.ts'
import './annotation-editor.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'
import type { AnnotationRequestEvent } from './song-section.ts'

/** The chords of a song were changed, or a change was taken back: it is to be drawn again */
export class ChordsChangedEvent extends Event {
  static readonly type = 'chord-editor:changed'
  readonly session: ChordSession
  constructor(session: ChordSession) {
    super(ChordsChangedEvent.type, { bubbles: true, composed: true })
    this.session = session
  }
}

/**
 * Changing the chords of a song on its lead sheet (docs/CHART_EDITOR.md, "Changing chords"): the bar at the bottom that says how many are
 * changed, and saving them. The page has one: it starts a session for a song (`start`), draws the song with what the session has, and says which
 * song is in view. What to change them to is asked in the line's editor (`<annotation-editor>`), which only the library has this open.
 *
 * Usage:
 *   <chord-editor .session=${the song in view's}></chord-editor>
 *   const session = await editor.start(uuid, db)
 *   editor.change(session, typed, frame, shownKey)
 *
 * @element chord-editor
 * @fires ChordsChangedEvent - The song is to be drawn again
 * @fires ChartEditedEvent - They were saved, or that was undone: the uuid is the variant to show
 */
export class ChordEditor extends LitElement {
  static override properties = {
    session: { attribute: false },
    _count: { state: true },
    _label: { state: true },
    _byDefault: { state: true },
    _saving: { state: true },
    _problem: { state: true },
  }

  /** The song in view's, or null */
  declare session: ChordSession | null
  declare _count: number
  declare _label: string
  declare _byDefault: boolean
  declare _saving: boolean
  declare _problem: string

  #line: Ref<AnnotationEditor> = createRef()
  #modal: Ref<AppModal> = createRef()

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      .bar {
        position: fixed;
        inset: auto 0 0;
        z-index: 1001;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
        max-width: var(--app-width, none);
        box-sizing: border-box;
        margin: 0 auto;
        padding: 0.5rem 0.75rem max(0.5rem, env(safe-area-inset-bottom));
        background: var(--bg-tertiary, #ecf0f1);
        color: var(--text-color);
        border-top: 1px solid var(--border-color);
        font-size: var(--font-ui-small);
      }

      .bar span {
        flex: 1;
        min-width: 0;
      }

      .btn {
        padding: 0.6rem 0.9rem;
        font-size: var(--font-ui-small);
      }

      form {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
      }

      p {
        margin: 0;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .error {
        color: var(--color-danger);
      }

      label {
        font-size: var(--font-ui-small);
      }

      .name .field {
        margin-top: 0.25rem;
      }

      .default {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }

      .discard {
        margin-left: auto;
      }
    `,
  ]

  constructor() {
    super()
    this.session = null
    this._count = 0
    this._label = ''
    this._byDefault = false
    this._saving = false
    this._problem = ''
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('session')) this._count = this.session?.count ?? 0
  }

  override updated(): void {
    // (the media player's tab is at the bottom too: it goes above the bar)
    document.body.toggleAttribute('data-chords-changed', this._count > 0)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.body.removeAttribute('data-chords-changed')
  }

  /** Start on a variant of a library: null where its chords are not this person's to change, or cannot be changed on a lead sheet */
  async start(uuid: string, db: ChordlessDB): Promise<ChordSession | null> {
    try {
      if (!mayEditCharts(await getSpaceById(db.spaceId))) return null
      const { ChordSession } = await import('../js/chord-session.ts')
      return await ChordSession.open(db, uuid)
    } catch (error) {
      // (the song is as it always was, but for its chords, which cannot be pressed)
      console.error('[ChordEditor] Could not find the chords on the lead sheet:', error)
      reportError(error, { 'chordless.error.where': 'chords.start' })
      return null
    }
  }

  #changed(session: ChordSession): void {
    if (session === this.session) this._count = session.count
    this.dispatchEvent(new ChordsChangedEvent(session))
  }

  /** Put chords and words in the place of the song's, as they were typed where it is shown in this key */
  change(
    session: ChordSession,
    { chords, words }: LineChanges,
    frame: ChordFrame,
    shownKey: string
  ): void {
    if (!chords.length && !words.length) return
    for (const { at, to } of chords)
      session.set(at, to && asWritten(to, frame, getKeyOffset(shownKey, session.key)))
    for (const word of words) session.setWord(word)
    this.#changed(session)
  }

  /** Ask for the chords of a line of the song in view, where it has no annotations to go with them (the library) */
  async ask({ chords, element }: AnnotationRequestEvent, shownKey: string): Promise<void> {
    const { session } = this
    const editor = this.#line.value
    if (!session || !editor || !chords) return
    const words = chords.units
      .flat()
      .map(({ lyrics }) => lyrics)
      .join('')
      .trim()
    const result = await editor.edit({
      anchorElement: element,
      about: words ? t('annotation-about-quoted', { text: words }) : t('annotation-about-bar'),
      text: '',
      kind: DEFAULT_ANNOTATION_KIND,
      canShare: true,
      isNew: true,
      chords,
      sungIn: at => session.sungIn(at),
      chordsOnly: true,
    })
    if (result) this.change(session, result.changes, chords.frame, shownKey)
  }

  #undo(session: ChordSession): void {
    session.undo()
    this.#changed(session)
  }

  /** Give up all of them, with a way back */
  #discard(session: ChordSession): void {
    const restore = session.clear()
    this.#modal.value?.close()
    this.#changed(session)
    toast(t('toast-chords-discarded'), {
      action: {
        label: t('action-undo'),
        run: () => {
          restore()
          this.#changed(session)
        },
      },
    })
  }

  #ask(session: ChordSession): void {
    this._label = session.inPlace ? session.label : t('chart-edit-name-default')
    this._byDefault = session.inPlace && session.isDefault
    this._problem = ''
    this.#modal.value?.show()
  }

  async #save(event: Event, session: ChordSession): Promise<void> {
    event.preventDefault()
    if (this._saving) return
    this._saving = true
    this._problem = ''
    try {
      const { getSignedInUser } = await import('../js/people.ts')
      const label = this._label.trim() || t('chart-edit-name-default')
      const byDefault = this._byDefault
      const by = (await getSignedInUser())?.name
      const saved = await session.save({ label, byDefault, by })
      session.clear()
      this.#modal.value?.close()
      this.#changed(session)
      tellEdited(this, saved, {
        from: session.uuid,
        label,
        defaultIn: byDefault ? session.db : null,
      })
    } catch (error) {
      console.error('[ChordEditor] Could not save the chords:', error)
      this._problem = t('chart-edit-failed', { reason: errorMessage(error) })
    } finally {
      this._saving = false
    }
  }

  #form(session: ChordSession) {
    const { inPlace, isDefault } = session
    return html`<form @submit=${(event: Event) => this.#save(event, session)}>
      <p>${t(inPlace ? 'chart-edit-saves-here' : 'chart-edit-saves-new')} ${t('chords-save-everywhere')}</p>
      <label class="name">
        ${t('versions-variant-name')}
        <input class="field" type="text" .value=${this._label} @input=${(event: Event) => {
          this._label = (event.target as HTMLInputElement).value
        }} />
      </label>
      ${
        inPlace && isDefault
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
        <button class="btn primary save" type="submit" ?disabled=${this._saving}>${t(inPlace ? 'action-save' : 'chart-edit-save-new')}</button>
        <button class="btn cancel" type="button" @click=${() => this.#modal.value?.close()}>${t('action-cancel')}</button>
        <button class="btn danger discard" type="button" @click=${() => this.#discard(session)}>${t('chords-discard')}</button>
      </div>
    </form>`
  }

  override render() {
    const { session } = this
    return html`
      <annotation-editor ${ref(this.#line)}></annotation-editor>
      ${
        session
          ? html`<app-modal ${ref(this.#modal)} heading=${t('chords-save-heading')}>${this.#form(session)}</app-modal>`
          : nothing
      }
      ${
        session && this._count
          ? html`<div class="bar" role="region" aria-label=${t('chords-bar')}>
            <span role="status">${t(session.changes.words.length ? 'line-changes' : 'chords-changed', { count: this._count })}</span>
            <button class="btn undo" type="button" @click=${() => this.#undo(session)}>${t('action-undo')}</button>
            <button class="btn primary open-save" type="button" @click=${() => this.#ask(session)}>${t('chords-save')}</button>
          </div>`
          : nothing
      }
    `
  }
}

customElements.define('chord-editor', ChordEditor)

declare global {
  interface HTMLElementTagNameMap {
    'chord-editor': ChordEditor
  }
  interface GlobalEventHandlersEventMap {
    [ChordsChangedEvent.type]: ChordsChangedEvent
  }
}
