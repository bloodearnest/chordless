import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import type { ChartAnnotations } from '../js/annotations/shown.ts'
import { goTo } from '../js/app/navigation.ts'
import type { Fault } from '../js/chart/chart-audit.ts'
import { keyOfChart } from '../js/chart/chart-details.ts'
import type { ChordDifferences } from '../js/chart/chord-differences.ts'
import { ownOf } from '../js/chart/credits.ts'
import { markSections, nameStanzas } from '../js/chart/mark-sections.ts'
import { type ShownStructure, songStructures, stepsOf } from '../js/chart/song-structures.ts'
import { getAvailableKeys } from '../js/chart/transpose.ts'
import type { Space } from '../js/data-types.ts'
import { type ChordlessDB, openSpace } from '../js/db.ts'
import { sayDifferences } from '../js/import/chart-differs.ts'
import { type ImportPreview, previewImport } from '../js/import/preview-import.ts'
import type { ExistingSong } from '../js/import/read-import.ts'
import { sendSaved } from '../js/import/save-ready.ts'
import {
  addsSheet,
  asksDefault,
  asksKnown,
  type ImportChoices,
  isSameSong,
  nothingAsked,
  saveWaiting,
  suggestedFor,
  takesDefault,
  type VersionName,
} from '../js/import/save-waiting.ts'
import { savedSongsUrl } from '../js/import/saved-songs.ts'
import { songImports, type WaitingImport } from '../js/import/song-imports.ts'
import { keepOnServer } from '../js/import/stage-pdf.ts'
import { startingKey } from '../js/import/starting-key.ts'
import { isPdfChart, needOf } from '../js/import/waiting-song.ts'
import { otherNumber } from '../js/library/song-identity.ts'
import { describeOrigin } from '../js/library/song-source.ts'
import {
  numbersOf,
  type OwnDetails,
  ownDetails,
  type ReportedAs,
  versionsOf,
} from '../js/library/song-versions.ts'
import { givenName } from '../js/library/version-name.ts'
import { describeNumber } from '../js/library/version-views.ts'
import { type BarPlacements, barPlacements } from '../js/score/score-section.ts'
import { importTargetOf } from '../js/spaces/default-space.ts'
import { getSignedInUser } from '../js/spaces/people.ts'
import { ensureDefaultSpace, isOneOfMine, listSpaces } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import { renderImportTarget } from './import-target.ts'
import type { NameSectionsChangeEvent } from './name-sections.ts'
import { buttonStyles, fieldStyles, spinnerStyles } from './shared-styles.ts'
import type { StructureEditorChangeEvent, StructureEditorSaveEvent } from './structure-editor.ts'
import './chart-diff.ts'
import './name-sections.ts'
import './score-view.ts'
import './song-display.ts'
import './status-message.ts'
import './structure-columns.ts'
import './structure-editor.ts'

/** A step: what to do with a song the library has, how the song looks, the order it is sung in, and saving it */
type Step = 'sections' | 'known' | 'song' | 'structure' | 'save'

/** What to do with a song the library has with another chart */
type Known = 'both' | 'update' | 'separate' | 'skip'

/** What the song is looked at as */
type Tab = 'sheet' | 'music' | 'chart'

const LIST = '/import-song'

/**
 * The steps of importing a song that waits (docs/IMPORT_WIZARD.md, "The steps"): what to do if the library has it, whether it looks right,
 * whether it is sung in the right order, and saving it. Only those that apply are shown, and nothing is saved until the last. Then it goes on to
 * whether to add it to a setlist (saved-songs.ts).
 *
 * Usage:
 *   <import-steps import-id="01…"></import-steps>
 *   <import-steps import-id="01…" email-id="01…" space-id="…"></import-steps> for a chart that came with an emailed setlist: into
 *     the library that is for, and then back to it
 */
