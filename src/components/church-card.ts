import { css, html, LitElement, nothing } from 'lit'
import type { Space } from '../js/data-types.ts'
import { spaceRole } from '../js/spaces/space-label.ts'
import { type SpaceSummary, summaryOf } from '../js/spaces/space-summary.ts'
import { formatSyncTime, lastSyncOf } from '../js/sync/last-sync.ts'
import { syncSpaceNow } from '../js/sync/space-sync.ts'
import { t } from '../js/text.ts'
import { formatBytes } from '../js/utils/bytes.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import { buttonStyles, spinnerStyles } from './shared-styles.ts'
import { SpaceDefaultEvent, SpaceSyncedEvent } from './space-card.ts'
import './song-sync-progress.ts'

/**
 * A church on the Account page (docs/CHURCHES.md): its name, what the person is in it, each of their teams with how many
 * setlists it has and which is the default, how much there is, when it last synced, Sync (every team of it), and Open, to the
 * church's own page. A church is one library whichever of its teams are on this device; a team is a name and its setlists.
 *
 * @fires SpaceDefaultEvent - a team was made the default
 * @fires SpaceSyncedEvent - the church was synced
 */
export class ChurchCard extends LitElement {
  static override properties = {
    spaces: { attribute: false },
    signIn: { attribute: false },
    defaultId: { attribute: false },
    _summaries: { state: true },
    _syncing: { state: true },
    _error: { state: true },
    _syncedAt: { state: true },
  }

  /** The teams of the church on this device: the spaces they are kept in */
  declare spaces: Space[]
  declare signIn: string | null
  /** The id of the default space (docs/CHURCHES.md, "The default") */
  declare defaultId: string | null
  declare _summaries: Map<string, SpaceSummary>
  declare _syncing: boolean
  declare _error: string
  declare _syncedAt: string | null

  /** Sync one team of the church (a test gives its own: the real one needs the account and the Worker) */
  syncSpace: (space: Space) => Promise<string> = syncSpaceNow

  static override styles = [
    buttonStyles,
    spinnerStyles,
    css`
      :host { display: block; }
      .card {
        border: 1px solid var(--panel-border, var(--tint, #ccc));
        background: var(--panel-bg, #f5f6f7);
        border-radius: 8px;
        padding: 1rem 1.25rem;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        color: var(--text-color, #1a1a1a);
      }
      .head { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
      .title { font-weight: 600; font-size: var(--font-ui); overflow-wrap: anywhere; }
      .chip {
        font-size: var(--font-ui-small);
        padding: 0.1rem 0.6rem;
        border: 1px solid var(--panel-border, var(--tint, #ccc));
        border-radius: 999px;
        opacity: 0.85;
      }
      .teams {
        list-style: none; margin: 0; padding: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: center;
        gap: 0.35rem 0.75rem;
      }
      .team { display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; align-items: center; }
      .team .btn { padding: 0.15rem 0.6rem; min-height: 0; font-size: var(--font-ui-small); justify-self: end; }
      .team .chip { justify-self: end; }
      .team .name { overflow-wrap: anywhere; }
      .team .name { font-weight: 500; }
      .team .count { font-size: var(--font-ui-small); opacity: 0.75; }
      .line { font-size: var(--font-ui-small); opacity: 0.8; margin: 0; }
      .line.error { color: var(--color-danger, #e74c3c); opacity: 1; }
      .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.25rem; }
      a.btn { text-decoration: none; }
    `,
  ]

