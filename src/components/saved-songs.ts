import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { goTo } from '../js/app/navigation.ts'
import { rangeOfChart } from '../js/chart/chart-range.ts'
import { getAvailableKeys } from '../js/chart/transpose.ts'
import type { NoteRange } from '../js/chart/voice-range.ts'
import type { ChordProRecord, Setlist, SongRecord, Space } from '../js/data-types.ts'
import { type ChordlessDB, openSpace } from '../js/db.ts'
import { addToSetlist } from '../js/import/save-waiting.ts'
import type { SavedSong } from '../js/import/saved-songs.ts'
import { songImports } from '../js/import/song-imports.ts'
import { getSpaceById } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { formatSetlistDate, toLocalDateString } from '../js/utils/date-utils.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { KeyChangeEvent } from './key-selector.ts'
import type { NewSetlistDialog, NewSetlistEvent } from './new-setlist-dialog.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'
import './key-selector.ts'
import './new-setlist-dialog.ts'
import './status-message.ts'

/** In place of a setlist's id: one that is made for the songs */
const NEW = 'new'

/** A song that can be added, in the key it goes in */
interface Offered {
  song: SongRecord
  key: string | null
  range: NoteRange | null
}

/**
 * Asked once songs are imported, when they are safe in the library (docs/IMPORT_WIZARD.md, "Then, a setlist"): whether to add them to a
 * setlist, which, and in what key each. One song or all that were saved together; "Not now" changes nothing.
 *
 * Usage:
 *   <saved-songs space-id="…" .saved=${[{ uuid, key: 'D' }]}></saved-songs>
 */
export class SavedSongsPage extends LitElement {
  static override properties = {
    spaceId: { attribute: 'space-id' },
    saved: { attribute: false },
    _songs: { state: true },
    _setlists: { state: true },
    _setlistId: { state: true },
    _picked: { state: true },
    _space: { state: true },
    _adding: { state: true },
  }

  declare spaceId: string
  declare saved: SavedSong[]
  /** Null until they are read */
  declare _songs: Offered[] | null
  /** Newest first */
  declare _setlists: Setlist[]
  /** The setlist they are to go in, 'new' for one that is made for them */
  declare _setlistId: string
  /** The songs the person ticked or unticked, by uuid: any other goes in, unless the setlist has it already */
  declare _picked: ReadonlyMap<string, boolean>
  declare _space: Space | undefined
  declare _adding: boolean

  /** The Worker's list of what waits still (a test gives its own) */
  api: Pick<typeof songImports, 'list'> = songImports

  #db: ChordlessDB | null = null
  #dialog: Ref<NewSetlistDialog> = createRef()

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