export class ImportSteps extends LitElement {
  static override properties = {
    importId: { attribute: 'import-id' },
    emailId: { attribute: 'email-id' },
    spaceId: { attribute: 'space-id' },
    _preview: { state: true },
    _failed: { state: true },
    _spaces: { state: true },
    _spaceId: { state: true },
    _step: { state: true },
    _tab: { state: true },
    _named: { state: true },
    _known: { state: true },
    _newIsDefault: { state: true },
    _name: { state: true },
    _reportedAs: { state: true },
    _byDefault: { state: true },
    _structure: { state: true },
    _editing: { state: true },
    _saving: { state: true },
  }

  declare importId: string
  /** The emailed setlist its chart came with, which is gone back to in place of the list */
  declare emailId: string
  /** The library that is for, to begin with */
  declare spaceId: string
  declare _preview: ImportPreview | null
  /** Why the song cannot be shown */
  declare _failed: string
  declare _spaces: Space[]
  declare _spaceId: string
  declare _step: number
  declare _tab: Tab
  /** What the person called the stanzas of a chart with no sections: null until each is called something */
  declare _named: (string | null)[] | null
  declare _known: Known | null
  /** Of two that are both kept, whether the one that has come is the default */
  declare _newIsDefault: boolean
  /** What to call the one of the two that is not the default */
  declare _name: string
  /** The CCLI number it is reported as, where it has none of its own and the song has more than one */
  declare _reportedAs: string | null
  /** Which of the song's own two versions is the default, where that is asked */
  declare _byDefault: VersionName
  /** The order the person set or confirmed: the parts of the default version's form */
  declare _structure: string[] | null
  declare _editing: boolean
  declare _saving: boolean

  /** The Worker's calls, and what sends the song to the server (a test gives its own) */
  api: Pick<typeof songImports, 'get' | 'remove'> = songImports
  keep = keepOnServer

  #whole: (WaitingImport & { chordpro: string }) | null = null
  #db: ChordlessDB | null = null
  /** The bars and the notes the lead sheet's version is drawn with, as it will be once it is saved */
  #bars: BarPlacements | null = null
  /** The CCLI numbers a chart with none of its own can be reported as */
  #numbers: ReportedAs[] = []

