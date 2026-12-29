import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import './help-tooltip.ts'
import './setlists-on-another.ts'
import type { SongRecord } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { tellEdited } from '../js/library/chart-edited.ts'
import { churchChanged, churchChangeWords } from '../js/library/library-change.ts'
import { listVersions } from '../js/library/song-choice.ts'
import { describeOrigin } from '../js/library/song-source.ts'
import { lastUsedIn, usageOfVersion } from '../js/library/song-usage.ts'
import {
  deleteOnlyVersion,
  deleteVariant,
  linkSong,
  makeDefault,
  numbersOf,
  type OwnDetails,
  ownDetails,
  renameVariant,
  reportAs,
  setlistsUsing,
  variantsOf,
} from '../js/library/song-versions.ts'
import { givenName } from '../js/library/variant-name.ts'
import { describeNumber, describeUse, viewsOf } from '../js/library/version-views.ts'
import { unfitIn } from '../js/score/sheet-original.ts'
import { openDefaultSpace } from '../js/spaces/all-spaces.ts'
import { getSpaceById } from '../js/spaces/space.ts'
import { mayChangeSong, mayDeleteSong, mayEditCharts } from '../js/spaces/team-roles.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { SongEditor } from './song-editor.ts'
import './song-editor.ts'
import { buttonStyles } from './shared-styles.ts'
import { renderVariantName, variantNameStyles } from './variant-name.ts'

/** A version, with the date it was last used (see describeUse) */
type Version = SongRecord & { lastUsed: string | null }

/** A view the version cannot be played as, with the reason on hover (and on a tap or a focus, where there is no hover) */
const offView = (words: string, reason: string) =>
  html`<help-tooltip class="why" message=${reason}><span class="view off">${words}</span></help-tooltip>`

/** The versions of a song were changed: the page showing the song may have to look again */
export class SongVersionsChangedEvent extends Event {
  static readonly type = 'song-versions:changed'
  /** The song itself is gone (its only version was deleted), so the page showing it cannot stay */
  readonly songDeleted: boolean
  constructor(songDeleted = false) {
    super(SongVersionsChangedEvent.type, { bubbles: true, composed: true })
    this.songDeleted = songDeleted
  }
}

/** A version was chosen to be opened in the library */
export class SongVersionOpenEvent extends Event {
  static readonly type = 'song-versions:open'
  readonly uuid: string
  constructor(uuid: string) {
    super(SongVersionOpenEvent.type, { bubbles: true, composed: true })
    this.uuid = uuid
  }
}

/**
 * The versions of a song: the default, then the most recently used, each with who added it and when, when it was last used, and
 * what to do with it (make it the default, edit its chart, rename it, delete it after a second tap). Another song
 * can be merged into this one as a variant of it. A SongSelect chart whose lead sheet says the same is not shown,
 * unless it is the one that is open (docs/SONG_VERSIONS.md, "Collapsed").
 *
 * Usage:
 *   <song-versions .songId=${song.id}></song-versions>   (the default space's database, or `db`)
 *
 * Events:
 * @fires SongVersionsChangedEvent after any change
 * @fires SongVersionOpenEvent when another version is to be opened (only with `openUuid`)
 */
export class SongVersions extends LitElement {
  static override properties = {
    songId: { attribute: false },
    db: { attribute: false },
    openUuid: { attribute: false },
    _variants: { state: true },
    _withSheet: { state: true },
    _others: { state: true },
    _renaming: { state: true },
    _deleting: { state: true },
    _usedIn: { state: true },
    _mergeFrom: { state: true },
    _mayDeleteSong: { state: true },
    _own: { state: true },
    _mayChange: { state: true },
    _mayEdit: { state: true },
    _fixed: { state: true },
    _church: { state: true },
  }

