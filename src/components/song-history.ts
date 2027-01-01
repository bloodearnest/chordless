import { css, html, LitElement, nothing } from 'lit'
import type { ChordlessDB } from '../js/db.ts'
import {
  type HistoryEntry,
  type HistoryOfSong,
  libraryHistory,
  type SongThere,
} from '../js/library/library-history.ts'
import { openDefaultSpace } from '../js/spaces/all-spaces.ts'
import { getSpaceById } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import './chart-diff.ts'
import { libraryRootOf } from '../js/library/library-root.ts'
import { buttonStyles } from './shared-styles.ts'
import { SongVersionsChangedEvent } from './song-versions.ts'

/** What each kind of entry says: the messages are named here, so that the catalogue can be checked against the code */
const KIND_TEXT: Record<string, Parameters<typeof t>[0]> = {
  import: 'history-import',
  variant: 'history-version',
  edit: 'history-edit',
  regenerate: 'history-regenerate',
  rename: 'history-rename',
  default: 'history-default',
  delete: 'history-delete',
  restore: 'history-restore',
  revert: 'history-revert',
}

/* v8 ignore next 4 -- wiring to the real sync: the restore itself is tested */
async function pullFromWorker(spaceId: string): Promise<void> {
  const { syncSpaceDataFor } = await import('../js/sync/space-data-runtime.ts')
  await syncSpaceDataFor(spaceId, { trigger: 'manual' })
}

type Phase = 'none' | 'loading' | 'offline' | 'failed' | 'ready'

/**
 * A song's history in its info dialog: who changed it and when, a comparison of any earlier chart with the current one, and, for an
 * admin (or the owner of a Personal library), putting an earlier chart back, optionally keeping the current one as a version
 * (docs/LIBRARY_HISTORY.md, slice 2). Everyone in the library sees it; it needs a connection and shows nothing for a library kept on
 * this device alone.
 *
 * Usage:
 *   <song-history .uuid=${song.uuid} .db=${db}></song-history>
 *
 * Events:
 * @fires SongVersionsChangedEvent after the song was changed here (the page showing it looks again)
 */
export class SongHistory extends LitElement {
  static override properties = {
    uuid: { attribute: false },
    db: { attribute: false },
    pull: { attribute: false },
    _phase: { state: true },
    _history: { state: true },
    _comparing: { state: true },
    _charts: { state: true },
    _confirming: { state: true },
    _keep: { state: true },
    _busy: { state: true },
  }

  declare uuid: string
  declare db: ChordlessDB | null
  /** Brings the person's copy of the library up to date with the Worker, after a restore (the page shows the copy); the app's own sync by default */
  declare pull: ((spaceId: string) => Promise<void>) | null
  declare _phase: Phase
  declare _history: HistoryOfSong | null
  /** The entry being compared with the current version, and the two charts (current first) */
  declare _comparing: HistoryEntry | null
  declare _charts: [string, string] | null
  declare _confirming: boolean
  declare _keep: boolean
  declare _busy: boolean

  /** Where the song is on the Worker, and its space, once the history has been asked for (set before any button that uses them is drawn) */
  #song: SongThere | null = null
  #spaceId = ''

