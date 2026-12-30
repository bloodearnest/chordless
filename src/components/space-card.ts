import { css, html, LitElement, nothing } from 'lit'
import type { SignInState } from '../js/account/google-auth.ts'
import type { Space } from '../js/data-types.ts'
import { TEAM_COLOURS } from '../js/spaces/colour.ts'
import { onChordless } from '../js/spaces/space.ts'
import { spaceKind, spaceRole, spaceTitle } from '../js/spaces/space-label.ts'
import { type SpaceSummary, summaryOf } from '../js/spaces/space-summary.ts'
import { formatSyncTime, lastSyncOf } from '../js/sync/last-sync.ts'
import { syncSpaceNow } from '../js/sync/space-sync.ts'
import { t } from '../js/text.ts'
import { formatBytes } from '../js/utils/bytes.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import { buttonStyles, spinnerStyles } from './shared-styles.ts'
import './song-sync-progress.ts'

/** A space was synced from its card: the page may want to read its list again (a space can be renamed by it) */
export class SpaceSyncedEvent extends Event {
  static readonly type = 'space-card:synced'
  constructor() {
    super(SpaceSyncedEvent.type, { bubbles: true, composed: true })
  }
}

/** A person asked to make this space the default (docs/CHURCHES.md, "The default"): the page keeps it */
export class SpaceDefaultEvent extends Event {
  static readonly type = 'space-card:default'
  readonly spaceId: string
  constructor(spaceId: string) {
    super(SpaceDefaultEvent.type, { bubbles: true, composed: true })
    this.spaceId = spaceId
  }
}

/** A person chose the colour of this space's setlists (`colour`, a `#rrggbb`), or took the choice back (null) */
export class SpaceColourEvent extends Event {
  static readonly type = 'space-card:colour'
  readonly spaceId: string
  readonly colour: string | null
  constructor(spaceId: string, colour: string | null) {
    super(SpaceColourEvent.type, { bubbles: true, composed: true })
    this.spaceId = spaceId
    this.colour = colour
  }
}

/** A person asked for this space's data (export, import, reset, delete): the page shows it in a dialogue */
export class SpaceDataEvent extends Event {
  static readonly type = 'space-card:data'
  readonly spaceId: string
  constructor(spaceId: string) {
    super(SpaceDataEvent.type, { bubbles: true, composed: true })
    this.spaceId = spaceId
  }
}

/** A person asked to manage this space's users: the page goes to the space's own page */
export class SpaceManageEvent extends Event {
  static readonly type = 'space-card:manage'
  readonly spaceId: string
  constructor(spaceId: string) {
    super(SpaceManageEvent.type, { bubbles: true, composed: true })
    this.spaceId = spaceId
  }
}

/**
 * One space on the Account and Teams page (docs/ACCOUNT.md): its name, with what kind it is (and
 * the person's role in a Team) as labels on the right, how big it is, when it last synced, and the
 * things done most: switch to it, sync it. Its data (export and import)
 * is under "Manage", which opens the space's own page (space-page.ts).
 */
export class SpaceCard extends LitElement {
  static override properties = {
    space: { attribute: false },
    isDefault: { type: Boolean },
    several: { type: Boolean },
    colour: { attribute: false },
    signIn: { attribute: false },
    _summary: { state: true },
    _syncing: { state: true },
    _progress: { state: true },
    _error: { state: true },
    _syncedAt: { state: true },
  }

  declare space: Space
  /** Whether this is the default space, which is the first tab and where imports from outside go */
  declare isDefault: boolean
  /** Whether the device has more than one space: with one there is no default to choose */
  declare several: boolean
  /** The colour its setlists are tagged with now (the one chosen, else the palette's) */
  declare colour: string | null
  /** How the person is signed in, or null while that is not known yet */
  declare signIn: SignInState | null
  declare _summary: SpaceSummary | null
  declare _syncing: boolean
  declare _progress: string
  declare _error: string
  declare _syncedAt: string | null

  static override styles = [
    buttonStyles,
    spinnerStyles,
    css`
      :host {
        display: block;
      }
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
      .head {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        flex-wrap: wrap;
      }
      .title { font-weight: 600; font-size: var(--font-ui); overflow-wrap: anywhere; }
      .chip {
        font-size: var(--font-ui-small);
        padding: 0.1rem 0.6rem;
        border: 1px solid var(--panel-border, var(--tint, #ccc));
        border-radius: 999px;
        opacity: 0.85;
      }
      .colour { display: flex; align-items: center; gap: 0.5rem; font-size: var(--font-ui-small); }
      .colour input { width: 2.75rem; height: 2.75rem; padding: 0; border: none; background: none; cursor: pointer; }
      .line { font-size: var(--font-ui-small); opacity: 0.8; margin: 0; }
      .line.error { color: var(--color-danger, #e74c3c); opacity: 1; }
      .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.25rem; }
    `,
  ]

  constructor() {
    super()
    this.signIn = null
    this.colour = null
    this._summary = null
    this._syncing = false
    this._progress = ''
    this._error = ''
    this._syncedAt = null
  }

