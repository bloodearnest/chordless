import { css, html, LitElement, nothing } from 'lit'
import { createRef, ref } from 'lit/directives/ref.js'
import type { Space } from '../js/data-types.ts'
import type { DriveState, SignInState } from '../js/google-auth.ts'
import { formatSyncTime, lastSyncOf } from '../js/last-sync.ts'
import { onChordless } from '../js/space.ts'
import { trashMovedSpaceDriveFiles } from '../js/space-deletion.ts'
import { spaceKind, spaceRole, spaceTitle } from '../js/space-label.ts'
import { type SpaceSummary, summaryOf } from '../js/space-summary.ts'
import { syncSpaceNow } from '../js/space-sync.ts'
import { t } from '../js/text.ts'
import { formatBytes } from '../js/utils/bytes.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles, spinnerStyles } from './shared-styles.ts'

/** A space was synced from its card: the page may want to read its list again (a space can be renamed by it) */
export class SpaceSyncedEvent extends Event {
  static readonly type = 'space-card:synced'
  constructor() {
    super(SpaceSyncedEvent.type, { bubbles: true, composed: true })
  }
}

/** A person asked to make this space the default (docs/SPACES.md, "Presenting spaces"): the page keeps it */
export class SpaceDefaultEvent extends Event {
  static readonly type = 'space-card:default'
  readonly spaceId: string
  constructor(spaceId: string) {
    super(SpaceDefaultEvent.type, { bubbles: true, composed: true })
    this.spaceId = spaceId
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
 * things done most: switch to it, sync it. Its data (export and import, resetting from Drive, delete)
 * is under "Manage", which opens the space's own page (space-page.ts).
 */
export class SpaceCard extends LitElement {
  static override properties = {
    space: { attribute: false },
    isDefault: { type: Boolean },
    several: { type: Boolean },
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
      .line { font-size: var(--font-ui-small); opacity: 0.8; margin: 0; }
      .line.error { color: var(--color-danger, #e74c3c); opacity: 1; }
      .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.25rem; }
    `,
  ]

  constructor() {
    super()
    this.signIn = null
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

  /** A Personal space syncs through the account's Google Drive; a Team's through the Worker */
  get _isPersonal(): boolean {
    return !this.space.team
  }

  /** Whether syncing can be done now: for someone signed in, a space on Chordless, or a Personal one that moves there by itself at its first sync */
  get _canSync(): boolean {
    return (onChordless(this.space) || this._isPersonal) && this.signIn === 'signed-in'
  }

  _confirmModal = createRef<AppModal>()

  /** Sync the space with Chordless (a test gives its own: the real one needs the account and the Worker) */
  syncSpace: (space: Space) => Promise<string> = syncSpaceNow

  /** Put the Drive files a moved space left in the Drive bin (a test gives its own) */
  trashDriveFiles: (space: Space) => Promise<void> = trashMovedSpaceDriveFiles

  /** Ask the person to confirm something that cannot be undone; true if they do */
  async _confirm(heading: string, message: string, confirmLabel: string): Promise<boolean> {
    const modal = this._confirmModal.value as AppModal
    modal.heading = heading
    modal.message = message
    modal.confirmLabel = confirmLabel
    await this.updateComplete
    await modal.updateComplete
    return modal.ask()
  }

  /** A moved space whose old Drive files are still there: they can be deleted (Google is asked for Drive then, if it was not given) */
  get _canDeleteDriveFiles(): boolean {
    return Boolean(this.space.server && this.space.rootRef && this.signIn === 'signed-in')
  }

  /** The account's Drive connection, asked when its files are to be deleted (a test gives its own) */
  /* v8 ignore next 2 -- the real account's: getDriveState is tested in google-auth.test.ts */
  driveState: () => Promise<DriveState> = async () =>
    (await import('../js/google-auth.ts')).getDriveState()

  /** Ask Google for Drive, as a sign-in without it has none (a test gives its own: the real one opens Google's window) */
  /* v8 ignore next 2 -- Google's own window */
  connectDrive: () => Promise<unknown> = async () =>
    (await import('../js/google-auth.ts')).connectDrive()

  async _deleteDriveFiles(): Promise<void> {
    if (this._syncing) return
    const { name } = this.space
    if (
      !(await this._confirm(
        t('space-drive-delete-heading', { name }),
        t('space-drive-delete-message'),
        t('space-drive-delete-confirm')
      ))
    )
      return
    this._error = ''
    try {
      // (no Drive, or Google no longer honours it: Google is asked for it, in its own window)
      if ((await this.driveState()) !== 'connected') await this.connectDrive()
      await this.trashDriveFiles(this.space)
      this.dispatchEvent(new SpaceSyncedEvent())
    } catch (error) {
      console.error('[SpaceCard] Could not delete the Drive files:', error)
      this._error = failedWith(
        error,
        t('space-drive-delete-failed', { reason: errorMessage(error) }),
        t('space-drive-delete-failed-plain')
      )
    }
  }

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
        ${space.ccliLicence ? html`<p class="line">${t('space-ccli', { licence: space.ccliLicence })}</p>` : nothing}
        <p class="line ${this._error ? 'error' : ''}" role=${this._error ? 'alert' : nothing}>
          ${
            this._syncing
              ? html`<span class="spinner"></span> ${this._progress}`
              : this._error || this._syncLine()
          }
        </p>
        ${
          this._canDeleteDriveFiles
            ? html`<p class="line" id="drive-left-line">${t('space-drive-left')}</p>`
            : nothing
        }
        <div class="actions">
          ${
            this._canSync
              ? html`<button class="btn primary" id="sync" ?disabled=${this._syncing} @click=${this._sync}>
                ${t('action-sync')}
              </button>`
              : nothing
          }
          ${
            this._canDeleteDriveFiles
              ? html`<button class="btn" id="delete-drive-files" ?disabled=${this._syncing} @click=${this._deleteDriveFiles}>
                  ${t('action-delete-drive-files')}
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
      <app-modal ${ref(this._confirmModal)} type="confirm" size="small"></app-modal>
    `
  }
}
customElements.define('space-card', SpaceCard)

declare global {
  interface HTMLElementTagNameMap {
    'space-card': SpaceCard
  }
}