  constructor() {
    super()
    this.spaces = []
    this.signIn = null
    this.defaultId = null
    this._summaries = new Map()
    this._syncing = false
    this._error = ''
    this._syncedAt = null
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('spaces')) {
      this._syncedAt = this.#leastRecentSync()
      void this.#loadSummaries()
    }
  }

  /** The oldest of the teams' last syncs, or none if any has never synced */
  #leastRecentSync(): string | null {
    const times = this.spaces.map(space => lastSyncOf(space.id))
    return times.every(Boolean) ? ([...times].sort()[0] as string) : null
  }

  async #loadSummaries(): Promise<void> {
    const spaces = this.spaces
    try {
      const summaries = new Map(
        await Promise.all(spaces.map(async space => [space.id, await summaryOf(space.id)] as const))
      )
      if (spaces === this.spaces) this._summaries = summaries
      /* v8 ignore next 4 -- a team taken off this device while it was read: what was shown stands */
    } catch (error) {
      console.warn('[ChurchCard] Could not count what the church holds:', error)
    }
  }

  get _churchId(): string {
    return (this.spaces[0].team as NonNullable<Space['team']>).churchId as string
  }

  get _name(): string {
    const first = this.spaces[0]
    return (first.team as NonNullable<Space['team']>).churchName || first.name
  }

  /** Whether syncing can be done now: the person is signed in */
  get _canSync(): boolean {
    return this.signIn === 'signed-in'
  }

  async _sync(): Promise<void> {
    if (this._syncing) return
    this._syncing = true
    this._error = ''
    try {
      for (const space of this.spaces) await this.syncSpace(space)
      this._syncedAt = this.#leastRecentSync()
      this.dispatchEvent(new SpaceSyncedEvent())
      void this.#loadSummaries()
    } catch (error) {
      console.error('[ChurchCard] Sync failed:', error)
      this._error = failedWith(
        error,
        t('space-sync-failed', { reason: errorMessage(error) }),
        t('space-sync-failed-plain')
      )
    } finally {
      this._syncing = false
    }
  }

  /** The line about syncing: when it last did, or what stands in the way */
  _syncLine(): string {
    if (this.signIn === null) return ''
    if (this.signIn === 'signed-out') return t('space-sync-sign-in')
    return this._syncedAt
      ? t('space-synced', { when: formatSyncTime(this._syncedAt) })
      : t('space-not-synced')
  }

  override render() {
    const spaces = this.spaces
    // (the church's songs are its library's, the same whichever team they are read through)
    const songs = Math.max(0, ...[...this._summaries.values()].map(summary => summary.songs))
    const bytes = [...this._summaries.values()].reduce((sum, summary) => sum + summary.bytes, 0)
    const role = spaceRole(spaces[0])
    return html`
      <div class="card" data-church=${this._churchId}>
        <div class="head">
          <span class="title">${this._name}</span>
          <span class="chip">${role}</span>
        </div>
        <ul class="teams">
          ${spaces.map(space => {
            const summary = this._summaries.get(space.id)
            return html`<li class="team" data-team=${space.id}>
              <span class="name">${space.name}</span>
              <span class="count">${summary ? t('church-card-setlists', { count: summary.setlists }) : ''}</span>
              ${
                space.id === this.defaultId
                  ? html`<span class="chip default">${t('space-default')}</span>`
                  : spaces.length > 1 || this.defaultId
                    ? html`<button class="btn make-default" @click=${() => this.dispatchEvent(new SpaceDefaultEvent(space.id))}>${t('action-make-default')}</button>`
                    : nothing
              }
            </li>`
          })}
        </ul>
        <p class="line">${
          this._summaries.size ? t('church-card-songs', { songs, size: formatBytes(bytes) }) : '…'
        }</p>
        <song-sync-progress restore .spaceIds=${spaces.map(
          space => space.id
        )}><p class="line ${this._error ? 'error' : ''}" role=${this._error ? 'alert' : nothing}>
            ${this._syncing ? html`<span class="spinner"></span>` : this._error || this._syncLine()}
          </p>
        </song-sync-progress>
        <div class="actions">
          ${
            this._canSync
              ? html`<button class="btn primary" id="sync" ?disabled=${this._syncing} @click=${this._sync}>${t('action-sync')}</button>`
              : nothing
          }
          <a class="btn" id="open" href="/account/church/${encodeURIComponent(this._churchId)}">${t('church-card-open')}</a>
        </div>
      </div>
    `
  }
}
customElements.define('church-card', ChurchCard)

declare global {
  interface HTMLElementTagNameMap {
    'church-card': ChurchCard
  }
}
