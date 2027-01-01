import { Task } from '@lit/task'
import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { formatRange } from '../js/chart/chart-range.ts'
import type { Badge, SongWithContent } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { churchChanged } from '../js/library/library-change.ts'
import type { SongMelody } from '../js/score/melody-analysis.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'
import type { Appearance, SongRangeChangeEvent } from './song-info.ts'
import './song-info.ts'
import type { SongVersionOpenEvent, SongVersionsChangedEvent } from './song-versions.ts'
import './song-versions.ts'
import './song-history.ts'
import './song-structures.ts'
import './status-message.ts'

/**
 * A song's melody range was saved (or taken away: value null), as the chart says it, in the
 * chart's key. The page the dialog is in updates what it shows from it, such as the key picker.
 */
export class SongRangeChangedEvent extends Event {
  static readonly type = 'song-info-dialog:range-changed'
  readonly songId: string
  readonly value: string | null
  constructor(songId: string, value: string | null) {
    super(SongRangeChangedEvent.type, { bubbles: true, composed: true })
    this.songId = songId
    this.value = value
  }
}

/** The song is to be put back as it was: its key, and the rest of what edit mode changes */
export class SongResetClickEvent extends Event {
  static readonly type = 'song-info-dialog:reset'
  constructor() {
    super(SongResetClickEvent.type, { bubbles: true, composed: true })
  }
}

/** What the dialog shows: a song and where it has been played */
interface InfoData {
  song: SongWithContent | null
  /** Whether it is SongSelect's, or made from what is (version-views.ts) */
  badge?: Badge | null
  /** The times the version shown was played */
  appearances: Appearance[]
  /** How many times the song was, whichever version of it */
  songPlays?: number
  loading: boolean
  /** The range and the beats on its ends, worked out from the song's melody */
  melody?: SongMelody | null
  /** The church whose song a change is to, '' for none (library-change.ts) */
  church?: string
}

/**
 * SongInfoDialog Component
 *
 * Modal dialog showing a song's details and where it has been played. Loads the
 * song and its usage history itself, given the song's ID.
 *
 * Usage:
 *   <song-info-dialog id="song-info-dialog"></song-info-dialog>
 *   dialog.show(songId, { title })
 *   dialog.show(songId, { title, open: uuid }) // in the library: its other versions can be opened (song-versions:open)
 *   dialog.show(songId, { title, open: uuid, versions: true }) // come to manage its versions: they are first
 *
 * The song is loaded from the default space's database unless `db` is
 * set. showData() shows already-loaded data (used by the dev page).
 */
export class SongInfoDialog extends LitElement {
  static override properties = {
    db: { attribute: false },
    library: { type: Boolean },
    resettable: { attribute: false },
    _title: { state: true },
    _openUuid: { state: true },
    _versionsFirst: { state: true },
    _data: { state: true }, // {song, appearances, loading} given to showData()
  }

  static override styles = [
    buttonStyles,
    css`
      .first {
        margin-bottom: 1rem;
      }

      .reset p {
        margin: 1.5rem 0 0.5rem;
        color: var(--text-secondary);
        font-size: var(--font-ui-small);
      }
    `,
  ]

  declare db: ChordlessDB | null
  /** Shown in the library, where a song's structures are changed: not from a setlist, which keeps its own */
  declare library: boolean
  /** What was changed of the song in edit mode can all be put back from here */
  declare resettable: boolean
  declare _title: string
  /** The version that is open, whose others can be opened; empty where they cannot */
  declare _openUuid: string
  /** Its versions are above everything else, for a person who came to manage them */
  declare _versionsFirst: boolean
  declare _data: InfoData | null

  _modal: Ref<AppModal>
  /** What show() was asked for, to load the song again after a change: its id, its title, and the version of it (its uuid, or '' for the song's default) */
  _shown: [string, string, string] | null = null
  _load: Task<
    [string, string, string],
    {
      song: SongWithContent
      badge: Badge | null
      appearances: Appearance[]
      songPlays: number
      melody: SongMelody | null
      church: string
    }
  >

  constructor() {
    super()
    this._modal = createRef()
    this.db = null
    this.library = false
    this.resettable = false
    this._title = ''
    this._openUuid = ''
    this._versionsFirst = false
    this._data = null
    // Loads the song shown by show(). A newer run supersedes an older one, so a
    // slow load can't overwrite a newer song's details.
    this._load = new Task(this, {
      autoRun: false,
      task: async ([songId, title, uuid], { signal }) => {
        const db =
          this.db ?? (await (await import('../js/spaces/all-spaces.ts')).openDefaultSpace())
        const { getSongById, getSongWithContent } = await import('../js/library/song-read.ts')
        const [song, usage, versions] = await Promise.all([
          // (the version that is open or playing: each has its own key, writers and range)
          uuid ? getSongWithContent(uuid, db) : getSongById(songId, db),
          db.getSongUsageFromSetlists(songId),
          // (a deleted version is still what its setlists play)
          db.getSongVersions(songId, { includeDeleted: true }),
        ])
        const { usageOfShown } = await import('../js/library/song-versions.ts')
        const { badgeOf } = await import('../js/library/version-views.ts')
        const { songMelody } = await import('../js/score/melody-analysis.ts')
        const record = await db.getScore(song.uuid)
        const { getSpaceById } = await import('../js/spaces/space.ts')
        const church = churchChanged(await getSpaceById(db.spaceId))
        signal.throwIfAborted()
        return {
          church,
          melody: songMelody(song.parsed?.metadata, record),
          song: { ...song, title: title || song.title },
          badge: badgeOf(song, false, versions),
          songPlays: usage.length,
          appearances: usageOfShown(song.uuid, usage, versions).map(entry => ({
            setlistId: entry.setlistId,
            date: entry.setlistDate,
            playedInKey: entry.playedInKey,
            leader: entry.leader,
            setlistName: entry.setlistName,
          })),
        }
      },
      // Only called for the latest run
      onComplete: ({ song }) => {
        this._title = song.title
      },
      onError: error => console.error('[SongInfoDialog] Could not load song:', error),
    })
  }

