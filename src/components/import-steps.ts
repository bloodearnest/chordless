import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { rangeOfChart } from '../js/chart-range.ts'
import type { Setlist, Space } from '../js/data-types.ts'
import { type ChordlessDB, openSpace } from '../js/db.ts'
import { importTargetOf } from '../js/default-space.ts'
import { keyOfChart } from '../js/library-repair.ts'
import { goTo } from '../js/navigation.ts'
import { getSignedInUser } from '../js/people.ts'
import { type ImportPreview, previewImport } from '../js/preview-import.ts'
import { sendSaved } from '../js/save-ready.ts'
import {
  addToSetlist,
  asksKnown,
  type ImportChoices,
  isSameSong,
  noteLicenceOf,
  nothingAsked,
  saveWaiting,
  type VersionName,
} from '../js/save-waiting.ts'
import { songImports, type WaitingImport } from '../js/song-imports.ts'
import { describeOrigin } from '../js/song-source.ts'
import { type ShownStructure, songStructures, stepsOf } from '../js/song-structures.ts'
import { ensureDefaultSpace, isOneOfMine, listSpaces } from '../js/space.ts'
import { keepOnServer } from '../js/stage-pdf.ts'
import { startingKey } from '../js/starting-key.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { getAvailableKeys } from '../js/transpose.ts'
import { formatSetlistDate, toLocalDateString } from '../js/utils/date-utils.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import { needOf } from '../js/waiting-song.ts'
import { renderImportTarget } from './import-target.ts'
import type { KeyChangeEvent } from './key-selector.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'
import type { StructureEditorChangeEvent, StructureEditorSaveEvent } from './structure-editor.ts'
import './chart-diff.ts'
import './key-selector.ts'
import type { NewSetlistDialog, NewSetlistEvent } from './new-setlist-dialog.ts'
import './new-setlist-dialog.ts'
import './score-view.ts'
import './song-display.ts'
import './status-message.ts'
import './structure-columns.ts'
import './structure-editor.ts'

/** A step: what to do with a song the library has, how the song looks, the order it is sung in, and where it goes */
type Step = 'known' | 'song' | 'structure' | 'save'

/** What to do with a song the library has with another chart */
type Known = 'both' | 'update' | 'skip'

/** What the song is looked at as */
type Tab = 'sheet' | 'music' | 'chart'

const LIST = '/import-song'

/** In place of a setlist's id: one that is made for the song */
const NEW = 'new'

/**
 * The steps of importing a song that waits (docs/IMPORT_WIZARD.md, "The steps"): what to do if the library has it, whether it looks right,
 * whether it is sung in the right order, and where to save it. Only those that apply are shown, and nothing is saved until the last.
 *
 * Usage:
 *   <import-steps import-id="01…"></import-steps>
 */
export class ImportSteps extends LitElement {
  static override properties = {
    importId: { attribute: 'import-id' },
    _preview: { state: true },
    _failed: { state: true },
    _spaces: { state: true },
    _spaceId: { state: true },
    _setlists: { state: true },
    _step: { state: true },
    _tab: { state: true },
    _known: { state: true },
    _newIsDefault: { state: true },
    _byDefault: { state: true },
    _structure: { state: true },
    _editing: { state: true },
    _setlistId: { state: true },
    _key: { state: true },
    _saving: { state: true },
  }

  declare importId: string
  declare _preview: ImportPreview | null
  /** Why the song cannot be shown */
  declare _failed: string
  declare _spaces: Space[]
  declare _spaceId: string
  declare _setlists: Setlist[]
  declare _step: number
  declare _tab: Tab
  declare _known: Known | null
  /** Of two that are both kept, whether the one that has come is the default */
  declare _newIsDefault: boolean
  /** Which of the song's own two versions is the default, where they differ */
  declare _byDefault: VersionName
  /** The order the person set or confirmed: the parts of the default version's form */
  declare _structure: string[] | null
  declare _editing: boolean
  /** The setlist it is added to, 'new' for one that is made for it, or '' for the library alone */
  declare _setlistId: string
  declare _key: string | null
  declare _saving: boolean