  static override styles = [
    buttonStyles,
    fieldStyles,
    spinnerStyles,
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

      .have {
        padding: 0.6rem 0.8rem;
        border-left: 4px solid var(--color-info, #2980b9);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-info, #2980b9) 10%, transparent);
        font-size: var(--font-ui-small);
      }

      .note {
        padding: 0.6rem 0.8rem;
        border-left: 4px solid var(--color-warning, #f39c12);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-warning, #f39c12) 12%, transparent);
        font-size: var(--font-ui-small);
      }

      .note ul {
        margin: 0.3rem 0 0;
        padding-left: 1.2rem;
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

      footer {
        display: flex;
        gap: 0.75rem;
        padding: 0.75rem 1rem;
        padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
        border-top: 1px solid var(--tint-border);
        background: var(--bg-color);
      }

      .report {
        display: block;
        margin-top: 0.5rem;
        font-size: var(--font-ui-small);
      }

      .field.name {
        margin-top: 0.5rem;
      }

      /* (on the button's own colour: an edge that is all but its own is not seen on it) */
      .btn .spinner {
        border-color: color-mix(in srgb, currentColor 35%, transparent);
        border-top-color: currentColor;
        vertical-align: -0.15em;
      }

      footer .btn {
        flex: 1;
        min-width: 0;
        padding-inline: 0.5rem;
      }

      .key {
        margin-top: 1rem;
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
    this.emailId = ''
    this.spaceId = ''
    this._preview = null
    this._failed = ''
    this._spaces = []
    this._spaceId = ''
    this._saving = false
    this.#start()
  }

  /** Everything the person chose, as it is before they have */
  #start(): void {
    this._step = 0
    this._tab = 'sheet'
    this._named = null
    this._known = null
    this._newIsDefault = false
    this._name = ''
    this._reportedAs = null
    this._byDefault = 'sheet'
    this._structure = null
    this._editing = false
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('importId') && this.importId) void this.#open(this.importId)
  }

  async #open(id: string): Promise<void> {
    this._preview = null
    this._failed = ''
    try {
      const whole = await this.api.get(id)
      const need = needOf(whole.import)
      // (a chord sheet's PDF of a song that may be in the library with its lead sheet: that is known once it is looked for)
      const mayHave = need === 'sheet' && isPdfChart(whole.import)
      if (!whole.chordpro || (need && !mayHave)) {
        this._failed = t('check-not-ready')
        return
      }
      this.#whole = { ...whole, chordpro: whole.chordpro }
      this._spaces = (await listSpaces()).filter(isOneOfMine)
      const into =
        this._spaces.find(({ id }) => id === this.spaceId) ?? importTargetOf(this._spaces)
      /* v8 ignore next -- a device that is signed in has its Personal space */
      await this.#preview((into ?? (await ensureDefaultSpace())).id)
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
    if (needOf((this.#whole as WaitingImport).import) && !preview.read.existing?.hasSheet) {
      this._failed = t('check-not-ready')
      return
    }
    this.#db = db
    this.#start()
    // (a chart of somebody's own is what the song is, though it has a lead sheet: docs/SONG_VERSIONS.md, "Import")
    this._byDefault = preview.sheet && this.#whole?.import.songSelect ? 'sheet' : 'chart'
    this._tab = this._byDefault
    const { existing, ccliNumber } = preview.read
    this._known =
      suggestedFor(preview) ??
      (existing?.comparison.verdict === 'different-chords' ||
      otherNumber(existing?.chart.ccliNumber, ccliNumber)
        ? 'both'
        : null)
    const { sheet } = preview
    this._name = this.#suggested(preview, false)
    // (a chart of somebody's own is of one of the song's, and is reported as that: the library's own number, unless they say another)
    const own =
      existing && !ownOf(preview.read.chordproText).ccli
        ? await ownDetails(db, await versionsOf(db, existing.song.id), false)
        : new Map<string, OwnDetails>()
    this.#numbers = numbersOf(own)
    this._reportedAs = (existing && own.get(existing.song.uuid)?.ccliNumber) ?? null
    this.#bars = sheet && barPlacements({ melody: sheet.score, key: sheet.key }, sheet.parsed)
    this._preview = preview
  }

  /** The emailed setlist to go back to, if its chart came with one */
  get #setlist(): string | null {
    return this.emailId ? `/import-setlist/${encodeURIComponent(this.emailId)}` : null
  }

  /** Where the person came from */
  get #from(): string {
    return this.#setlist ?? LIST
  }

  get #sayFrom(): string {
    return this.#setlist ? t('check-to-setlist') : t('check-to-list')
  }

  /** Whether the library has the song with this very chart, and its lead sheet if this has one: there is nothing to look at */
  get #isSame(): boolean {
    const preview = this._preview as ImportPreview
    return isSameSong(preview) && !addsSheet(preview)
  }