  /**
   * Open the dialog for a song, then load its details.
   * @param songId - The song's ID (not a version's uuid)
   * @param options.title - Title to show, e.g. the setlist's version of
   *   it. Defaults to the stored song's. Key and tempo always come from the song
   *   itself (its original), with the keys it was played in listed in its history.
   * @param options.open - The uuid of the version that is open, where another can be opened in its place
   * @param options.versions - Show its versions first, to be managed
   */
  async show(
    songId: string,
    {
      title = '',
      uuid = '',
      open = '',
      versions = false,
    }: { title?: string; uuid?: string; open?: string; versions?: boolean } = {}
  ): Promise<void> {
    this._title = title
    this._openUuid = open
    this._versionsFirst = versions
    this._data = null
    const shown: [string, string, string] = [songId, title, uuid || open]
    this._shown = shown
    void this._load.run(shown)
    await this._open()
  }

  /** Save a melody range the person set (or took away), and show the song as it is now */
  async _saveRange(event: SongRangeChangeEvent): Promise<void> {
    try {
      const { setSongRange } = await import('../js/library/song-change.ts')
      const db = this.db ?? (await (await import('../js/spaces/all-spaces.ts')).openDefaultSpace())
      await setSongRange(event.songUuid, event.range, db)
    } catch (error) {
      console.error('[SongInfoDialog] Could not save the range:', error)
      toast(t('toast-range-save-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this._saveRange(event) },
      })
      return
    }
    // (the song again, with its chart as saved)
    if (this._shown) void this._load.run(this._shown)
    const songId = this._shown?.[0] ?? ''
    this.dispatchEvent(
      new SongRangeChangedEvent(songId, event.range && formatRange(event.range, event.key))
    )
  }

  /** Open the dialog with already-loaded data (dev pages) */
  async showData({
    song,
    appearances = [],
    loading = false,
  }: {
    song: SongWithContent | null
    appearances?: Appearance[]
    loading?: boolean
  }): Promise<void> {
    this._load.abort()
    this._title = song?.title ?? ''
    this._data = { song, appearances, loading }
    await this._open()
  }

  close(): void {
    this._modal.value?.close()
  }

  async _open(): Promise<void> {
    await this.updateComplete
    this._modal.value?.show()
  }

  _renderVersions(song: SongWithContent) {
    return html`<song-versions
      .songId=${song.id}
      .db=${this.db}
      .openUuid=${this._openUuid}
      @song-versions:open=${(_: SongVersionOpenEvent) => this.close()}
      @song-versions:changed=${(event: SongVersionsChangedEvent) => {
        // (the song is gone: so is what the dialog shows)
        if (event.songDeleted) this.close()
      }}
    ></song-versions>`
  }

  #renderReset() {
    return html`<div class="reset">
      <p>${t(this.library ? 'song-reset-library-text' : 'song-reset-text')}</p>
      <button class="btn" type="button" @click=${() => this.dispatchEvent(new SongResetClickEvent())}>
        ${t('settings-reset')}
      </button>
    </div>`
  }

  _renderInfo({
    song = null,
    badge = null,
    appearances = [],
    songPlays = appearances.length,
    loading = false,
    melody = null,
    church = '',
  }: Partial<InfoData>) {
    const versions = song ? this._renderVersions(song) : ''
    return html`
      ${this._versionsFirst && versions ? html`<div class="first">${versions}</div>` : ''}
      <song-info
        .song=${song}
        .badge=${badge}
        .appearances=${appearances}
        .songPlays=${songPlays}
        .loading=${loading}
        .melody=${melody}
        .church=${church}
        @song-info:range-change=${(event: SongRangeChangeEvent) => this._saveRange(event)}
      ></song-info>
      ${
        song
          ? html`<song-structures .uuid=${song.uuid} .db=${this.db} ?editable=${this.library}></song-structures>
            ${this._versionsFirst ? '' : versions}
            <song-history .uuid=${song.uuid} .db=${this.db}></song-history>
            ${this.resettable ? this.#renderReset() : nothing}`
          : ''
      }
    `
  }

  override render() {
    return html`
      <app-modal ${ref(this._modal)} size="fullscreen" heading=${this._title || t('song-info-heading')}>
        ${
          this._data
            ? this._renderInfo(this._data)
            : this._load.render({
                initial: () => this._renderInfo({ loading: true }),
                pending: () => this._renderInfo({ loading: true }),
                complete: data => this._renderInfo(data),
                error: error => html`
                  <status-message
                    state="error"
                    message=${t('status-song-load-failed')}
                    .detail=${error instanceof Error ? error.message : ''}
                  ></status-message>
                `,
              })
        }
      </app-modal>
    `
  }
}

customElements.define('song-info-dialog', SongInfoDialog)

declare global {
  interface HTMLElementTagNameMap {
    'song-info-dialog': SongInfoDialog
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SongRangeChangedEvent.type]: SongRangeChangedEvent
    [SongResetClickEvent.type]: SongResetClickEvent
  }
}