  constructor() {
    super()
    this.uuid = ''
    this.db = null
    this.pull = null
    this._phase = 'none'
    this._history = null
    this._comparing = null
    this._charts = null
    this._confirming = false
    this._keep = false
    this._busy = false
  }

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
        margin-top: 1rem;
      }
      h3 {
        margin: 0 0 0.5rem;
        font-size: var(--font-ui);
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
      .what {
        font-weight: 600;
      }
      .when,
      .detail,
      .note {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-top: 0.4rem;
      }
      .comparison {
        padding: 0.6rem 0;
      }
      .confirm {
        margin-top: 0.6rem;
        padding: 0.6rem;
        border: 1px solid var(--border-color);
        border-radius: 0.5em;
      }
      .confirm label {
        display: block;
        margin-top: 0.4rem;
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('uuid') || changed.has('db')) void this._load()
  }

  async _load(): Promise<void> {
    // (at once, before anything is waited for: what is pressed in a list about to be replaced would be lost)
    if (this._phase === 'ready') this._phase = 'loading'
    this._comparing = null
    this._charts = null
    this._confirming = false
    const db = this.db ?? (await openDefaultSpace())
    const root = libraryRootOf(await getSpaceById(db.spaceId))
    const song = root && this.uuid ? { root, songId: this.uuid } : null
    this.#song = song
    this.#spaceId = db.spaceId
    if (!song) {
      this._phase = 'none'
      return
    }
    if (!navigator.onLine) {
      this._phase = 'offline'
      return
    }
    this._phase = 'loading'
    try {
      this._history = await libraryHistory.list(song)
      this._phase = 'ready'
    } catch (error) {
      console.error('[SongHistory] Could not load the history:', error)
      this._phase = 'failed'
    }
  }

  /** The entry the song is at: the newest whose chart is the song's own */
  _currentEntry(): HistoryEntry | undefined {
    const history = this._history
    return history?.entries.find(entry => entry.contentHash === history.song.contentHash)
  }

  _who(entry: HistoryEntry): string {
    if (!entry.actor) return t('history-who-gone')
    if (entry.actor.me) return t('history-who-you')
    return entry.actor.name ?? t('history-who-someone')
  }

  _when(entry: HistoryEntry): string {
    return new Date(entry.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  }

  async _compare(entry: HistoryEntry): Promise<void> {
    const song = this.#song as SongThere
    const current = this._currentEntry()
    // (no entry is the song's own, so there is nothing to compare with)
    if (!current) return
    this._comparing = entry
    this._charts = null
    this._confirming = false
    try {
      const [now, before] = await Promise.all([
        libraryHistory.chart(song, current.id),
        libraryHistory.chart(song, entry.id),
      ])
      this._charts = [now, before]
    } catch (error) {
      this._comparing = null
      toast(t('history-load-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  _changed(deleted = false): void {
    this.dispatchEvent(new SongVersionsChangedEvent(deleted))
  }

  async _afterWrite(): Promise<void> {
    // (the person's own copy of the library is what the page shows: it takes the restored chart from the Worker)
    /* v8 ignore next -- the default is the app's own sync, which the tests replace */
    await (this.pull ?? pullFromWorker)(this.#spaceId).catch(() => undefined)
    this._changed()
    await this._load()
  }

  async _restore(entry: HistoryEntry, keepLabel: string | undefined): Promise<void> {
    const song = this.#song as SongThere
    const history = this._history as HistoryOfSong
    const wasAt = this._currentEntry() as HistoryEntry
    this._busy = true
    try {
      await libraryHistory.restore(song, entry.id, history.song.version, keepLabel)
      this._comparing = null
      this._confirming = false
      await this._afterWrite()
      toast(t('toast-history-restored'), {
        action: { label: t('toast-history-undo'), run: () => void this._undo(wasAt) },
      })
    } catch (error) {
      this._failed(error)
    } finally {
      this._busy = false
    }
  }

  /** Undo is a restore of the entry the song was at before: one more line in the history */
  async _undo(entry: HistoryEntry): Promise<void> {
    const song = this.#song as SongThere
    try {
      const fresh = await libraryHistory.list(song)
      await libraryHistory.restore(song, entry.id, fresh.song.version)
      await this._afterWrite()
    } catch (error) {
      this._failed(error)
    }
  }

  _failed(error: unknown): void {
    const status = (error as { status?: number }).status
    if (status === 409) {
      toast(t('toast-history-conflict'), { kind: 'error' })
      void this._load()
      return
    }
    toast(t('toast-history-restore-failed'), { kind: 'error', details: errorMessage(error) })
  }

  async _restoreSong(): Promise<void> {
    const song = this.#song as SongThere
    const history = this._history as HistoryOfSong
    this._busy = true
    try {
      await libraryHistory.restoreSong(song, history.song.version)
      await this._afterWrite()
      toast(t('toast-history-restored'))
    } catch (error) {
      this._failed(error)
    } finally {
      this._busy = false
    }
  }

  _submitRestore(event: Event, entry: HistoryEntry): void {
    event.preventDefault()
    const form = event.target as HTMLFormElement
    const label = (form.elements.namedItem('label') as HTMLInputElement | null)?.value.trim()
    void this._restore(entry, this._keep ? label || undefined : undefined)
  }

  _renderEntry(entry: HistoryEntry) {
    const history = this._history as HistoryOfSong
    const text = KIND_TEXT[entry.kind]
    const heading =
      entry.kind === 'baseline'
        ? t('history-baseline')
        : text
          ? t(text, { who: this._who(entry) })
          : entry.kind
    const detail =
      entry.kind === 'baseline'
        ? t('history-baseline-detail')
        : entry.summary.title
          ? t('history-rename-detail', entry.summary.title)
          : ''
    const deleted =
      entry.kind === 'delete' && entry === history.entries[0] && history.song.deletedAt
    return html`
      <li>
        <div class="what">${heading}</div>
        <div class="when">${this._when(entry)}</div>
        ${detail ? html`<div class="detail">${detail}</div>` : nothing}
        <div class="actions">
          ${
            entry.changedChart && entry.id !== this._currentEntry()?.id
              ? html`<button class="btn compare" ?disabled=${this._busy} @click=${() => this._compare(entry)}>${t('history-compare')}</button>`
              : nothing
          }
          ${
            deleted && history.mayRestore
              ? html`<button class="btn restore-song" ?disabled=${this._busy} @click=${() => this._restoreSong()}>${t('history-restore-song')}</button>`
              : nothing
          }
        </div>
        ${this._comparing === entry ? this._renderCompare(entry) : nothing}
      </li>
    `
  }

  _renderCompare(entry: HistoryEntry) {
    const history = this._history as HistoryOfSong
    const key = history.song.key
    return html`
      <div class="comparison">
        ${
          this._charts
            ? html`<chart-diff
              .charts=${this._charts}
              .keys=${[key, key]}
              .labels=${[
                { heading: t('history-current'), detail: '' },
                { heading: t('history-previous'), detail: this._when(entry) },
              ]}
            ></chart-diff>`
            : html`<div class="note">${t('history-loading')}</div>`
        }
        ${
          this._confirming
            ? html`<form class="confirm" @submit=${(event: Event) => this._submitRestore(event, entry)}>
              <strong>${t('history-confirm-heading')}</strong>
              <div class="note">${t('history-confirm-message')}</div>
              <label>
                <input type="checkbox" name="keep" .checked=${this._keep} @change=${(
                  event: Event
                ) => {
                  this._keep = (event.target as HTMLInputElement).checked
                }} />
                ${t('history-keep')}
              </label>
              ${
                this._keep
                  ? html`<label>${t('history-keep-name')}
                    <input type="text" name="label" required maxlength="200"
                      .value=${t('history-keep-label', {
                        who: this._who(history.entries[0]),
                        date: new Date().toLocaleDateString(undefined, { dateStyle: 'medium' }),
                      })} />
                  </label>`
                  : nothing
              }
              <div class="actions">
                <button class="btn" type="button" @click=${() => {
                  this._confirming = false
                }}>${t('action-cancel')}</button>
                <button class="btn primary confirm-restore" type="submit" ?disabled=${this._busy}>${t('history-restore-button')}</button>
              </div>
            </form>`
            : html`<div class="actions">
              <button class="btn close" @click=${() => {
                this._comparing = null
              }}>${t('history-close')}</button>
              ${
                history.mayRestore && this._charts
                  ? html`<button class="btn primary restore" @click=${() => {
                      this._confirming = true
                    }}>${t('history-restore-chart')}</button>`
                  : nothing
              }
            </div>`
        }
      </div>
    `
  }

  override render() {
    if (this._phase === 'none') return nothing
    const body =
      this._phase === 'offline'
        ? html`<div class="note">${t('history-offline')}</div>`
        : this._phase === 'loading'
          ? html`<div class="note">${t('history-loading')}</div>`
          : this._phase === 'failed'
            ? html`<div class="note">${t('history-load-failed')}</div>`
            : this._history?.entries.length
              ? html`<ul>${this._history.entries.map(entry => this._renderEntry(entry))}</ul>`
              : html`<div class="note">${t('history-empty')}</div>`
    return html`
      <section aria-labelledby="history-heading">
        <h3 id="history-heading">${t('history-heading')}</h3>
        ${body}
      </section>
    `
  }
}

customElements.define('song-history', SongHistory)

declare global {
  interface HTMLElementTagNameMap {
    'song-history': SongHistory
  }
}
