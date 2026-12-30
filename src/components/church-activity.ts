import { css, html, LitElement, nothing } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import { openSpace } from '../js/db.ts'
import {
  type ActivityItem,
  churchActivity,
  KIND_GROUPS,
  type KindGroup,
} from '../js/spaces/church-activity.ts'
import { type ChurchMember, churchClient } from '../js/spaces/church-client.ts'
import { listSpaces } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import { buttonStyles } from './shared-styles.ts'
import type { SongInfoDialog } from './song-info-dialog.ts'
import './song-info-dialog.ts'

/** What each kind of item says: the messages are named here so the catalogue can be checked against the code */
const KIND_TEXT: Record<string, Parameters<typeof t>[0]> = {
  import: 'activity-import',
  variant: 'activity-variant',
  edit: 'activity-edit',
  regenerate: 'activity-regenerate',
  rename: 'activity-rename',
  default: 'activity-default',
  delete: 'activity-delete',
  restore: 'activity-restore',
  revert: 'activity-revert',
  invited: 'activity-invited',
  joined: 'activity-joined',
  removed: 'activity-removed',
  left: 'activity-left',
}
const ROLE_TEXT: Record<string, Parameters<typeof t>[0]> = {
  admin: 'activity-role-admin',
  writer: 'activity-role-writer',
  reader: 'activity-role-reader',
}
const GROUP_TEXT: Record<KindGroup, Parameters<typeof t>[0]> = {
  all: 'activity-kind-all',
  imports: 'activity-kind-imports',
  edits: 'activity-kind-edits',
  deletions: 'activity-kind-deletions',
  people: 'activity-kind-people',
}

type Phase = 'loading' | 'offline' | 'failed' | 'ready'
type BatchSongs = { uuid: string; songId: string | null; title: string | null }[]

/**
 * What changed in a church's library, newest first (docs/LIBRARY_HISTORY.md, slice 3), for every member of the church: who did what to
 * which song and when. An import of many songs is one line that opens to list them. A song opens its info, on its History, where an
 * admin compares and restores. It can be filtered by what changed, by whom and by song; the items newer than what the person has read
 * (on any of their devices) are marked, and showing the feed marks them read.
 *
 * Usage:
 *   <church-activity .churchId=${id}></church-activity>
 */
export class ChurchActivity extends LitElement {
  static override properties = {
    churchId: { attribute: false },
    _phase: { state: true },
    _items: { state: true },
    _more: { state: true },
    _group: { state: true },
    _person: { state: true },
    _song: { state: true },
    _people: { state: true },
    _opened: { state: true },
    _batchSongs: { state: true },
    _busy: { state: true },
  }

  declare churchId: string
  declare _phase: Phase
  declare _items: ActivityItem[]
  declare _more: boolean
  declare _group: KindGroup
  declare _person: string
  declare _song: string
  declare _people: ChurchMember[]
  /** The import that is open, and its songs once they have come */
  declare _opened: string | null
  declare _batchSongs: BatchSongs | null
  declare _busy: boolean

  /** How far the person had read when the page opened: what is newer than it, and not theirs, is new, and stays marked for this visit */
  #since: string | null = null
  #sinceKnown = false
  /** Counts the lists asked for: what is answered for one before, with other filters or of another church, is not shown */
  #asked = 0
  #dialog = createRef<SongInfoDialog>()