  /** The Worker's calls, and what sends the song to the server (a test gives its own) */
  api: Pick<typeof songImports, 'get' | 'remove'> = songImports
  keep = keepOnServer

  #whole: (WaitingImport & { chordpro: string }) | null = null
  #db: ChordlessDB | null = null

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-height: 0;
        color: var(--text-color);
      }

      .body {
        flex: 1;
        min-height: 0;
        overflow-x: hidden;
        overflow-y: auto;
        padding: 1rem;
        overflow-wrap: anywhere;
      }

      .body > * {
        max-width: 700px;
        margin-inline: auto;
      }

      .steps {
        display: flex;
        gap: 0.3rem;
        margin-bottom: 1rem;
      }

      .steps i {
        flex: 1;
        height: 4px;
        border-radius: 2px;
        background: var(--tint-border);
      }

      .steps i.on {
        background: var(--button-bg, #2477ad);
      }

      h2 {
        margin: 0 0 0.25rem;
        font-size: var(--font-ui);
      }

      p {
        margin: 0 0 0.75rem;
      }

      .quiet {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .note {
        padding: 0.6rem 0.8rem;
        border-left: 4px solid var(--color-warning, #f39c12);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-warning, #f39c12) 12%, transparent);
        font-size: var(--font-ui-small);
      }

      fieldset {
        margin: 0 0 1rem;
        padding: 0;
        border: none;
      }

      legend {
        margin-bottom: 0.4rem;
        padding: 0;
        font-weight: 600;
      }

      .pick {
        display: flex;
        gap: 0.6rem;
        align-items: flex-start;
        margin-bottom: 0.5rem;
        padding: 0.7rem 0.8rem;
        border: 1px solid var(--border-color);
        border-radius: 6px;
        cursor: pointer;
      }

      .pick:has(> input:checked) {
        border-color: var(--color-info);
        background: color-mix(in srgb, var(--color-info) 12%, transparent);
      }

      .pick:focus-within {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: 1px;
      }

      .pick input {
        margin-top: 0.3rem;
      }

      .pick > span {
        flex: 1;
        min-width: 0;
      }

      .pick strong {
        display: block;
      }

      .side-by-side {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
        gap: 0.5rem;
      }

      [role='tablist'] {
        display: flex;
        margin-bottom: 0.75rem;
        border-bottom: 2px solid var(--border-light, #ccc);
      }

      [role='tab'] {
        flex: 1;
        min-width: 0;
        padding: 0.6rem 0.25rem;
        border: none;
        border-bottom: 3px solid transparent;
        margin-bottom: -2px;
        background: none;
        color: var(--text-secondary);
        font: inherit;
        font-size: var(--font-ui-small);
        font-weight: 600;
        cursor: pointer;
      }

      [role='tab'][aria-selected='true'] {
        border-bottom-color: var(--button-bg, #2477ad);
        color: var(--text-color);
      }

      [role='tab']:focus-visible {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: -2px;
      }

      .space-picker {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
        margin-bottom: 1rem;
        font-size: var(--font-ui-small);
      }

      .space-picker select {
        flex: 1;
        min-width: 0;
      }

      label.for {
        display: block;
        margin-bottom: 0.25rem;
      }

      /* (the picker of keys is made for the navy header: here it takes the page's colours) */
      .setlist-key {
        --header-text: var(--text-color, #1a1a1a);
        --header-bg: var(--bg-tertiary, #ecf0f1);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.25rem 0.5rem;
        margin-top: 1rem;
      }

      footer {
        display: flex;
        gap: 0.75rem;
        padding: 0.75rem 1rem;
        padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
        border-top: 1px solid var(--tint-border);
        background: var(--bg-color);
      }

      footer .btn {
        flex: 1;
        min-width: 0;
        padding-inline: 0.5rem;
      }

      .skip {
        display: block;
        margin: 1.25rem auto 0;
        padding: 0.5rem;
        border: none;
        background: none;
        color: var(--color-primary, #2477ad);
        font: inherit;
        font-size: var(--font-ui-small);
        text-decoration: underline;
        cursor: pointer;
      }

      a {
        color: var(--color-primary, #2477ad);
      }

      a.btn {
        color: inherit;
        text-decoration: none;
      }
    `,
  ]

  constructor() {
    super()
    this.importId = ''
    this._preview = null
    this._failed = ''
    this._spaces = []
    this._spaceId = ''
    this._setlists = []
    this._saving = false
    this.#start()
  }

  /** Everything the person chose, as it is before they have */
  #start(): void {
    this._step = 0
    this._tab = 'sheet'
    this._known = null
    this._newIsDefault = false
    this._byDefault = 'sheet'
    this._structure = null
    this._editing = false
    this._setlistId = ''
    this._key = null
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('importId') && this.importId) void this.#open(this.importId)
  }

  async #open(id: string): Promise<void> {
    this._preview = null
    this._failed = ''
    try {
      const whole = await this.api.get(id)
      if (!whole.chordpro || needOf(whole.import)) {
        this._failed = t('check-not-ready')
        return
      }
      this.#whole = { ...whole, chordpro: whole.chordpro }
      this._spaces = (await listSpaces()).filter(isOneOfMine)
      /* v8 ignore next -- a device that is signed in has its Personal space */
      await this.#preview((importTargetOf(this._spaces) ?? (await ensureDefaultSpace())).id)
    } catch (error) {
      console.error('[Import] Could not open a waiting song:', error)
      this._failed = failedWith(
        error,
        t('check-failed', { reason: errorMessage(error) }),
        t('check-failed-plain')
      )
    }
  }

  /** Work out what the song will be in a space, and start from the first step */
  async #preview(spaceId: string): Promise<void> {
    this._spaceId = spaceId
    const db = await openSpace(spaceId)
    const preview = await previewImport(this.#whole as WaitingImport & { chordpro: string }, db)
    this.#db = db
    this.#start()
    const setlists = await db.getAllSetlists()
    this._setlists = setlists.sort((a, b) => b.date.localeCompare(a.date))
    // (a chart of somebody's own is what the song is, though it has a lead sheet: docs/SONG_VERSIONS.md, "Import")
    this._byDefault = preview.sheet && this.#whole?.import.songSelect ? 'sheet' : 'chart'
    this._tab = this._byDefault
    this._known = preview.read.existing?.comparison.verdict === 'different-chords' ? 'both' : null
    this._preview = preview
  }

  /** Whether the library has the song with this very chart: there is nothing to look at */
  get #isSame(): boolean {
    return isSameSong(this._preview as ImportPreview)
  }

  get #asksKnown(): boolean {
    return asksKnown(this._preview as ImportPreview)
  }

  get #steps(): Step[] {
    if (this.#isSame) return ['save']
    if (this._known === 'skip') return ['known']
    return [
      ...(this.#asksKnown ? (['known'] as const) : []),
      'song',
      ...(this.#structure ? (['structure'] as const) : []),
      'save',
    ]
  }

  /** The version that will be the default of the two, which is the one the order is of */
  get #main(): VersionName {
    const { sheet, differ } = this._preview as ImportPreview
    if (!sheet) return 'chart'
    return differ ? this._byDefault : this.#whole?.import.songSelect ? 'sheet' : 'chart'
  }

  /** The order the song is sung in, as it was worked out for that version */
  get #structure(): ShownStructure | undefined {
    const { form } = (this._preview as ImportPreview)[this.#main] as ImportPreview['chart']
    return songStructures(form)?.structures.find(({ isDefault, runs }) => isDefault && runs.length)
  }

  #next(): void {
    this._step = Math.min(this._step + 1, this.#steps.length - 1)
    this.#toTop()
  }

  #back(): void {
    this._step--
    this._editing = false
    this.#toTop()
  }

  #toTop(): void {
    this.renderRoot.querySelector('.body')?.scrollTo(0, 0)
  }

  // ---- saving ----

  /** Save was pressed: a new setlist is asked about first */
  #pressSave(): void {
    if (this._setlistId !== NEW) void this.#save()
    else void this.renderRoot.querySelector<NewSetlistDialog>('new-setlist-dialog')?.open()
  }

  async #save(made?: Setlist): Promise<void> {
    const preview = this._preview as ImportPreview
    const db = this.#db as ChordlessDB
    this._saving = true
    try {
      const user = await getSignedInUser()
      await noteLicenceOf(preview, this._spaceId)
      const { song, pdfOf } = await saveWaiting(db, preview, this.#choices(), user?.name)
      const setlistId = made?.id ?? this._setlistId
      // (tried again after a failure, it may be there already)
      if (made && !(await db.getSetlist(made.id))) await db.addSetlist(made)
      if (setlistId) await addToSetlist(db, setlistId, song, this.#setlistKey)
      // (it is on this device now. The page waits for the server too, or closing it would leave the PDF behind and the song on the list; if
      // that fails it says so, and goes on)
      await this.#send(pdfOf.uuid)
      goTo(setlistId ? `/setlist/${setlistId}` : `/songs/${song.uuid}`)
    } catch (error) {
      console.error('[Import] Could not save a waiting song:', error)
      toast(t('toast-import-save-failed', { title: preview.read.title }), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this.#save(made) },
      })
    } finally {
      this._saving = false
    }
  }

  #choices(): ImportChoices {
    const preview = this._preview as ImportPreview
    const none = nothingAsked(preview)
    const kept = this._newIsDefault ? 'as-original' : 'as-variant'
    return {
      known: this._known === 'both' && this.#asksKnown ? kept : none.known,
      byDefault: preview.differ ? this._byDefault : null,
      structure: this._structure && { of: this.#main, steps: this._structure },
    }
  }

  /** Have the song, and its lead sheet's PDF, reach the server, and take it off the list. Until then it goes on waiting there: nothing is lost */
  async #send(pdfOf: string): Promise<void> {
    const { id } = (this.#whole as WaitingImport).import
    const saved = [{ id, pdfOf: this._preview?.sheet ? pdfOf : null }]
    try {
      await sendSaved(this._spaceId, saved, this.api.remove, this.keep)
    } catch (error) {
      console.error('[Import] Could not save the import to the server:', error)
      toast(t('import-not-on-server'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this.#send(pdfOf) },
      })
    }
  }

  /** The person does not want it: it is taken off the list */
  async #discard(): Promise<void> {
    this._saving = true
    try {
      await this.api.remove(this.importId)
      goTo(LIST)
    } catch (error) {
      console.error('[Import] Could not remove a waiting song:', error)
      toast(
        t('toast-queue-remove-failed', { title: (this._preview as ImportPreview).read.title }),
        {
          kind: 'error',
          details: errorMessage(error),
          action: { label: t('action-try-again'), run: () => void this.#discard() },
        }
      )
    } finally {
      this._saving = false
    }
  }

  // ---- what is shown ----

  override render() {
    if (this._failed)
      return html`<div class="body">
        <status-message state="error" message=${this._failed}>
          <a class="btn" href=${LIST}>${t('check-to-list')}</a>
        </status-message>
      </div>`
    if (!this._preview)
      return html`<div class="body">
        <status-message state="loading" message=${t('check-loading')}></status-message>
      </div>`
    const steps = this.#steps
    const step = steps[Math.min(this._step, steps.length - 1)] as Step
    const at = steps.indexOf(step)
    return html`
      <div class="body" data-step=${step}>
        ${
          steps.length > 1
            ? html`<div class="steps" role="img" aria-label=${t('check-step', { n: at + 1, total: steps.length })}>
                ${steps.map((_, i) => html`<i class=${i <= at ? 'on' : ''}></i>`)}
              </div>`
            : nothing
        }
        ${{
          known: () => this.#renderKnown(),
          song: () => this.#renderSong(),
          structure: () => this.#renderStructure(),
          save: () => this.#renderSave(),
        }[step]()}
        ${
          (step === 'song' || step === 'structure') && !this._editing
            ? html`<button class="skip" @click=${() => (this._step = steps.length - 1)}>
                ${t('check-skip')}
              </button>`
            : nothing
        }
      </div>
      ${this._editing ? nothing : this.#renderFooter(step, at)}
    `
  }

  #renderFooter(step: Step, at: number) {
    const back =
      at === 0
        ? html`<a class="btn back" href=${LIST}>${t('check-to-list')}</a>`
        : html`<button class="btn back" @click=${this.#back}>${t('check-back')}</button>`
    const forward = {
      known: () =>
        this._known === 'skip'
          ? html`<button class="btn danger next" ?disabled=${this._saving} @click=${this.#discard}>${t('check-discard')}</button>`
          : html`<button class="btn primary next" ?disabled=${!this._known} @click=${this.#next}>${t('check-next')}</button>`,
      song: () =>
        html`<button class="btn primary next" @click=${this.#next}>${t('check-right')}</button>`,
      structure: () =>
        html`<button class="btn primary next" ?disabled=${this._structure?.length === 0} @click=${this.#confirmStructure}>${t('check-right')}</button>`,
      save: () =>
        html`<button class="btn primary next" ?disabled=${this._saving} @click=${this.#pressSave}>
          ${this._saving ? t('check-saving') : this._setlistId ? t('check-save-add') : t('check-save')}
        </button>`,
    }[step]
    return html`<footer>${back}${forward()}</footer>`
  }

  // -- a song the library has --

  #renderKnown() {
    const { existing, chordproText, title, origin } = (this._preview as ImportPreview).read
    const { text, chart, comparison } = existing as NonNullable<typeof existing>
    const pick = (value: Known, name: string, help: string, more: unknown = nothing) =>
      html`<label class="pick">
        <input
          type="radio"
          name="known"
          value=${value}
          .checked=${this._known === value}
          @change=${() => (this._known = value)}
        />
        <span><strong>${name}</strong><span class="quiet">${help}</span>${more}</span>
      </label>`
    return html`
      <h2>${t('check-known', { title })}</h2>
      <p class="quiet">
        ${
          comparison.verdict === 'different-chords'
            ? t('import-verdict-different-chords')
            : comparison.verdict === 'different-words'
              ? t('import-verdict-different-words')
              : t('import-verdict-same-chart')
        }
        ${describeOrigin(chart)}
      </p>
      <fieldset>
        <legend>${t('import-pick-legend')}</legend>
        ${pick(
          'both',
          t('check-known-both'),
          t('check-known-both-help'),
          this._known === 'both'
            ? html`<select
                class="field which"
                aria-label=${t('check-default')}
                @change=${(event: Event) => (this._newIsDefault = (event.target as HTMLSelectElement).value === 'new')}
              >
                <option value="mine" ?selected=${!this._newIsDefault}>${t('check-known-mine')}</option>
                <option value="new" ?selected=${this._newIsDefault}>${t('check-known-new')}</option>
              </select>`
            : nothing
        )}
        ${pick('update', t('check-known-replace'), t('check-known-replace-help'))}
        ${pick('skip', t('import-pick-skip'), t('import-pick-skip-help'))}
      </fieldset>
      <chart-diff
        .charts=${[text, chordproText]}
        .keys=${comparison.keys}
        .labels=${[
          { heading: t('import-chart-library'), detail: describeOrigin(chart) },
          {
            heading: t('import-chart-importing'),
            detail: describeOrigin({ importSource: origin, importDate: new Date().toISOString() }),
          },
        ]}
      ></chart-diff>
    `
  }

  // -- the song --

  #renderSong() {
    const { chart, sheet, differ, differing, read } = this._preview as ImportPreview
    const names: Record<Tab, string> = {
      sheet: t('check-tab-sheet'),
      music: t('check-tab-music'),
      chart: t('check-tab-chart'),
    }
    const tabs: Tab[] = sheet ? ['sheet', 'music', 'chart'] : ['chart']
    return html`
      <h2>${t('check-song', { title: read.title })}</h2>
      ${this.#renderNoKey()}
      ${
        differ
          ? html`<p class="note">${t('check-differ', { sections: new Intl.ListFormat('en').format(differing) })}</p>
              ${this.#renderDefault()}`
          : nothing
      }
      ${
        tabs.length > 1
          ? html`<div role="tablist" aria-label=${t('check-tabs')} @keydown=${(event: KeyboardEvent) => this.#onTabKey(event, tabs)}>
              ${tabs.map(
                tab => html`<button
                  role="tab"
                  id="tab-${tab}"
                  aria-selected=${this._tab === tab}
                  aria-controls="panel"
                  tabindex=${this._tab === tab ? 0 : -1}
                  @click=${() => (this._tab = tab)}
                >
                  ${names[tab]}
                </button>`
              )}
            </div>`
          : nothing
      }
      <div id="panel" role=${tabs.length > 1 ? 'tabpanel' : nothing} aria-label=${names[this._tab]}>
        ${
          this._tab === 'music' && sheet
            ? html`<score-view .melody=${sheet.score} melody-key=${sheet.key} song-key=${sheet.key}></score-view>`
            : html`<song-display .parsed=${(this._tab === 'sheet' && sheet ? sheet : chart).parsed} .editable=${false}></song-display>`
        }
      </div>
    `
  }

  /** A chart that does not say its key cannot be moved to another, and one written in numbers has no chords to show: it is asked for here */
  #renderNoKey() {
    if (keyOfChart((this._preview as ImportPreview).read.chordproText)) return nothing
    return html`<p class="note">
      <label class="for" for="no-key">${t('check-no-key')}</label>
      <select id="no-key" class="field" @change=${(event: Event) => this.#setKey((event.target as HTMLSelectElement).value)}>
        <option value="">${t('check-no-key-choose')}</option>
        ${[...getAvailableKeys('C'), ...getAvailableKeys('Am')].map(key => html`<option value=${key}>${key}</option>`)}
      </select>
    </p>`
  }

  async #setKey(key: string): Promise<void> {
    if (!key) return
    const whole = this.#whole as WaitingImport & { chordpro: string }
    this.#whole = { ...whole, chordpro: `{key: ${key}}\n${whole.chordpro}` }
    await this.#preview(this._spaceId)
  }

  /** The two say different things: which is the default */
  #renderDefault() {
    const pick = (value: VersionName, name: string) =>
      html`<label class="pick">
        <input
          type="radio"
          name="default"
          value=${value}
          .checked=${this._byDefault === value}
          @change=${() => {
            this._byDefault = value
            this._tab = value
            // (the order checked was the other version's)
            this._structure = null
          }}
        />
        <span><strong>${name}</strong></span>
      </label>`
    return html`<fieldset>
      <legend>${t('check-default')}</legend>
      <div class="side-by-side">
        ${pick('sheet', t('check-tab-sheet'))} ${pick('chart', t('check-tab-chart'))}
      </div>
      <span class="quiet">${t('check-default-help')}</span>
    </fieldset>`
  }

  #onTabKey(event: KeyboardEvent, tabs: Tab[]): void {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!by) return
    event.preventDefault()
    this._tab = tabs[(tabs.indexOf(this._tab) + by + tabs.length) % tabs.length] as Tab
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(`#tab-${this._tab}`)?.focus()
    )
  }

  // -- the order it is sung in --

  /** The order as it is now: the one the person set, or as it was worked out */
  get #shown(): ShownStructure {
    const structure = this.#structure as ShownStructure
    if (!this._structure) return structure
    const { form } = (this._preview as ImportPreview)[this.#main] as ImportPreview['chart']
    const edited = { ...form.structures, edited: { steps: this._structure } }
    const shown = songStructures({ ...form, structures: edited })
    return shown?.structures.find(({ name }) => name === 'edited') as ShownStructure
  }

  /** Whether the order was worked out from a chart, which does not say it: there is no lead sheet to read it from */
  get #isGuess(): boolean {
    return this.#structure?.name === 'chart'
  }

  /** The order is right. One guessed from a chart is kept as checked, which is what lists it beside the song in a setlist */
  #confirmStructure(): void {
    if (this.#isGuess) this._structure = stepsOf(this.#shown.runs)
    this.#next()
  }

  #renderStructure() {
    const structure = this.#shown
    if (this._editing)
      return html`
        <h2>${t('check-structure-edit')}</h2>
        <structure-editor
          .runs=${structure.runs}
          .sections=${structure.parts}
          @structure-editor:save=${(event: StructureEditorSaveEvent) => {
            this._structure = event.steps
            this._editing = false
          }}
          @structure-editor:cancel=${() => (this._editing = false)}
        ></structure-editor>
      `
    // (a guess is close, and mostly needs a section more: it is there to be put right, with nothing to press first)
    if (this.#isGuess)
      return html`
        <h2>${t('check-structure')}</h2>
        <p class="note">${t('check-structure-guess')}</p>
        <structure-editor
          bare
          .runs=${structure.runs}
          .sections=${structure.parts}
          @structure-editor:change=${(event: StructureEditorChangeEvent) => (this._structure = event.steps)}
        ></structure-editor>
      `
    return html`
      <h2>${t('check-structure')}</h2>
      <p class="quiet">${t('check-structure-help')}</p>
      <structure-columns .structures=${[{ ...structure, isDefault: false }]}></structure-columns>
      <button class="btn block edit" @click=${() => (this._editing = true)}>
        ${t('check-structure-change')}
      </button>
    `
  }

  // -- where it goes --

  get #setlistKey(): string | null {
    const own = keyOfChart((this._preview as ImportPreview).read.chordproText)
    return this._key ?? startingKey(own, this.#whole?.import.pickedKey)
  }

  #renderSave() {
    const { title, chordproText } = (this._preview as ImportPreview).read
    const own = keyOfChart(chordproText)
    const today = toLocalDateString(new Date())
    const label = (setlist: Setlist) => {
      const date = formatSetlistDate(setlist.date, 'short')
      return setlist.name ? `${date} - ${setlist.name}` : date
    }
    // (the next one to come, or the latest there is)
    const next = this._setlists.findLast(({ date }) => date >= today) ?? this._setlists[0]
    const where =
      this._setlistId && this._setlistId !== NEW ? 'setlist' : this._setlistId || 'library'
    const pick = (value: string, setlistId: string, name: string, more: unknown = nothing) =>
      html`<label class="pick">
        <input
          type="radio"
          name="where"
          value=${value}
          .checked=${where === value}
          @change=${() => (this._setlistId = setlistId)}
        />
        <span><strong>${name}</strong>${more}</span>
      </label>`
    return html`
      <h2>${this.#isSame ? t('check-same', { title }) : t('check-save-heading', { title })}</h2>
      <p class="quiet">${this.#isSame ? t('check-same-help') : own ? (this.#whole?.import.songSelect ? t('check-save-key-songselect', { key: own }) : t('check-save-key', { key: own })) : ''}</p>
      ${renderImportTarget({
        spaces: this._spaces,
        value: this._spaceId,
        disabled: this._saving,
        choose: spaceId => this.#preview(spaceId),
      })}
      <fieldset>
        <legend>${t('check-where')}</legend>
        ${pick('library', '', t('check-where-library'))}
        ${
          next
            ? pick(
                'setlist',
                next.id,
                t('check-where-setlist'),
                where === 'setlist'
                  ? html`<select
                        class="field setlist"
                        aria-label=${t('import-add-to-setlist')}
                        @change=${(event: Event) => (this._setlistId = (event.target as HTMLSelectElement).value)}
                      >
                        ${this._setlists.map(setlist => html`<option value=${setlist.id} ?selected=${setlist.id === this._setlistId}>${label(setlist)}</option>`)}
                      </select>`
                  : nothing
              )
            : nothing
        }
        ${pick(NEW, NEW, t('check-where-new'))}
      </fieldset>
      ${
        this._setlistId && own
          ? html`<div class="setlist-key"><key-selector
              label=${t('import-setlist-key')}
              edit-mode
              .value=${this.#setlistKey as string}
              .keys=${getAvailableKeys(this.#setlistKey)}
              .originalKey=${own}
              .range=${rangeOfChart(chordproText)}
              .rangeKey=${own}
              @key-selector:change=${(event: KeyChangeEvent) => (this._key = event.value)}
            ></key-selector></div>`
          : nothing
      }
      <new-setlist-dialog
        .db=${this.#db}
        .allowOtherLeader=${!this._spaces.find(({ id }) => id === this._spaceId)?.team?.churchId}
        submit-label=${t('check-create')}
        @new-setlist-dialog:create=${(event: NewSetlistEvent) => this.#save(event.setlist)}
      ></new-setlist-dialog>
    `
  }
}
customElements.define('import-steps', ImportSteps)

declare global {
  interface HTMLElementTagNameMap {
    'import-steps': ImportSteps
  }
}