  #tick: ReturnType<typeof setInterval> | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    // (the space syncs by itself every minute: the time shown follows it)
    this.#tick = setInterval(this._readSyncedAt, 15_000)
  }

  /** Read again when the space last synced (it syncs by itself, so this is not only when a button was pressed) */
  _readSyncedAt = (): void => {
    if (!this._syncing) this._syncedAt = lastSyncOf(this.space.id)
  }

  override disconnectedCallback(): void {
    clearInterval(this.#tick)
    super.disconnectedCallback()
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('space')) {
      this._syncedAt = lastSyncOf(this.space.id)
      void this._loadSummary()
    }
  }

  async _loadSummary(): Promise<void> {
    const id = this.space.id
    const summary = await summaryOf(id)
    if (id === this.space.id) this._summary = summary
  }

  /** Every space syncs through the Worker */
  get _isPersonal(): boolean {
    return !this.space.team
  }

  /** Whether syncing can be done now: for someone signed in, a space on Chordless, or a Personal one that moves there by itself at its first sync */
  get _canSync(): boolean {
    return (onChordless(this.space) || this._isPersonal) && this.signIn === 'signed-in'
  }

  /** Sync the space with Chordless (a test gives its own: the real one needs the account and the Worker) */
  syncSpace: (space: Space) => Promise<string> = syncSpaceNow

  async _sync(): Promise<void> {
    if (this._syncing) return
    this._syncing = true
    this._error = ''
    this._progress = t('space-sync-starting')
    try {
      this._syncedAt = await this.syncSpace(this.space)
      this.dispatchEvent(new SpaceSyncedEvent())
      void this._loadSummary()
    } catch (error) {
      console.error('[SpaceCard] Sync failed:', error)
      this._error = failedWith(
        error,
        t('space-sync-failed', { reason: errorMessage(error) }),
        t('space-sync-failed-plain')
      )
    } finally {
      this._syncing = false
      this._progress = ''
    }
  }

  /** The line about syncing: when it last did, or what stands in the way */
  _syncLine(): string {
    switch (this.signIn) {
      case null:
        return ''
      case 'signed-out':
        return t('space-sync-sign-in')
    }
    return this._syncedAt
      ? t('space-synced', { when: formatSyncTime(this._syncedAt) })
      : t('space-not-synced')
  }

  override render() {
    const space = this.space
    const kind = spaceKind(space)
    const role = spaceRole(space)
    const summary = this._summary
    return html`
      <div class="card">
        <div class="head">
          <span class="title">${spaceTitle(space)}</span>
          ${kind ? html`<span class="chip">${kind}</span>` : nothing}
          ${role ? html`<span class="chip">${role}</span>` : nothing}
          ${this.several && this.isDefault ? html`<span class="chip default">${t('space-default')}</span>` : nothing}
        </div>
        <p class="line">
          ${
            summary
              ? t('space-summary', {
                  songs: summary.songs,
                  setlists: summary.setlists,
                  size: formatBytes(summary.bytes),
                })
              : '…'
          }
        </p>
        ${
          this._isPersonal
            ? html`<label class="colour">${t('space-colour')}
              <input type="color" name="colour" .value=${this.colour ?? TEAM_COLOURS[0]} @change=${(event: Event) => this.dispatchEvent(new SpaceColourEvent(space.id, (event.target as HTMLInputElement).value))}>
              ${
                space.colour
                  ? html`<button type="button" class="btn use-default" @click=${(event: Event) => {
                      event.preventDefault()
                      this.dispatchEvent(new SpaceColourEvent(space.id, null))
                    }}>${t('space-colour-default')}</button>`
                  : nothing
              }
            </label>`
            : nothing
        }
        ${space.ccliLicence ? html`<p class="line">${t('space-ccli', { licence: space.ccliLicence })}</p>` : nothing}
        <song-sync-progress restore .spaceIds=${[this.space.id]}>
          <p class="line ${this._error ? 'error' : ''}" role=${this._error ? 'alert' : nothing}>
            ${
              this._syncing
                ? html`<span class="spinner"></span> ${this._progress}`
                : this._error || this._syncLine()
            }
          </p>
        </song-sync-progress>
        <div class="actions">
          ${
            this._canSync
              ? html`<button class="btn primary" id="sync" ?disabled=${this._syncing} @click=${this._sync}>
                ${t('action-sync')}
              </button>`
              : nothing
          }
          ${
            this._isPersonal
              ? nothing
              : html`<button class="btn" id="manage" @click=${() => this.dispatchEvent(new SpaceManageEvent(space.id))}>
                ${t('action-manage-users')}
              </button>`
          }
          <button class="btn" id="manage-data" @click=${() => this.dispatchEvent(new SpaceDataEvent(space.id))}>
            ${t('action-manage-data')}
          </button>
          ${
            this.several && !this.isDefault
              ? html`<button class="btn" id="make-default" @click=${() => this.dispatchEvent(new SpaceDefaultEvent(space.id))}>
                ${t('action-make-default')}
              </button>`
              : nothing
          }
        </div>
      </div>
    `
  }
}
customElements.define('space-card', SpaceCard)

declare global {
  interface HTMLElementTagNameMap {
    'space-card': SpaceCard
  }
}