  constructor() {
    super()
    this.churchId = ''
    this._phase = 'loading'
    this._items = []
    this._more = false
    this._group = 'all'
    this._person = ''
    this._song = ''
    this._people = []
    this._opened = null
    this._batchSongs = null
    this._busy = false
  }

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-bottom: 1rem;
      }
      .filters label {
        display: grid;
        font-size: var(--font-ui-small);
        gap: 0.2rem;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      li {
        padding: 0.7rem 0.6rem;
        border-bottom: 1px solid var(--border-color);
      }
      li.new {
        background: var(--tint-info, rgba(30, 100, 200, 0.08));
      }
      .what {
        font-weight: 600;
      }
      .when,
      .detail,
      .note {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .since {
        margin: 0.5rem 0;
        font-weight: 700;
        font-size: var(--font-ui-small);
        color: var(--color-warning, #b24a00);
        border-bottom: 2px solid currentColor;
      }
      .song {
        background: none;
        border: 0;
        padding: 0;
        min-height: 44px;
        color: var(--link-color, #1d4f91);
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
      }
      .batch {
        margin: 0.4rem 0 0;
      }
      .more {
        margin-top: 1rem;
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('churchId') && this.churchId) void this._start()
  }

  async _start(): Promise<void> {
    const { churchId } = this
    this.#sinceKnown = false
    // (the people to filter by: names only, as any member sees them; the feed itself is there without them)
    churchClient
      .members(churchId)
      .then(people => {
        if (churchId === this.churchId) this._people = people
      })
      .catch(() => undefined)
    await this._load()
  }

  /** The first page, for the filters as they are now; with none, what this device has now shown is marked seen */
  async _load(): Promise<void> {
    const asked = ++this.#asked
    this._opened = null
    this._batchSongs = null
    this._busy = false
    if (!navigator.onLine) {
      this._phase = 'offline'
      return
    }
    this._phase = 'loading'
    try {
      const page = await churchActivity.list(this.churchId, this._query())
      if (asked !== this.#asked) return
      this._items = page.items
      this._more = page.more
      this._phase = 'ready'
      if (!this.#sinceKnown) {
        this.#since = page.seen
        this.#sinceKnown = true
      }
      // (the unfiltered feed, as far as it has been shown: the same on the person's other devices)
      if (this._unfiltered() && page.items[0])
        void churchActivity.markSeen(this.churchId, page.items[0].id).catch(() => undefined)
    } catch (error) {
      if (asked !== this.#asked) return
      console.error('[ChurchActivity] Could not load the activity:', error)
      this._phase = 'failed'
    }
  }

  _unfiltered(): boolean {
    return this._group === 'all' && !this._person && !this._song
  }

  _query(before?: string) {
    return { group: this._group, person: this._person, song: this._song, before }
  }

  async _older(): Promise<void> {
    // (there is an older page only after a page with items)
    const last = this._items.at(-1) as ActivityItem
    const asked = this.#asked
    this._busy = true
    try {
      const page = await churchActivity.list(this.churchId, this._query(last.id))
      if (asked !== this.#asked) return
      this._items = [...this._items, ...page.items]
      this._more = page.more
    } catch (error) {
      if (asked === this.#asked)
        toast(t('activity-failed'), { kind: 'error', details: errorMessage(error) })
    } finally {
      if (asked === this.#asked) this._busy = false
    }
  }

  async _toggleBatch(item: ActivityItem): Promise<void> {
    if (this._opened === item.batch) {
      this._opened = null
      return
    }
    this._opened = item.batch
    this._batchSongs = null
    try {
      const songs = await churchActivity.batch(this.churchId, item.batch as string)
      // (another may have been opened while this was asked)
      if (this._opened === item.batch) this._batchSongs = songs
    } catch (error) {
      if (this._opened !== item.batch) return
      this._opened = null
      toast(t('activity-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  /** The song's info, on its History, from this device's copy of the church's library (the first of the church's teams it has) */
  async _openSong(songId: string | null, title: string | null): Promise<void> {
    if (!songId) return
    const space = (await listSpaces()).find(each => each.team?.churchId === this.churchId)
    const dialog = this.#dialog.value as SongInfoDialog
    dialog.db = space ? await openSpace(space.id) : null
    await dialog.show(songId, { title: title ?? '' })
  }

  _who(item: ActivityItem): string {
    if (!item.actor) return t('history-who-gone')
    if (item.actor.me) return t('history-who-you')
    return item.actor.name ?? t('history-who-someone')
  }

  _when(item: ActivityItem): string {
    return new Date(item.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  }

  _isNew(item: ActivityItem): boolean {
    return (this.#since === null || item.id > this.#since) && !item.actor?.me
  }

  /** A person a change was about, as the feed says them */
  _subject(item: ActivityItem): string {
    if (item.kind === 'invited') return item.summary.email ?? t('activity-someone')
    if (!item.subject) return t('activity-person-gone')
    if (item.subject.me) return t('activity-you')
    return item.subject.name ?? t('activity-person-member')
  }

  _heading(item: ActivityItem): string {
    const who = this._who(item)
    if (item.batch && item.count > 1) return t('activity-import-many', { who, count: item.count })
    const text = KIND_TEXT[item.kind]
    if (!text) return item.kind
    // (a change to the church's people, which is about a person and not a song)
    if (!item.song && ['invited', 'joined', 'removed', 'left'].includes(item.kind))
      return t(text, {
        who,
        person: this._subject(item),
        role: t(ROLE_TEXT[item.summary.role ?? ''] ?? 'activity-role-reader'),
      })
    return t(text, { who, title: item.song?.title ?? t('activity-song-gone') })
  }

  _renderItem(item: ActivityItem) {
    const song = item.song
    const batch = Boolean(item.batch && item.count > 1)
    const detail = item.summary.title
      ? `“${item.summary.title.from}” → “${item.summary.title.to}”`
      : ''
    return html`
      <li class=${this._isNew(item) ? 'new' : ''}>
        <div class="what">${this._heading(item)}</div>
        <div class="when">${this._when(item)}</div>
        ${detail ? html`<div class="detail">${detail}</div>` : nothing}
        ${
          batch
            ? html`<button class="btn open-batch" @click=${() => this._toggleBatch(item)}>${this._opened === item.batch ? t('activity-close') : t('activity-open')}</button>
              ${
                this._opened === item.batch && this._batchSongs
                  ? html`<ul class="batch">${this._batchSongs.map(each => html`<li><button class="song" @click=${() => this._openSong(each.songId, each.title)}>${each.title ?? t('activity-song-gone')}</button></li>`)}</ul>`
                  : nothing
              }`
            : song?.songId
              ? html`<button class="song" @click=${() => this._openSong(song.songId, song.title)}>${song.title ?? t('activity-song-gone')}</button>`
              : nothing
        }
      </li>
    `
  }

  _renderFilters() {
    return html`<div class="filters">
      <label>${t('activity-filter-kind')}
        <select name="kind" @change=${(event: Event) => {
          this._group = (event.target as HTMLSelectElement).value as KindGroup
          void this._load()
        }}>
          ${(Object.keys(KIND_GROUPS) as KindGroup[]).map(group => html`<option value=${group} ?selected=${group === this._group}>${t(GROUP_TEXT[group])}</option>`)}
        </select>
      </label>
      <label>${t('activity-filter-person')}
        <select name="person" @change=${(event: Event) => {
          this._person = (event.target as HTMLSelectElement).value
          void this._load()
        }}>
          <option value="">${t('activity-person-all')}</option>
          ${this._people.map(person => html`<option value=${person.id} ?selected=${person.id === this._person}>${person.name ?? person.email ?? t('history-who-someone')}</option>`)}
        </select>
      </label>
      <label>${t('activity-filter-song')}
        <input type="search" name="song" maxlength="40" placeholder=${t('activity-song-search')} .value=${this._song} @change=${(
          event: Event
        ) => {
          this._song = (event.target as HTMLInputElement).value.trim()
          void this._load()
        }} />
      </label>
    </div>`
  }

  _renderList() {
    if (this._items.length === 0)
      return html`<div class="note">${t(this._unfiltered() ? 'activity-empty' : 'activity-no-match')}</div>`
    const fresh = this._items.filter(item => this._isNew(item)).length
    return html`
      ${fresh ? html`<div class="since">${t('activity-new-since', { count: fresh })}</div>` : nothing}
      <ul>${this._items.map(item => this._renderItem(item))}</ul>
      ${this._more ? html`<button class="btn more" ?disabled=${this._busy} @click=${() => this._older()}>${t('activity-more')}</button>` : nothing}
    `
  }

  override render() {
    const body =
      this._phase === 'offline'
        ? html`<div class="note">${t('activity-offline')}</div>`
        : this._phase === 'failed'
          ? html`<div class="note">${t('activity-failed')}</div>`
          : html`${this._renderFilters()}${this._phase === 'loading' ? html`<div class="note">${t('activity-loading')}</div>` : this._renderList()}`
    return html`
      <a href="/account/church/${encodeURIComponent(this.churchId)}">${t('activity-back')}</a>
      ${body}
      <song-info-dialog ${ref(this.#dialog)}></song-info-dialog>
    `
  }
}

customElements.define('church-activity', ChurchActivity)

declare global {
  interface HTMLElementTagNameMap {
    'church-activity': ChurchActivity
  }
}