  declare songId: string
  declare db: ChordlessDB | null
  /** The version open in the library, whose others can be opened; empty where none can (a setlist plays the version it names) */
  declare openUuid: string
  declare _variants: Version[]
  /** The uuids of the versions that have a lead sheet on this device */
  declare _withSheet: Set<string>
  /** The other songs of the library, to merge into this one: one record (the default) of each */
  declare _others: SongRecord[]
  /** The uuid of the variant being renamed, and of the one waiting to be deleted */
  declare _renaming: string | null
  declare _deleting: string | null
  /** How many setlists the song being deleted is in */
  declare _usedIn: number
  declare _mergeFrom: string
  /** Whether this person may delete the song itself (an admin of a Team, or anyone in their own space) */
  declare _mayDeleteSong: boolean
  /** The CCLI number and the arranger each version has of its own, by uuid */
  declare _own: ReadonlyMap<string, OwnDetails>
  /** Whether this person may change the song */
  declare _mayChange: boolean
  /** Whether they may edit its charts: not in a space this device only reads */
  declare _mayEdit: boolean
  /** The variants a person put right, and how many of the fixes of each could not be put on again */
  declare _fixed: ReadonlyMap<string, number>
  /** The church whose song they change, '' for none (`churchChanged`) */
  declare _church: string

  #editor: Ref<SongEditor> = createRef()

  static override styles = [
    buttonStyles,
    variantNameStyles,
    css`
      :host {
        display: block;
      }
      h3 {
        margin: 0 0 0.5rem;
        font-size: var(--font-ui);
      }
      .library {
        margin: 0 0 0.25rem;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      li {
        padding: 0.6rem 0;
        border-bottom: 1px solid var(--border-color);
      }
      .views {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        margin: 0.4rem 0;
        font-size: var(--font-ui-small);
      }
      .why {
        --help-tooltip-max-width: 16rem;
        --help-tooltip-white-space: normal;
      }
      .view {
        padding: 0.05rem 0.5rem;
        border: 1px solid var(--border-color);
        border-radius: 0.25em;
      }
      /* (off is said by the strike-through and the dashed border, not by fading the words: they must stay readable) */
      .view.off {
        border-style: dashed;
        text-decoration: line-through;
      }
      .origin {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-top: 0.4rem;
      }
      .actions .btn {
        font-size: var(--font-ui-small);
        padding: 0.3rem 0.7rem;
      }
      .confirm {
        margin-top: 0.4rem;
        font-size: var(--font-ui-small);
      }
      label {
        display: block;
        margin: 0.5rem 0;
        font-size: var(--font-ui-small);
      }
      input[type='text'],
      select {
        display: block;
        width: 100%;
        box-sizing: border-box;
        margin-top: 0.25rem;
        padding: 0.4rem 0.6rem;
        font: inherit;
        border: 2px solid var(--border-light);
        border-radius: 6px;
        background-color: var(--bg-secondary);
        color: var(--text-color);
      }
      details {
        margin-top: 1rem;
      }
      label.fill {
        display: flex;
        gap: 0.5rem;
        align-items: flex-start;
      }
    `,
  ]

