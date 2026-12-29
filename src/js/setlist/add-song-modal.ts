import { type AppModal, ModalCloseEvent } from '../../components/app-modal.ts'
import type { OpenSongSelect } from '../../components/open-songselect.ts'
import { SongSelectEvent } from '../../components/song-list.ts'
import type { SongVersionDialog } from '../../components/song-version-dialog.ts'
import type { SongWithContent } from '../data-types.ts'
import type { ChordlessDB } from '../db.ts'
import { addToLibrary, getSongsElsewhere, withSongsFromElsewhere } from '../library/other-songs.ts'
import { findSongs, onlyVersion } from '../library/song-choice.ts'
import { getLibrarySongs } from '../library/song-read.ts'
import { reportError } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { warmSearch } from '../utils/song-filter.ts'
import { showStatusMessage } from '../utils/status-message.ts'

/**
 * The "Add song" modal of a setlist: the library's songs, searchable, to choose one. Songs
 * from the device's other databases (received in shared setlists, other spaces) are
 * listed too; choosing one adds it to the library first. A song that lists several versions asks which.
 * What is typed can be looked for on SongSelect too, for a song the library does not have.
 * Works with the elements the setlist view has for it, found in `root`:
 * #add-song-modal (an <app-modal>), #add-song-search-input, #add-song-songselect (an <open-songselect>), #add-song-results and #add-song-version-dialog
 * (a <song-version-dialog>).
 */
export class AddSongModal {
  #root: Element
  #getDb: () => ChordlessDB
  #onPick: (song: SongWithContent) => void
  #getElsewhere: (dbName: string) => Promise<SongWithContent[]>

  /**
   * @param options.root where the modal's elements are
   * @param options.getDb the space's database
   * @param options.onPick a song (the version of it) was chosen; the modal stays open until close() is called
   * @param options.getElsewhere the songs of the device's other databases (for tests to replace)
   */
  constructor({
    root,
    getDb,
    onPick,
    getElsewhere = getSongsElsewhere,
  }: {
    root: Element
    getDb: () => ChordlessDB
    onPick: (song: SongWithContent) => void
    getElsewhere?: (dbName: string) => Promise<SongWithContent[]>
  }) {
    this.#root = root
    this.#getDb = getDb
    this.#onPick = onPick
    this.#getElsewhere = getElsewhere
  }

  get #modal(): AppModal | null {
    return this.#root.querySelector<AppModal>('#add-song-modal')
  }

  get #input(): HTMLInputElement | null {
    return this.#root.querySelector<HTMLInputElement>('#add-song-search-input')
  }

  get #results(): HTMLElement | null {
    return this.#root.querySelector<HTMLElement>('#add-song-results')
  }

  /** Show the library to choose from */
  async open(): Promise<void> {
    const modal = this.#modal
    const input = this.#input
    const results = this.#results
    if (!modal || !input || !results) return

    // What listens to the search does so for as long as the modal is open
    const listening = new AbortController()
    modal.addEventListener(ModalCloseEvent.type, () => listening.abort(), { once: true })
    input.value = ''
    this.#searchSongSelect('')
    // (with no library to search, SongSelect still can be)
    input.addEventListener('input', () => this.#searchSongSelect(input.value), {
      signal: listening.signal,
    })

    try {
      showStatusMessage(results, { message: t('status-songs-loading'), state: 'loading' })

      const db = this.#getDb()
      const songs = withSongsFromElsewhere(
        await getLibrarySongs(db, { withLastUsage: true, allVariants: true }),
        await this.#getElsewhere(db.dbName)
      )
      if (songs.length === 0) {
        showStatusMessage(results, {
          message: t('status-library-empty-modal'),
          detail: t('status-library-empty-modal-detail'),
          state: 'empty',
        })
        modal.show()
        return
      }

      this.#renderResults(findSongs(songs))
      warmSearch(songs)
      modal.show()

      // Focus search input and wire events when modal opens successfully
      setTimeout(() => input.focus(), 100)

      input.addEventListener(
        'input',
        event => {
          const search = (event.target as HTMLInputElement).value
          this.#renderResults(findSongs(songs, search), search)
        },
        { signal: listening.signal }
      )
    } catch (error) {
      console.error('[Add Song Modal] Error loading songs:', error)
      reportError(error, { 'chordless.error.where': 'add-song.load' })
      showStatusMessage(results, {
        message: t('add-song-load-failed'),
        state: 'error',
      })
      modal.show()
    }
  }

  close(): void {
    this.#modal?.close()
  }

  #searchSongSelect(search: string): void {
    const link = this.#root.querySelector<OpenSongSelect>('#add-song-songselect')
    if (link) link.search = search
  }

  async #pick(song: SongWithContent): Promise<void> {
    try {
      const dialog = this.#root.querySelector<SongVersionDialog>('#add-song-version-dialog')
      const version = onlyVersion(song) ?? (await dialog?.choose(song, this.#getDb()))
      if (!version) return
      this.#onPick(version.source ? await addToLibrary(version, this.#getDb()) : version)
    } catch (error) {
      console.error('[Add Song Modal] Could not add the song to the library:', error)
      const results = this.#results
      if (results) showStatusMessage(results, { message: t('add-song-add-failed'), state: 'error' })
    }
  }

  #renderResults(songs: SongWithContent[], search = ''): void {
    const results = this.#results
    if (!results) return
    results.textContent = ''

    const songList = document.createElement('song-list')
    songList.songs = songs
    songList.search = search
    songList.variant = 'library'
    songList.emptyMessage = t('status-songs-no-match')
    songList.dense = true
    songList.addEventListener(SongSelectEvent.type, event => {
      const { song } = event
      if (song) void this.#pick(song)
    })
    results.appendChild(songList)
  }
}