      .done {
        margin: 0 0 1rem;
        padding: 0.6rem 0.8rem;
        border-left: 4px solid var(--color-success, #27ae60);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-success, #27ae60) 12%, transparent);
      }

      h2 {
        margin: 0 0 0.75rem;
        font-size: var(--font-ui);
      }

      .which {
        display: block;
        font-size: var(--font-ui-small);
      }

      .which select {
        display: block;
        margin-top: 0.25rem;
      }

      ul {
        margin-block: 1rem 0;
        padding: 0;
        list-style: none;
      }

      /* (the picker of keys is made for the navy header: here it takes the page's colours) */
      li {
        --header-text: var(--text-color, #1a1a1a);
        --header-bg: var(--bg-tertiary, #ecf0f1);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.25rem 0.75rem;
        padding: 0.6rem 0;
        border-top: 1px solid var(--tint-border);
      }

      .song {
        display: flex;
        flex: 1 1 10rem;
        gap: 0.6rem;
        align-items: baseline;
        min-width: 0;
      }

      .song > span {
        min-width: 0;
      }

      .quiet {
        display: block;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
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
    `,
  ]

  constructor() {
    super()
    this.spaceId = ''
    this.saved = []
    this._songs = null
    this._setlists = []
    this._setlistId = NEW
    this._picked = new Map()
    this._space = undefined
    this._adding = false
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('saved') || changed.has('spaceId')) void this.#read()
  }

  async #read(): Promise<void> {
    this._songs = null
    this._picked = new Map()
    const space = await getSpaceById(this.spaceId)
    const db = space && (await openSpace(space.id))
    const offered = db ? await Promise.all(this.saved.map(saved => this.#offer(db, saved))) : []
    const songs = offered.filter(each => each !== null)
    // (the person went on before it was read)
    if (!this.isConnected) return
    // (an address that was kept, of songs or a library that have gone since)
    if (!db || !songs.length) return void goTo('/import-song', { replace: true })
    this.#db = db
    this._space = space
    const setlists = await db.getAllSetlists()
    this._setlists = setlists.sort((a, b) => b.date.localeCompare(a.date))
    // (the next one to come: songs are seldom imported for one that has been)
    const today = toLocalDateString(new Date())
    this._setlistId = this._setlists.findLast(({ date }) => date >= today)?.id ?? NEW
    this._songs = songs
  }

  async #offer(db: ChordlessDB, { uuid, key }: SavedSong): Promise<Offered | null> {
    const song = await db.getSong(uuid)
    if (!song) return null
    const chart = (await db.getChordPro(song.chordproFileId)) as ChordProRecord
    return { song, key: key ?? song.key, range: rangeOfChart(chart.content) }
  }

  /** Whether the chosen setlist has a song already */
  #has({ song }: Offered): boolean {
    const setlist = this._setlists.find(({ id }) => id === this._setlistId)
    return setlist?.songs.some(({ songId }) => songId === song.id) ?? false
  }

  /** Those that go in. One alone always does: there is "Not now" for it */
  get #going(): Offered[] {
    const songs = this._songs as Offered[]
    if (songs.length === 1) return songs
    return songs.filter(each => this._picked.get(each.song.uuid) ?? !this.#has(each))
  }

  #pressAdd(): void {
    if (this._setlistId === NEW) void this.#dialog.value?.open()
    else void this.#add()
  }

  /** Add them, to a setlist that was `made` for them, or the one that is chosen */
  async #add(made?: Setlist): Promise<void> {
    const db = this.#db as ChordlessDB
    const id = made?.id ?? this._setlistId
    this._adding = true
    try {
      // (tried again after a failure, it may be there already)
      if (made && !(await db.getSetlist(made.id))) await db.addSetlist(made)
      await addToSetlist(db, id, this.#going)
      void goTo(`/setlist/${id}`, { replace: true })
    } catch (error) {
      console.error('[Import] Could not add the songs to a setlist:', error)
      toast(t('toast-saved-add-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this.#add(made) },
      })
    } finally {
      this._adding = false
    }
  }

  /** Back to the songs that wait still, or, with none, to what was imported */
  async #leave(): Promise<void> {
    const songs = this._songs as Offered[]
    const only = songs.length === 1 ? `/songs/${songs[0]?.song.uuid}` : '/songs'
    // (offline, there is nothing to go on with)
    const waiting = await this.api.list().catch(() => [])
    void goTo(waiting.length ? '/import-song' : only, { replace: true })
  }

  override render() {
    const songs = this._songs
    if (!songs)
      return html`<div class="body">
        <status-message state="loading" message=${t('check-loading')}></status-message>
      </div>`
    const [first] = songs as [Offered]
    const isOne = songs.length === 1
    return html`
      <div class="body">
        <p class="done" role="status">
          ${isOne ? t('saved-one', { title: first.song.title }) : t('saved-many', { count: songs.length })}
        </p>
        <h2>${isOne ? t('saved-ask-one') : t('saved-ask-many')}</h2>
        <label class="which">
          ${t('saved-setlist')}
          <select
            class="field setlist"
            @change=${(event: Event) => (this._setlistId = (event.target as HTMLSelectElement).value)}
          >
            ${this._setlists.map(({ id, date, name }) => {
              const day = formatSetlistDate(date, 'short')
              return html`<option value=${id} ?selected=${id === this._setlistId}>${name ? `${day} - ${name}` : day}</option>`
            })}
            <option value=${NEW} ?selected=${this._setlistId === NEW}>${t('saved-new')}</option>
          </select>
        </label>
        <ul>
          ${songs.map(each => this.#renderSong(each, isOne))}
        </ul>
      </div>
      <footer>
        <button class="btn leave" @click=${this.#leave}>${t('saved-not-now')}</button>
        <button
          class="btn primary add"
          ?disabled=${this._adding || !this.#going.length}
          @click=${this.#pressAdd}
        >
          ${t('import-add-to-setlist')}
        </button>
      </footer>
      <new-setlist-dialog
        ${ref(this.#dialog)}
        .db=${this.#db}
        .allowOtherLeader=${!this._space?.team?.churchId}
        submit-label=${t('check-create')}
        @new-setlist-dialog:create=${(event: NewSetlistEvent) => this.#add(event.setlist)}
      ></new-setlist-dialog>
    `
  }

  #renderSong(offered: Offered, isOne: boolean) {
    const { song, key, range } = offered
    const words = html`<span>
      ${song.title}
      ${this.#has(offered) ? html`<span class="quiet">${t('saved-already')}</span>` : nothing}
    </span>`
    return html`<li>
      ${
        isOne
          ? html`<div class="song">${words}</div>`
          : html`<label class="song">
              <input
                type="checkbox"
                .checked=${this.#going.includes(offered)}
                @change=${(event: Event) => {
                  const { checked } = event.target as HTMLInputElement
                  this._picked = new Map(this._picked).set(song.uuid, checked)
                }}
              />
              ${words}
            </label>`
      }
      ${
        song.key
          ? html`<key-selector
              edit-mode
              .value=${key as string}
              .keys=${getAvailableKeys(key)}
              .originalKey=${song.key}
              .range=${range}
              .rangeKey=${song.key}
              @key-selector:change=${(event: KeyChangeEvent) => {
                this._songs = (this._songs as Offered[]).map(each =>
                  each.song === song ? { ...each, key: event.value } : each
                )
              }}
            ></key-selector>`
          : nothing
      }
    </li>`
  }
}
customElements.define('saved-songs', SavedSongsPage)

declare global {
  interface HTMLElementTagNameMap {
    'saved-songs': SavedSongsPage
  }
}