  constructor() {
    super()
    this.songId = ''
    this.db = null
    this.openUuid = ''
    this._variants = []
    this._withSheet = new Set()
    this._others = []
    this._renaming = null
    this._deleting = null
    this._usedIn = 0
    this._mergeFrom = ''
    this._mayDeleteSong = true
    this._own = new Map()
    this._mayChange = false
    this._mayEdit = false
    this._fixed = new Map()
    this._church = ''
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('songId') || changed.has('db')) void this._load()
  }

  async _database(): Promise<ChordlessDB> {
    return this.db ?? (await openDefaultSpace())
  }

  async _load(): Promise<void> {
    try {
      const db = await this._database()
      const variants = await variantsOf(db, this.songId)
      const withSheet = new Set<string>()
      const fixed = new Map<string, number>()
      for (const variant of variants) {
        const score = await db.getScore(variant.uuid)
        if (score) withSheet.add(variant.uuid)
        const unfit = score ? unfitIn(score.xml) : 0
        const isFixed = (await db.getChordPro(variant.chordproFileId))?.base !== undefined
        if (isFixed || unfit) fixed.set(variant.uuid, unfit)
      }
      this._withSheet = withSheet
      this._fixed = fixed
      const usage = await db.getSongUsageFromSetlists(this.songId)
      // (a deleted version is still what its setlists play)
      const every = await db.getSongVariants(this.songId, { includeDeleted: true })
      const space = await getSpaceById(db.spaceId)
      const role = space?.team?.role ?? null
      this._church = churchChanged(space)
      this._mayDeleteSong = mayDeleteSong(role)
      this._mayChange = mayChangeSong(role)
      this._mayEdit = mayEditCharts(space)
      // (before the versions, which are drawn with it)
      this._own = await ownDetails(db, variants, this._mayChange)
      this._variants = variants.map(variant => ({
        ...variant,
        lastUsed: lastUsedIn(usageOfVersion(variant.uuid, usage, every)),
      }))
      const songs = new Map<string, SongRecord>()
      for (const record of await db.getAllSongs()) {
        if (record.id === this.songId) continue
        if (record.isDefault || !songs.has(record.id)) songs.set(record.id, record)
      }
      this._others = [...songs.values()].sort((a, b) => a.title.localeCompare(b.title))
    } catch (error) {
      // (the versions are extra to what the page shows: without them it shows none)
      console.error('[SongVersions] Could not load the versions:', error)
      this._variants = []
      this._withSheet = new Set()
      this._others = []
    }
    this._mergeFrom = ''
  }

  /** Run a change; say so (a toast) if it fails, look again, and tell the page */
  async _change(
    failure: string,
    change: (db: ChordlessDB) => Promise<void>,
    songDeleted = false
  ): Promise<void> {
    try {
      await change(await this._database())
    } catch (error) {
      console.error(`[SongVersions] ${failure}:`, error)
      toast(t(failure), { kind: 'error', details: errorMessage(error) })
      return
    }
    this._renaming = null
    this._deleting = null
    await this._load()
    this.dispatchEvent(new SongVersionsChangedEvent(songDeleted))
  }

  /** Ask to delete a version, once it is known how many setlists have it */
  async _askToDelete(variant: SongRecord): Promise<void> {
    // (deleting the only version listed deletes the song, and the chart behind it with it)
    const only = listVersions(this._variants).listed.length === 1
    const gone = only ? this._variants.map(({ uuid }) => uuid) : [variant.uuid]
    this._usedIn = await setlistsUsing(await this._database(), ...gone)
    this._deleting = variant.uuid
  }

  async #edit(variant: SongRecord): Promise<void> {
    await this.#editor.value?.edit(variant, await this._database())
  }

  /** Give a variant back as it was before anybody put it right, with a way to undo that */
  async #giveBack({ uuid, title }: SongRecord): Promise<void> {
    try {
      const { undoFixes } = await import('../js/library/edited-chart.ts')
      const saved = await undoFixes(await this._database(), uuid)
      const said = t('toast-song-original', { title })
      // (told by the editor, as an edit is: the list and the page hear of it, and of its undoing)
      const host = this.#editor.value as SongEditor
      tellEdited(host, saved, { from: uuid, label: '', defaultIn: null, said })
    } catch (error) {
      console.error('[SongVersions] Could not give the original back:', error)
      toast(t('toast-song-original-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  #renderFixed(variant: SongRecord) {
    const unfit = this._fixed.get(variant.uuid)
    if (unfit === undefined) return nothing
    return html`<div class="origin fixed">
      ${t('versions-fixed')} ${unfit ? t('versions-fixed-unfit', { count: unfit }) : nothing}
      ${
        this._mayEdit
          ? html`<div class="actions"><button class="btn give-back" @click=${() => this.#giveBack(variant)}>${t('versions-fixed-back')}</button></div>`
          : nothing
      }
    </div>`
  }

  /** A chart was edited, or that was undone: the list is another, and the page is told (by the same event, which goes on to it) */
  async #edited(): Promise<void> {
    await this._load()
    this.dispatchEvent(new SongVersionsChangedEvent())
  }

  _saveName(variant: SongRecord, event: Event): void {
    event.preventDefault()
    const input = (event.target as HTMLFormElement).elements.namedItem('name') as HTMLInputElement
    void this._change('toast-version-rename-failed', db =>
      renameVariant(db, variant.uuid, input.value).then(() => undefined)
    )
  }

  _merge(event: Event): void {
    event.preventDefault()
    const form = event.target as HTMLFormElement
    const label = (form.elements.namedItem('label') as HTMLInputElement).value
    const fillGaps = (form.elements.namedItem('fill') as HTMLInputElement).checked
    void this._change('toast-version-merge-failed', db =>
      linkSong(db, this._mergeFrom, this.songId, label, { fillGaps })
    )
  }

  /** What the version can be played as beside its words and chords: the bar grid and the notation, where it has a lead sheet */
  _renderViews(variant: SongRecord) {
    const sheet = viewsOf(this._withSheet.has(variant.uuid)).sheet
    const reason = sheet ? '' : t('versions-view-no-sheet')
    // (an off view says why on hover, and on a tap or a focus where there is no hover: a `title` is never shown on a touch screen)
    const view = (words: string) =>
      reason ? offView(words, reason) : html`<span class="view">${words}</span>`
    return html`<div class="views">
      ${view(t('versions-view-bars'))} ${view(t('versions-view-notation'))}
    </div>`
  }

  /** Its CCLI number and who arranged it: what tells two of a hymn apart */
  _renderOwn({ uuid }: Version) {
    const { ccliNumber, arranger, saysNumber } = this._own.get(uuid) as OwnDetails
    const words = [
      ccliNumber && t('versions-ccli', { number: ccliNumber }),
      arranger && t('versions-arranger', { name: arranger }),
    ].filter(Boolean)
    const numbers = numbersOf(this._own)
    return html`
      ${words.length ? html`<div class="origin own">${words.join(' · ')}</div>` : nothing}
      ${
        this._mayChange && !saysNumber && numbers.length > 1
          ? html`<label class="report">
              ${t('versions-report')}
              <select
                @change=${(event: Event) => {
                  const { value } = event.target as HTMLSelectElement
                  void this._change('toast-version-report-failed', db => reportAs(db, uuid, value))
                }}
              >
                ${ccliNumber ? nothing : html`<option value="" selected disabled></option>`}
                ${numbers.map(number => html`<option value=${number.ccliNumber} ?selected=${number.ccliNumber === ccliNumber}>${describeNumber(number)}</option>`)}
              </select>
            </label>`
          : nothing
      }
    `
  }

  _renderVariant(variant: Version) {
    const several = listVersions(this._variants).listed.length > 1
    const renaming = this._renaming === variant.uuid
    const deleting = this._deleting === variant.uuid
    const origin = describeOrigin(variant, { tagged: true })
    return html`
      <li>
        ${renderVariantName(variant, this._variants, { hasSheet: this._withSheet.has(variant.uuid) })}
        ${this._renderViews(variant)}
        <div class="origin">
          ${variant.key ? t('versions-origin-key', { origin, key: variant.key }) : origin}
        </div>
        ${this._renderOwn(variant)} ${this.#renderFixed(variant)}
        <div class="origin used">${describeUse(variant.lastUsed)}</div>
        ${
          renaming
            ? html`
              <form @submit=${(event: Event) => this._saveName(variant, event)}>
                <label>
                  ${t('versions-variant-name')}
                  <input name="name" type="text" .value=${givenName(variant)} />
                </label>
                <div class="actions">
                  <button class="btn primary" type="submit">${t('action-save')}</button>
                  <button class="btn" type="button" @click=${() => {
                    this._renaming = null
                  }}>${t('action-cancel')}</button>
                </div>
              </form>
            `
            : html`
              <div class="actions">
                ${
                  this.openUuid && variant.uuid !== this.openUuid
                    ? html`<button class="btn open" @click=${() =>
                        this.dispatchEvent(
                          new SongVersionOpenEvent(variant.uuid)
                        )}>${t('versions-open')}</button>`
                    : nothing
                }
                ${
                  variant.isDefault
                    ? nothing
                    : html`<button class="btn make-default" @click=${() =>
                        this._change('toast-version-default-failed', db =>
                          makeDefault(db, variant.uuid)
                        )}>${t('action-make-default')}</button>`
                }
                ${
                  this._mayEdit
                    ? html`<button class="btn edit" @click=${() => this.#edit(variant)}>${t('versions-edit')}</button>`
                    : nothing
                }
                <button class="btn rename" @click=${() => {
                  this._renaming = variant.uuid
                }}>${t('action-rename')}</button>
                ${
                  deleting
                    ? nothing
                    : !several && !this._mayDeleteSong
                      ? html`<span class="origin only-admin">${t('versions-admin-only')}</span>`
                      : html`<button class="btn delete" @click=${() => this._askToDelete(variant)}>${several ? t('versions-delete') : t('versions-delete-song')}</button>`
                }
              </div>
            `
        }
        ${
          deleting
            ? html`
              <div class="confirm" role="alert">
                ${t(several ? 'versions-confirm-archive-version' : 'versions-confirm-song')}
                ${this._usedIn ? t('versions-confirm-used', { count: this._usedIn }) : ''}
                ${t('versions-confirm-final')}
                <div class="actions">
                  <button class="btn primary confirm-delete" @click=${() =>
                    several
                      ? this._change('toast-version-delete-failed', db =>
                          deleteVariant(db, variant.uuid).then(() => undefined)
                        )
                      : this._change(
                          'toast-song-delete-failed',
                          db => deleteOnlyVersion(db, variant.uuid).then(() => undefined),
                          true
                        )}>${several ? t('versions-delete-version') : t('versions-delete-song')}</button>
                  <button class="btn" @click=${() => {
                    this._deleting = null
                  }}>${t('action-cancel')}</button>
                </div>
              </div>
            `
            : nothing
        }
      </li>
    `
  }

  override render() {
    if (!this._variants.length) return nothing
    const { listed, behind } = listVersions(this._variants)
    const shown = [...listed, ...behind.filter(({ uuid }) => uuid === this.openUuid)]
    return html`
      <section aria-labelledby="versions-heading">
        <h3 id="versions-heading">${t('versions-heading')}</h3>
        ${this._church ? html`<p class="library">${churchChangeWords(this._church)}</p>` : nothing}
        <ul>${shown.map(variant => this._renderVariant(variant))}</ul>
        <setlists-on-another .songId=${this.songId} .db=${this.db} .versions=${this._variants}></setlists-on-another>
        ${
          this._others.length
            ? html`
              <details>
                <summary>${t('versions-merge')}</summary>
                <form class="merge" @submit=${(event: Event) => this._merge(event)}>
                  <label>
                    ${t('versions-merge-which')}
                    <select name="song" @change=${(event: Event) => {
                      this._mergeFrom = (event.target as HTMLSelectElement).value
                    }}>
                      <option value="">${t('versions-merge-choose')}</option>
                      ${this._others.map(
                        song =>
                          html`<option value=${song.id}>${song.title}${song.ccliNumber ? ` (${song.ccliNumber})` : ''}${givenName(song) ? ` — ${givenName(song)}` : ''}</option>`
                      )}
                    </select>
                  </label>
                  <label>
                    ${t('versions-variant-name')}
                    <input name="label" type="text" placeholder=${t('versions-label-example')} />
                  </label>
                  <label class="fill">
                    <input name="fill" type="checkbox" checked />
                    <span>${t('versions-fill')}</span>
                  </label>
                  <button class="btn primary merge-button" type="submit" ?disabled=${!this._mergeFrom}>
                    ${t('versions-merge-button')}
                  </button>
                </form>
              </details>
            `
            : nothing
        }
        <song-editor ${ref(this.#editor)} @chart-editor:edited=${() => this.#edited()}></song-editor>
      </section>
    `
  }
}

customElements.define('song-versions', SongVersions)

declare global {
  interface HTMLElementTagNameMap {
    'song-versions': SongVersions
  }
  interface GlobalEventHandlersEventMap {
    [SongVersionOpenEvent.type]: SongVersionOpenEvent
  }
}
