import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { LineChords } from '../js/chart/line-chords.ts'
import type { SungOrder } from '../js/chart/sung-order.ts'
import {
  DEFAULT_NASHVILLE_MINOR,
  getKeyOffset,
  transposeChordBySemitones,
  transposeSong,
} from '../js/chart/transpose.ts'
import { asWritten } from '../js/chart/typed-chord.ts'
import type { ParsedChart, SongRecord } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { tellEdited } from '../js/library/chart-edited.ts'
import type { ChangedLine, ChordSession, EditedSong } from '../js/library/chord-session.ts'
import { type BarPlacements, barPlacements } from '../js/score/score-section.ts'
import { reportError } from '../js/telemetry/telemetry.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AppModal, ModalCloseEvent } from './app-modal.ts'
import './app-modal.ts'
import type { ChartEditor } from './chart-editor.ts'
import './chart-editor.ts'
import type { LineChordsEditor } from './line-chords.ts'
import './line-chords.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'
import type { SongDisplay } from './song-display.ts'
import './song-display.ts'
import type { LineChosenEvent } from './song-section.ts'

/** Where the song is edited from */
export interface EditFrom {
  /** The key it is shown in there: its chords are shown, and typed, in that */
  key?: string | undefined
  /** It is a setlist's, which can play the new version */
  inSetlist?: boolean
  /** The order its sections are drawn in there: as the chart is written, where it says none */
  order?: SungOrder | null
}

/** A song that is to be edited, and what of it can be */
interface Asking extends EditFrom {
  song: SongRecord
  db: ChordlessDB
  /** None for a song that was not made from its lead sheet, or is not found on it: it is edited as text */
  session: ChordSession | null
  /** It can be put right as it is: one that has a sheet it is not found on would no longer be what that says */
  canFix: boolean
  isFix: boolean
}

/** What is being edited */
interface Editing extends EditFrom {
  song: SongRecord
  db: ChordlessDB
  session: ChordSession
  /** The song itself is put right, and no version made of it */
  isFix: boolean
  /** How many setlists have it: they all get a fix */
  used: number
  /** There were changes from before, that had not been saved */
  resumed: boolean
}

/** A line of the chart, by its section and its place there; or a grid of bars, which is all the lines up to `to` */
interface Place {
  section: number
  from: number
  to: number
}

/**
 * Changing a song itself, its words and its chords (docs/CHART_EDITOR.md, "The song editor"). It is asked first whether a mistake is put right, in the song
 * itself, or a version made. Then all of the song is there, in a dialog over the page, with nothing else to do, so that a tap opens a line; and what was
 * changed is looked over, and saved. A song that was not
 * made from its lead sheet has its text to edit (`<chart-editor>`), which any song can have. The page behind stays as it was.
 *
 *   <song-editor></song-editor>
 *   editor.edit(song, db, { key: 'A', inSetlist: true })
 *
 * @element song-editor
 * @fires ChartEditedEvent - It was saved, or that was undone: the uuid is the version to show
 */
export class SongEditor extends LitElement {
  static override properties = {
    _asking: { state: true },
    _editing: { state: true },
    _open: { state: true },
    _isSaving: { state: true },
    _isReviewing: { state: true },
    _label: { state: true },
    _byDefault: { state: true },
    _useHere: { state: true },
    _problem: { state: true },
  }

  declare _asking: Asking | null
  declare _editing: Editing | null
  /** The line that is being changed */
  declare _open: Place | null
  declare _isReviewing: boolean
  declare _isSaving: boolean
  declare _label: string
  declare _byDefault: boolean
  /** Have the setlist it was edited from play it */
  declare _useHere: boolean
  declare _problem: string

  #question: Ref<AppModal> = createRef()
  #modal: Ref<AppModal> = createRef()
  #text: Ref<ChartEditor> = createRef()
  #line: Ref<LineChordsEditor> = createRef()
  #display: Ref<SongDisplay> = createRef()
  #drawn: { of: EditedSong; key: string; parsed: ParsedChart; bars: BarPlacements | null } | null =
    null

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      app-modal::part(body) {
        padding: min(1.5rem, 4vw);
      }

      app-modal::part(actions) {
        padding: 0.75rem min(1.5rem, 4vw);
      }

