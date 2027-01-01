import { html, LitElement } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { SongWithContent } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import {
  addToLibrary,
  getSongsElsewhere,
  withSongsFromElsewhere,
} from '../js/library/other-songs.ts'
import { findSongs, onlyVersion } from '../js/library/song-choice.ts'
import { getLibrarySongs } from '../js/library/song-read.ts'
import { reportError } from '../js/telemetry/telemetry.ts'
import { t } from '../js/text.ts'
import { warmSearch } from '../js/utils/song-filter.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import './open-songselect.ts'
import type { SongSelectEvent } from './song-list.ts'
import './song-list.ts'
import type { SongVersionDialog } from './song-version-dialog.ts'
import './song-version-dialog.ts'
import './status-message.ts'

/** A song (the version of it) was chosen to be added. The window stays open until it is closed */
export class AddSongPickEvent extends Event {
  static readonly type = 'add-song-modal:pick'
  readonly song: SongWithContent
  constructor(song: SongWithContent) {
    super(AddSongPickEvent.type, { bubbles: true, composed: true })
    this.song = song
  }
}

/** What is said in place of the songs */
interface Status {
  state: 'loading' | 'empty' | 'error'
  message: string
  detail?: string
}

/** How long the window takes to be there, before the search can have the focus */
const OPENING_MS = 100

/**
 * The "Add song" window of a setlist: the library's songs, searchable, to choose one. Songs from the device's other databases (received in shared
 * setlists, other spaces) are listed too; choosing one adds it to the library first. A song that lists several versions asks which. What is
 * typed can be looked for on SongSelect too, for a song the library does not have.
 *
 * It is in the page and not in a shadow root: its search and its list are the library's, with the styles of that (`.song-search-input`, style.css).
 *
 * Usage:
 *   <add-song-modal></add-song-modal>
 *   await modal.open(db)
 *
 * @fires AddSongPickEvent - a song was chosen
 */
export class AddSongModal extends LitElement {
  static override properties = {
    _songs: { state: true },
    _search: { state: true },
    _status: { state: true },
  }

  /** Every song there is to choose from */
  declare _songs: SongWithContent[]
  declare _search: string
  declare _status: Status | null

  /** The songs of the device's other databases (for tests to replace) */
  getElsewhere: (dbName: string) => Promise<SongWithContent[]> = getSongsElsewhere
  #db: ChordlessDB | null = null
  #modal: Ref<AppModal> = createRef()
  #input: Ref<HTMLInputElement> = createRef()
  #versions: Ref<SongVersionDialog> = createRef()

  constructor() {
    super()
    this._songs = []
    this._search = ''
    this._status = null
  }

  override createRenderRoot() {
    return this
  }

  /** Show a library to choose from */
  async open(db: ChordlessDB): Promise<void> {
    this.#db = db
    this._songs = []
    this._search = ''
    this._status = { state: 'loading', message: t('status-songs-loading') }
    try {
      const songs = withSongsFromElsewhere(
        await getLibrarySongs(db, { withLastUsage: true, allVersions: true }),
        await this.getElsewhere(db.dbName)
      )
      this._songs = songs
      // (with no library to search, SongSelect still can be)
      this._status = songs.length
        ? null
        : {
            state: 'empty',
            message: t('status-library-empty-modal'),
            detail: t('status-library-empty-modal-detail'),
          }
      warmSearch(songs)
    } catch (error) {
      console.error('[Add Song Modal] Error loading songs:', error)
      reportError(error, { 'chordless.error.where': 'add-song.load' })
      this._status = { state: 'error', message: t('add-song-load-failed') }
    }
    await this.updateComplete
    this.#modal.value?.show()
    // (with nothing to search, a phone's keyboard would only cover what is said)
    if (this._songs.length) setTimeout(() => this.#input.value?.focus(), OPENING_MS)
  }

  close(): void {
    this.#modal.value?.close()
  }

  #typed(event: InputEvent): void {
    this._search = (event.target as HTMLInputElement).value
    // (a song that could not be added is said in place of the list, until another is looked for)
    if (this._songs.length) this._status = null
  }

  async #pick({ song }: SongSelectEvent): Promise<void> {
    const db = this.#db as ChordlessDB
    try {
      const version = onlyVersion(song) ?? (await this.#versions.value?.choose(song, db))
      if (!version) return
      const added = version.source ? await addToLibrary(version, db) : version
      this.dispatchEvent(new AddSongPickEvent(added))
    } catch (error) {
      console.error('[Add Song Modal] Could not add the song to the library:', error)
      this._status = { state: 'error', message: t('add-song-add-failed') }
    }
  }

  override render() {
    return html`
      <app-modal ${ref(this.#modal)} id="add-song-modal" size="fullscreen">
        <div slot="header" class="song-library-header">
          <input
            ${ref(this.#input)}
            type="text"
            id="add-song-search-input"
            class="song-search-input"
            placeholder=${t('songs-search')}
            autocomplete="off"
            .value=${this._search}
            @input=${this.#typed}
          />
        </div>
        <open-songselect id="add-song-songselect" .search=${this._search}></open-songselect>
        <div id="add-song-results" class="song-library-list">${this.#renderResults()}</div>
      </app-modal>
      <song-version-dialog ${ref(this.#versions)} id="add-song-version-dialog"></song-version-dialog>
    `
  }

  #renderResults() {
    if (this._status) {
      const { state, message, detail = '' } = this._status
      return html`<status-message .state=${state} .message=${message} .detail=${detail}></status-message>`
    }
    return html`
      <song-list
        .songs=${findSongs(this._songs, this._search)}
        .search=${this._search}
        .variant=${'library'}
        .emptyMessage=${t('status-songs-no-match')}
        .dense=${true}
        @song-list:select=${this.#pick}
      ></song-list>
    `
  }
}

customElements.define('add-song-modal', AddSongModal)

declare global {
  interface HTMLElementTagNameMap {
    'add-song-modal': AddSongModal
  }
  interface GlobalEventHandlersEventMap {
    [AddSongPickEvent.type]: AddSongPickEvent
  }
}