  get #asksKnown(): boolean {
    return asksKnown(this._preview as ImportPreview)
  }

  get #steps(): Step[] {
    // (first, and by itself: the others are worked out again once the chart has its sections)
    if (this._preview?.unnamed) return ['sections']
    if (this.#isSame) return ['save']
    if (this._known === 'skip') return ['known']
    return [
      ...(this.#asksKnown ? (['known'] as const) : []),
      'song',
      ...(this.#structure ? (['structure'] as const) : []),
      // (with one library there is nothing to say but "Save", which the step before it does)
      ...(this._spaces.length > 1 ? (['save'] as const) : []),
    ]
  }

  /** Whether a step is the last, whose button saves the song */
  #isLast(step: Step): boolean {
    return this.#steps.at(-1) === step
  }

  /** The version that will be the default of the two, which is the one the order is of */
  get #main(): VersionName {
    const preview = this._preview as ImportPreview
    if (!preview.sheet) return 'chart'
    return asksDefault(preview)
      ? this._byDefault
      : this.#whole?.import.songSelect
        ? 'sheet'
        : 'chart'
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

  /** A step is right: to the next, or it is saved */
  #goOn(step: Step): void {
    if (this.#isLast(step)) void this.#save()
    else this.#next()
  }

  /** Neither how it looks nor its order is checked: a guessed order stays a guess */
  #skip(): void {
    if (this.#isLast('save')) this._step = this.#steps.length - 1
    else void this.#save()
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

  async #save(): Promise<void> {
    const preview = this._preview as ImportPreview
    const db = this.#db as ChordlessDB
    this._saving = true
    try {
      const user = await getSignedInUser()
      const { song, pdfOf } = await saveWaiting(db, preview, this.#choices(), user?.name)
      // (it is on this device now. The page waits for the server too, or closing it would leave the PDF behind and the song on the list; if
      // that fails it says so, and goes on)
      await this.#send(pdfOf.uuid)
      // (the person may have gone to another page meanwhile. The song is off the list, so there are no steps to come back to)
      if (!this.isConnected) return
      const key = startingKey(song.key, (this.#whole as WaitingImport).import.pickedKey)
      const songs = [{ uuid: song.uuid, key }]
      const next = this.#setlist ?? savedSongsUrl({ spaceId: this._spaceId, songs })
      void goTo(next, { replace: true })
    } catch (error) {
      console.error('[Import] Could not save a waiting song:', error)
      toast(t('toast-import-save-failed', { title: preview.read.title }), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this.#save() },
      })
    } finally {
      this._saving = false
    }
  }

  #choices(): ImportChoices {
    const preview = this._preview as ImportPreview
    const none = nothingAsked(preview)
    const kept = this._newIsDefault ? 'as-original' : 'as-version'
    const known = {
      both: kept,
      separate: 'separate',
      update: none.known,
      skip: none.known,
    } as const
    return {
      known: this._known && this.#asksKnown ? known[this._known] : none.known,
      name: this._name.trim() || null,
      reportedAs: this._known === 'both' && this.#numbers.length > 1 ? this._reportedAs : null,
      byDefault: asksDefault(preview) ? this._byDefault : null,
      // (one that has had every section taken out, and was then skipped, is no order)
      structure: this._structure?.length ? { of: this.#main, steps: this._structure } : null,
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

  /** The library's song is the one they want, in the key of the PDF they were sent: whether it is to go in a setlist is asked next */
  #useMine(): void {
    const { existing, chordproText } = (this._preview as ImportPreview).read
    const { song } = existing as NonNullable<typeof existing>
    const key = startingKey(song.key, keyOfChart(chordproText))
    void this.#discard(
      this.#setlist ?? savedSongsUrl({ spaceId: this._spaceId, songs: [{ uuid: song.uuid, key }] })
    )
  }

  /** The person does not want it: it is taken off the list */
  async #discard(then = this.#from): Promise<void> {
    this._saving = true
    try {
      await this.api.remove(this.importId)
      void goTo(then)
    } catch (error) {
      console.error('[Import] Could not remove a waiting song:', error)
      toast(
        t('toast-queue-remove-failed', { title: (this._preview as ImportPreview).read.title }),
        {
          kind: 'error',
          details: errorMessage(error),
          action: { label: t('action-try-again'), run: () => void this.#discard(then) },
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
          <a class="btn" href=${this.#from}>${this.#sayFrom}</a>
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
          sections: () => this.#renderSections(),
          known: () => this.#renderKnown(),
          song: () => this.#renderSong(),
          structure: () => this.#renderStructure(),
          save: () => this.#renderSave(),
        }[step]()}
        ${step !== 'save' && step !== 'known' && step !== 'sections' && this.#isLast(step) && !this._editing ? this.#renderKey() : nothing}
        ${this.#renderSkip(step)}
      </div>
      ${this._editing ? nothing : this.#renderFooter(step, at)}
    `
  }

  /** The way past the checks that are left: none where it would do what the button below it does */
  #renderSkip(step: Step) {
    const isCheck = step === 'song' || step === 'structure'
    if (!isCheck || this._editing) return nothing
    if (this.#isLast(step) && !(step === 'structure' && this.#isGuess)) return nothing
    return html`<button class="skip" ?disabled=${this._saving} @click=${this.#skip}>
      ${this.#isLast('save') ? t('check-skip') : t('check-skip-save')}
    </button>`
  }

  /** On the button, while the song and its PDF go to the server: it can take some seconds */
  #renderSaving() {
    return html`<span class="spinner" aria-hidden="true"></span> ${t('check-saving')}`
  }

  #renderFooter(step: Step, at: number) {
    const back =
      at === 0
        ? html`<a class="btn back" href=${this.#from}>${this.#sayFrom}</a>`
        : html`<button class="btn back" @click=${this.#back}>${t('check-back')}</button>`
    const right = (goOn: () => void, isOff = false) =>
      html`<button class="btn primary next" ?disabled=${isOff || this._saving} @click=${goOn}>
        ${this._saving ? this.#renderSaving() : this.#isLast(step) ? t('check-save') : t('check-right')}
      </button>`
    const forward = {
      sections: () =>
        html`<button class="btn primary next" ?disabled=${!this._named} @click=${this.#nameSections}>${t('check-next')}</button>`,
      known: () =>
        this._known === 'skip' && this._preview?.read.fromPdf
          ? html`<button class="btn primary next" ?disabled=${this._saving} @click=${this.#useMine}>${t('check-next')}</button>`
          : this._known === 'skip'
            ? html`<button class="btn danger next" ?disabled=${this._saving} @click=${() => this.#discard()}>${t('check-discard')}</button>`
            : html`<button class="btn primary next" ?disabled=${!this._known} @click=${this.#next}>${t('check-next')}</button>`,
      song: () => right(() => this.#goOn('song')),
      structure: () => right(() => this.#confirmStructure(), this._structure?.length === 0),
      save: () =>
        html`<button class="btn primary next" ?disabled=${this._saving} @click=${this.#save}>
          ${this._saving ? this.#renderSaving() : this.#isSame ? t('check-next') : t('check-save')}
        </button>`,
    }[step]
    return html`<footer>${back}${forward()}</footer>`
  }

  // -- a chart with no sections --

  #renderSections() {
    const { read, unnamed } = this._preview as ImportPreview
    return html`
      <h2>${t('check-sections', { title: read.title })}</h2>
      <p class="quiet">${t('check-sections-help')}</p>
      <name-sections
        .stanzas=${unnamed as string[][]}
        @name-sections:change=${(event: NameSectionsChangeEvent) => (this._named = event.names)}
      ></name-sections>
    `
  }

  /** Write the names in the chart, and go on with it as if it had come with them */
  async #nameSections(): Promise<void> {
    const whole = this.#whole as WaitingImport & { chordpro: string }
    // (the parts are of the text as it was previewed)
    const chordpro = nameStanzas(markSections(whole.chordpro), this._named as (string | null)[])
    this.#whole = { ...whole, chordpro }
    await this.#preview(this._spaceId)
    this.#toTop()
  }

  // -- a song the library has --

  /** Which of the two is the default: the other is the one to be named, and the library's may have a name */
  #setDefault(newIsDefault: boolean): void {
    this._newIsDefault = newIsDefault
    this._name = this.#suggested(this._preview as ImportPreview, newIsDefault)
  }

  /** What to call the one that is not the default, to begin with: its own name, who arranged it, or, where the two have different numbers, its CCLI number */
  #suggested({ read, chart }: ImportPreview, newIsDefault: boolean): string {
    const { existing, ccliNumber } = read
    if (!existing) return ''
    const name = givenName(existing.song)
    if (newIsDefault && name) return name
    const theirs = existing.chart.ccliNumber
    const { arranger } = newIsDefault ? ownOf(existing.text) : chart.parsed.metadata
    if (arranger) return t('version-arranged-by', { name: arranger })
    const number = newIsDefault ? theirs : ccliNumber
    return otherNumber(theirs, ccliNumber) ? t('version-ccli', { number: number as string }) : ''
  }

  #renderReportedAs() {
    if (this.#numbers.length < 2) return nothing
    return html`<span class="report">
      ${t('check-known-report')}
      <select
        class="field reported"
        aria-label=${t('check-known-report')}
        @change=${(event: Event) => (this._reportedAs = (event.target as HTMLSelectElement).value)}
      >
        ${this.#numbers.map(number => html`<option value=${number.ccliNumber} ?selected=${number.ccliNumber === this._reportedAs}>${describeNumber(number)}</option>`)}
      </select>
    </span>`
  }

  /** How a chart from a PDF differs from the library's, and what is suggested for that */
  #renderDifferences() {
    const preview = this._preview as ImportPreview
    const { differences } = preview.read.existing as ExistingSong
    const suggested = suggestedFor(preview)
    return html`<p class="have differences">
      ${sayDifferences(differences as ChordDifferences)}
      ${suggested === 'skip' ? t('check-pdf-suggest-skip') : suggested === 'both' ? t('check-pdf-suggest-both') : nothing}
    </p>`
  }

  #renderKnown() {
    const { existing, chordproText, title, origin, ccliNumber, fromPdf } = (
      this._preview as ImportPreview
    ).read
    const { text, chart, comparison, song, byWords } = existing as NonNullable<typeof existing>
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
    const isOther = otherNumber(chart.ccliNumber, ccliNumber)
    return html`
      <h2>${t('check-known', { title: fromPdf || byWords ? song.title : title })}</h2>
      ${byWords ? html`<p class="have by-words">${t('check-known-by-words', { title })}</p>` : nothing}
      ${fromPdf ? this.#renderDifferences() : nothing}
      <p class="quiet">
        ${
          fromPdf
            ? nothing
            : comparison.verdict === 'different-chords'
              ? t('import-verdict-different-chords')
              : comparison.verdict === 'different-words'
                ? t('import-verdict-different-words')
                : t('import-verdict-same-chart')
        }
        ${describeOrigin(chart)}
      </p>
      ${
        isOther
          ? html`<p class="note">${t('check-known-other-number', { mine: chart.ccliNumber as string, new: ccliNumber as string })}</p>`
          : nothing
      }
      <fieldset>
        <legend>${t('import-pick-legend')}</legend>
        ${fromPdf ? pick('skip', t('check-pdf-use'), t('check-pdf-use-help')) : nothing}
        ${pick(
          'both',
          t('check-known-both'),
          t('check-known-both-help'),
          this._known === 'both'
            ? html`<select
                class="field which"
                aria-label=${t('check-default')}
                @change=${(event: Event) => this.#setDefault((event.target as HTMLSelectElement).value === 'new')}
              >
                <option value="mine" ?selected=${!this._newIsDefault}>${t('check-known-mine')}</option>
                <option value="new" ?selected=${this._newIsDefault}>${t('check-known-new')}</option>
              </select>
              <input
                class="field name"
                type="text"
                maxlength="80"
                aria-label=${this._newIsDefault ? t('check-known-name-mine') : t('check-known-name-new')}
                placeholder=${`${this._newIsDefault ? t('check-known-name-mine') : t('check-known-name-new')}: ${t('check-known-name-example')}`}
                .value=${this._name}
                @input=${(event: Event) => (this._name = (event.target as HTMLInputElement).value)}
              />
              ${this.#renderReportedAs()}`
            : nothing
        )}
        ${pick('update', t('check-known-replace'), t('check-known-replace-help'))}
        ${isOther || fromPdf || byWords ? pick('separate', t('check-known-separate'), byWords ? t('check-known-separate-words') : t('check-known-separate-help')) : nothing}
        ${fromPdf ? nothing : pick('skip', t('import-pick-skip'), t('import-pick-skip-help'))}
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
    const preview = this._preview as ImportPreview
    const { chart, sheet, differ, differing, read } = preview
    const names: Record<Tab, string> = {
      sheet: t('check-tab-sheet'),
      music: t('check-tab-music'),
      chart: t('check-tab-chart'),
    }
    const tabs: Tab[] = sheet ? ['sheet', 'music', 'chart'] : ['chart']
    return html`
      <h2>${t('check-song', { title: read.title })}</h2>
      ${this.#renderHave()} ${this.#renderUnsure()} ${this.#renderNoKey()}
      ${
        differ
          ? html`<p class="note">${t('check-differ', { sections: new Intl.ListFormat('en').format(differing) })}</p>`
          : nothing
      }
      ${this.#renderFaults()}
      ${asksDefault(preview) && takesDefault(preview, this.#choices().known) ? this.#renderDefault() : nothing}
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
            : html`<song-display
              .parsed=${(this._tab === 'sheet' && sheet ? sheet : chart).parsed}
              .bars=${this._tab === 'sheet' ? this.#bars : null}
              .annotations=${this._tab === 'sheet' ? this.#faultNotes : null}
              .annotatable=${false}
            ></song-display>`
        }
      </div>
    `
  }

  /** The lines of a PDF's chart that could be chords or words: the person has the PDF, which is not kept */
  #renderUnsure() {
    const { unsure } = this._preview as ImportPreview
    if (!unsure.length) return nothing
    return html`<div class="note unsure">
      ${t('check-pdf-unsure')}
      <ul>${unsure.map(line => html`<li>${line}</li>`)}</ul>
    </div>`
  }

  /** What may have been read wrong from the lead sheet, each by its section */
  #renderFaults() {
    const { faults } = this._preview as ImportPreview
    if (!faults.length) return nothing
    const say = ({ section, kind, words }: Fault) =>
      ({
        start: t('check-fault-start', { section, words }),
        end: t('check-fault-end', { section, words }),
        part: t('check-fault-part', { section, words }),
        bracket: t('check-fault-bracket', { section }),
      })[kind]
    return html`<div class="note faults">
      ${t('check-faults')}
      <ul>${faults.map(fault => html`<li>${say(fault)}</li>`)}</ul>
    </div>`
  }

  /** The same, as notes on the sections of the lead sheet's chart (null for none: the chart is drawn as it is) */
  get #faultNotes(): ChartAnnotations | null {
    const { faults, sheet } = this._preview as ImportPreview
    if (!faults.length || !sheet) return null
    const note = ({ kind, words }: Fault, i: number) => ({
      id: `fault-${i}`,
      shared: false,
      text: {
        start: t('check-fault-here-start'),
        end: t('check-fault-here-end'),
        part: t('check-fault-here-part', { words }),
        bracket: t('check-fault-here-bracket'),
      }[kind],
    })
    return {
      sections: sheet.parsed.sections.map((_, index) => ({
        title: faults.flatMap((fault, i) => (fault.index === index ? [note(fault, i)] : [])),
        lines: [],
        bars: [],
      })),
      song: [],
    }
  }

  /** The library has the song, and there is nothing to choose: what saving this one does to it */
  #renderHave() {
    const preview = this._preview as ImportPreview
    const { existing } = preview.read
    if (!existing || this.#asksKnown) return nothing
    const [from, to] = existing.comparison.keys
    return html`<p class="have">
      ${addsSheet(preview) ? t('check-have-adds-sheet') : t('check-have-updates')}
      ${existing.comparison.verdict === 'other-key' && from && to ? t('check-have-other-key', { from, to }) : nothing}
    </p>`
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

  /** The two say different things, or the lead sheet's may be wrong: which is the default */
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
    this.#goOn('structure')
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

  // -- saving it --

  /** The key it is saved in, on the last step */
  #renderKey() {
    const key = keyOfChart((this._preview as ImportPreview).read.chordproText)
    if (!key) return nothing
    return html`<p class="quiet key">
      ${this.#whole?.import.songSelect ? t('check-save-key-songselect', { key }) : t('check-save-key', { key })}
    </p>`
  }

  #renderSave() {
    const { title } = (this._preview as ImportPreview).read
    return html`
      <h2>${this.#isSame ? t('check-same', { title }) : t('check-save-heading', { title })}</h2>
      ${this.#isSame ? html`<p class="quiet">${t('check-same-help')}</p>` : this.#renderKey()}
      ${renderImportTarget({
        spaces: this._spaces,
        value: this._spaceId,
        disabled: this._saving,
        choose: spaceId => this.#preview(spaceId),
      })}
    `
  }
}
customElements.define('import-steps', ImportSteps)

declare global {
  interface HTMLElementTagNameMap {
    'import-steps': ImportSteps
  }
}