      p {
        margin: 0 0 0.75rem;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .hint {
        margin: 0 0 0.25rem;
        font-size: var(--font-ui);
        font-weight: 600;
        color: var(--text-color);
      }

      .more {
        margin: 1.5rem 0 0;
      }

      .open {
        margin: 0.25rem 0 0.75rem;
        padding: 0.75rem;
        border: 1px solid var(--focus-ring, #3498db);
        border-radius: 8px;
      }

      .buttons,
      .foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 0.5rem;
      }

      .buttons {
        margin-top: 0.75rem;
      }

      .foot {
        flex: 1;
      }

      .count {
        margin-right: auto;
        font-size: var(--font-ui-small);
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

      form p {
        margin: 0;
      }

      label {
        font-size: var(--font-ui-small);
      }

      label.choice {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }

      li {
        padding: 0.6rem 0;
        border-top: 1px solid var(--border-color, #d5dbdb);
        font-size: var(--font-ui-small);
        overflow-wrap: anywhere;
      }

      li b {
        display: block;
        font-weight: 600;
        color: var(--text-secondary);
      }

      del,
      ins {
        display: block;
      }

      del {
        color: var(--text-secondary);
      }

      ins {
        text-decoration: none;
        font-weight: 600;
      }

      .error {
        color: var(--color-danger);
      }

      fieldset {
        display: grid;
        gap: 0.75rem;
        margin: 0;
        padding: 0;
        border: none;
      }

      legend {
        padding: 0 0 0.75rem;
        font-weight: 600;
      }

      .what {
        display: flex;
        gap: 0.75rem;
        padding: 0.9rem;
        border: 1px solid var(--border-color, #d5dbdb);
        border-radius: 8px;
        line-height: 1.4;
        color: var(--text-secondary);
        cursor: pointer;
      }

      .what:has(input:checked) {
        border-color: var(--button-bg, #2477ad);
        box-shadow: 0 0 0 1px var(--button-bg, #2477ad);
      }

      .what:has(input:disabled) {
        cursor: not-allowed;
      }

      .what input {
        flex: none;
        width: 1.2rem;
        height: 1.2rem;
      }

      .what b {
        display: block;
        font-size: var(--font-ui);
        color: var(--text-color);
      }
    `,
  ]

  constructor() {
    super()
    this._asking = null
    this._editing = null
    this._open = null
    this._isReviewing = false
    this._isSaving = false
    this._label = ''
    this._byDefault = false
    this._useHere = true
    this._problem = ''
  }

  /** It is drawn once the song is */
  override async getUpdateComplete(): Promise<boolean> {
    const done = await super.getUpdateComplete()
    await this.#display.value?.updateComplete
    return done
  }

  /** Open a version of a song, to be changed. One that was made by an edit is itself changed; of any other, it is asked what for */
  async edit(song: SongRecord, db: ChordlessDB, from: EditFrom = {}): Promise<void> {
    const session = await this.#sessionOf(song, db)
    const { isEdited, isEditedSheet } = await import('../js/library/edited-chart.ts')
    const canFix = session !== null || !(await db.getScore(song.uuid))
    const asking: Asking = { song, db, session, ...from, canFix, isFix: false }
    if (isEdited(song) || isEditedSheet(song)) return this.#start(asking)
    this._asking = { ...asking, isFix: canFix }
    await this.updateComplete
    this.#question.value?.show()
  }

  async #start(asking: Asking): Promise<void> {
    const { song, db, session, isFix } = asking
    this._asking = null
    if (!session) return this.#text.value?.edit(song, db, { isFix })
    const { setlistsUsing } = await import('../js/library/song-versions.ts')
    const used = isFix ? await setlistsUsing(db, song.uuid) : 0
    const { key, inSetlist, order } = asking
    const resumed = session.count > 0
    this._editing = { song, db, session, key, inSetlist, order, isFix, used, resumed }
    this._open = null
    this._isReviewing = false
    this._label = session.inPlace ? session.label : t('chart-edit-name-default')
    this._byDefault = session.inPlace && session.isDefault
    this._useHere = true
    this._problem = ''
    await this.updateComplete
    this.#modal.value?.show()
  }

  /** The song on its lead sheet: null where it was not made from one, or its chords cannot be found there */
  async #sessionOf(song: SongRecord, db: ChordlessDB): Promise<ChordSession | null> {
    try {
      const { ChordSession } = await import('../js/library/chord-session.ts')
      return await ChordSession.open(db, song.uuid)
    } catch (error) {
      // (its text can be edited still)
      console.error('[SongEditor] Could not find the song on its lead sheet:', error)
      reportError(error, { 'chordless.error.where': 'song-editor.open' })
      return null
    }
  }

  /** Its text instead, which can have any words */
  async #editText({ song, db }: Editing): Promise<void> {
    this._editing = null
    await this.#text.value?.edit(song, db)
  }

  /** The key it is shown in */
  #keyOf({ key, session }: Editing): string {
    return key || session.key
  }

  /** A chord of the sheet in that key */
  #chordIn(editing: Editing, chord: string): string {
    const key = this.#keyOf(editing)
    const semitones = getKeyOffset(editing.session.key, key)
    return semitones ? transposeChordBySemitones(chord, semitones, key).chord : chord
  }

  #shownIn(editing: Editing, line: LineChords): LineChords {
    const inKey = (units: LineChords['units']) =>
      units.map(unit =>
        unit.map(piece => ({ ...piece, chord: piece.chord && this.#chordIn(editing, piece.chord) }))
      )
    return { ...line, units: inKey(line.units), places: inKey(line.places) }
  }

  /** Take what was typed for the line that is open, and close it; whether it could be */
  #closeLine(): boolean {
    const { session } = this._editing as Editing
    const changes = this.#line.value ? this.#line.value.take() : { chords: [], words: [] }
    if (!changes) return false
    const key = this.#keyOf(this._editing as Editing)
    const frame = { key, capo: 0, nashville: false, nashvilleMinor: DEFAULT_NASHVILLE_MINOR }
    for (const { at, to } of changes.chords)
      session.set(at, to && asWritten(to, frame, getKeyOffset(key, session.key)))
    for (const change of changes.words) session.setWords(change)
    this._open = null
    return true
  }

  async #openLine(place: Place): Promise<void> {
    if (!this.#closeLine()) return
    this._open = place
    await this.updateComplete
    await this.#line.value?.edit()
  }

  /** Close the line, and be on it again */
  async #leaveLine(): Promise<void> {
    const { section, from } = this._open as Place
    this._open = null
    await this.updateComplete
    this.#display.value?.focusLine(section, from)
  }

  #done(): void {
    const open = this._open
    if (!this.#closeLine()) return
    this._open = open
    void this.#leaveLine()
  }

  #undo({ session }: Editing): void {
    this._open = null
    session.undo()
    this.requestUpdate()
  }

  #startAgain(editing: Editing): void {
    editing.session.clear()
    this._open = null
    this._editing = { ...editing, resumed: false }
  }

  #review(): void {
    // (a line that was opened and left as it was is no change)
    if (this.#closeLine()) this._isReviewing = (this._editing as Editing).session.count > 0
  }

  /** Closed, however it was: changes that are not saved are not lost by a stray Escape */
  #closed(event: ModalCloseEvent): void {
    // (it can be in another dialog, which is not the one that closed)
    event.stopPropagation()
    const isChanged = this._editing?.session.count
    this._editing = null
    if (isChanged) toast(t('toast-chart-not-saved'))
  }

  /** (nothing is left to save: closing it has nothing to say) */
  #saved(session: ChordSession): void {
    session.clear()
    this.#modal.value?.close()
  }

  async #save(event: Event, editing: Editing): Promise<void> {
    event.preventDefault()
    if (this._isSaving) return
    const { session, db, inSetlist, isFix } = editing
    this._isSaving = true
    this._problem = ''
    try {
      if (isFix) {
        const saved = await session.fix()
        this.#saved(session)
        const said = t('toast-song-fixed', { title: editing.song.title })
        tellEdited(this, saved, { from: session.uuid, label: '', defaultIn: null, said })
        return
      }
      const { getSignedInUser } = await import('../js/spaces/people.ts')
      const label = this._label.trim() || t('chart-edit-name-default')
      const byDefault = this._byDefault
      const by = (await getSignedInUser())?.name
      const saved = await session.save({ label, byDefault, by })
      this.#saved(session)
      tellEdited(this, saved, {
        from: inSetlist && !this._useHere ? null : session.uuid,
        label,
        defaultIn: byDefault ? db : null,
      })
    } catch (error) {
      console.error('[SongEditor] Could not save the song:', error)
      this._problem = t('chart-edit-failed', { reason: errorMessage(error) })
    } finally {
      this._isSaving = false
    }
  }

  /** The song as the page draws it: in the key it is shown in, with the bars of its sheet. Worked out once for each change */
  #draw(editing: Editing): { parsed: ParsedChart; bars: BarPlacements | null } {
    const { session } = editing
    const [of, key] = [session.shown, this.#keyOf(editing)]
    if (this.#drawn?.of !== of || this.#drawn.key !== key) {
      const parsed = structuredClone(of.parsed)
      transposeSong(parsed, session.key, key)
      parsed.metadata.key = key
      const bars = barPlacements({ melody: of.score, key: session.key }, parsed)
      this.#drawn = { of, key, parsed, bars }
    }
    return this.#drawn
  }

  /** The lines that are not as they were, by their section */
  #changedLines({ session }: Editing): Map<number, Set<number>> {
    // (a space can be on either side of a chord)
    const bare = (text: string) => text.replace(/\s/g, '')
    const changed = new Set(session.lines.map(({ section, to }) => `${section} ${bare(to)}`))
    return new Map(
      session.shown.sections.map(({ label, lines }, section) => [
        section,
        new Set(
          [...lines.keys()].filter(i =>
            changed.has(`${label} ${bare(textOf(lines[i] as LineChords))}`)
          )
        ),
      ])
    )
  }

  /** What is open: a line, or those of a grid of bars as one */
  #lineAt({ session }: Editing, { section, from, to }: Place): LineChords {
    const shown = session.shown.sections[section] as EditedSong['sections'][number]
    const lines = shown.lines.slice(from, to)
    return {
      units: lines.flatMap(({ units }) => units),
      places: lines.flatMap(({ places }) => places),
      words: lines.flatMap(({ words }) => words),
    }
  }

  #openedLine(editing: Editing, line: LineChords) {
    return html`<div class="open" slot="open">
      <line-chords
        ${ref(this.#line)}
        .line=${this.#shownIn(editing, line)}
        .sungIn=${(at: Parameters<ChordSession['sungIn']>[0]) => editing.session.sungIn(at)}
        @keydown=${(event: KeyboardEvent) => {
          // (Enter in a box, not on a chord: the words are one line)
          if (event.key !== 'Enter' || event.composedPath()[0] instanceof HTMLButtonElement) return
          event.preventDefault()
          this.#done()
        }}
      ></line-chords>
      <div class="buttons">
        <button class="btn leave" type="button" @click=${() => this.#leaveLine()}>${t('action-cancel')}</button>
        <button class="btn primary done" type="button" @click=${() => this.#done()}>${t('action-done')}</button>
      </div>
    </div>`
  }

  #song(editing: Editing) {
    const { session, resumed } = editing
    const { parsed, bars } = this.#draw(editing)
    const open = this._open
    return html`
      <p class="hint">${t('song-editor-hint')}</p>
      <p class="key">${t('song-editor-key', { key: this.#keyOf(editing) })}</p>
      ${
        resumed && session.count
          ? html`<p class="resumed">
              ${t('chart-edit-resumed')}
              <button class="btn again" type="button" @click=${() => this.#startAgain(editing)}>${t('chart-edit-start-again')}</button>
            </p>`
          : nothing
      }
      <song-display
        ${ref(this.#display)}
        .parsed=${parsed}
        .bars=${bars}
        .order=${editing.order ?? null}
        .annotatable=${false}
        .tuning=${0}
        .pitch=${'concert'}
        .choosing=${{ changed: this.#changedLines(editing), open }}
        @song-section:line-chosen=${({ sectionIndex, from, to }: LineChosenEvent) =>
          this.#openLine({ section: sectionIndex, from, to })}
      >${open ? this.#openedLine(editing, this.#lineAt(editing, open)) : nothing}</song-display>
      <p class="more">
        ${t('song-editor-more')}
        <button class="btn as-text" type="button" @click=${() => this.#editText(editing)}>${t('song-editor-as-text')}</button>
      </p>
    `
  }

  #changed(editing: Editing, { section, from, to }: ChangedLine) {
    const inKey = (text: string) =>
      text.replace(/\[([^\]]*)\]/g, (_, chord: string) => `[${this.#chordIn(editing, chord)}]`)
    return html`<li><b>${section}</b><del>${inKey(from)}</del>${to ? html`<ins>${inKey(to)}</ins>` : nothing}</li>`
  }

  #form(editing: Editing) {
    const { session, inSetlist, isFix, used } = editing
    const { inPlace, isDefault } = session
    const problem = this._problem
      ? html`<p class="error" role="alert">${this._problem}</p>`
      : nothing
    const changes = html`<ul aria-label=${t('song-editor-changes')}>${session.lines.map(line => this.#changed(editing, line))}</ul>`
    if (isFix)
      return html`<form id="save" @submit=${(event: Event) => this.#save(event, editing)}>
        <p>${t('song-editor-fix-saves')} ${used ? t('song-editor-fix-setlists', { count: used }) : nothing} ${t('song-editor-fix-back')}</p>
        ${problem} ${changes}
      </form>`
    const check = (is: boolean, change: (is: boolean) => void, text: string, name: string) =>
      html`<label class="choice ${name}">
        <input type="checkbox" .checked=${is} @change=${(event: Event) => change((event.target as HTMLInputElement).checked)} />
        ${text}
      </label>`
    return html`<form id="save" @submit=${(event: Event) => this.#save(event, editing)}>
      <p>${t(inPlace ? 'chart-edit-saves-here' : 'chart-edit-saves-new')} ${t('song-editor-everywhere')}</p>
      <label class="name">
        ${t('versions-name')}
        <input class="field" type="text" .value=${this._label} @input=${(event: Event) => {
          this._label = (event.target as HTMLInputElement).value
        }} />
      </label>
      ${
        inSetlist && !inPlace
          ? check(this._useHere, is => (this._useHere = is), t('song-editor-use-here'), 'use-here')
          : nothing
      }
      ${
        inPlace && isDefault
          ? nothing
          : check(this._byDefault, is => (this._byDefault = is), t('chart-edit-default'), 'default')
      }
      ${problem} ${changes}
    </form>`
  }

  #foot(editing: Editing) {
    const { session, isFix } = editing
    if (this._isReviewing)
      return html`
        <button class="btn back" type="button" @click=${() => {
          this._isReviewing = false
        }}>${t('action-back')}</button>
        <button class="btn primary save" type="submit" form="save" ?disabled=${this._isSaving}>
          ${t(isFix ? 'song-editor-fix-save' : session.inPlace ? 'action-save' : 'chart-edit-save-new')}
        </button>`
    const { count } = session
    return html`
      <span class="count" role="status">${count ? t('song-editor-count', { count }) : ''}</span>
      <button class="btn undo" type="button" ?disabled=${!count} @click=${() => this.#undo(editing)}>${t('action-undo')}</button>
      <button class="btn primary next" type="button" ?disabled=${!count && !this._open} @click=${() => this.#review()}>${t('action-next')}</button>`
  }

  #heading({ song: { title }, session, isFix }: Editing): string {
    if (isFix) return t('song-editor-fixing', { title })
    return session.inPlace
      ? t('chart-edit-heading', { title })
      : t('song-editor-new-version', { title })
  }

  #ask(asking: Asking) {
    const choice = (isFix: boolean, name: string, words: string) => html`<label class="what">
      <input
        type="radio"
        name="what"
        .checked=${asking.isFix === isFix}
        ?disabled=${isFix && !asking.canFix}
        @change=${() => {
          this._asking = { ...asking, isFix }
        }}
      />
      <span><b>${name}</b> ${words}</span>
    </label>`
    return html`<app-modal
      ${ref(this.#question)}
      heading=${t('chart-edit-heading', { title: asking.song.title })}
      @app-modal:close=${(event: ModalCloseEvent) => {
        event.stopPropagation()
        this._asking = null
      }}
    >
      <fieldset>
        <legend>${t('song-editor-what')}</legend>
        ${choice(true, t('song-editor-fix'), t(asking.canFix ? 'song-editor-fix-is' : 'song-editor-fix-cannot'))}
        ${choice(false, t('song-editor-version'), t('song-editor-version-is'))}
      </fieldset>
      <div class="foot" slot="actions">
        <button class="btn" type="button" @click=${() => this.#question.value?.close()}>${t('action-cancel')}</button>
        <button class="btn primary go" type="button" @click=${() => this.#start(asking)}>${t('action-next')}</button>
      </div>
    </app-modal>`
  }

  override render() {
    const editing = this._editing
    return html`
      <chart-editor ${ref(this.#text)}></chart-editor>
      ${this._asking ? this.#ask(this._asking) : nothing}
      ${
        editing
          ? html`<app-modal
              ${ref(this.#modal)}
              size="fullscreen"
              heading=${this.#heading(editing)}
              @app-modal:close=${(event: ModalCloseEvent) => this.#closed(event)}
            >
              ${this._isReviewing ? this.#form(editing) : this.#song(editing)}
              <div class="foot" slot="actions">${this.#foot(editing)}</div>
            </app-modal>`
          : nothing
      }
    `
  }
}

/** A line as the chart writes it (`ChangedLine`) */
const textOf = ({ units }: LineChords): string =>
  units
    .flat()
    .map(({ chord, lyrics }) => (chord ? `[${chord}]${lyrics}` : lyrics))
    .join('')

customElements.define('song-editor', SongEditor)

declare global {
  interface HTMLElementTagNameMap {
    'song-editor': SongEditor
  }
}
