import { css, html, LitElement, nothing } from 'lit'
import { AppUpdateChangeEvent, appUpdate, type RunningVersion } from '../js/app/app-update.ts'
import { deviceSummary } from '../js/app/device-summary.ts'
import {
  currentInstallMode,
  INSTALL_CHANGE_EVENT,
  type InstallMode,
  promptInstall,
} from '../js/app/install.ts'
import { type LaunchReport, launchReport } from '../js/app/storage-survival.ts'
import { versionLine } from '../js/app/version-line.ts'
import { CLIENT_API_VERSION, DB_VERSION } from '../js/release-versions.ts'
import { apiCompatibility } from '../js/sync/api-compatibility.ts'
import { backgroundStatus } from '../js/sync/background-status.ts'
import { type DeviceSync, deviceSync, syncStatus } from '../js/sync/device-sync.ts'
import { SpaceOutboxChangedEvent } from '../js/sync/space-data-store.ts'
import { SyncStatusEvent } from '../js/sync/sync-status.ts'
import { t } from '../js/text.ts'
import { buttonStyles, panelStyles, settingStyles, statusStyles } from './shared-styles.ts'
import { renderStatus, renderStatusRow, type StatusShown } from './status-view.ts'
import './why-install.ts'
import './device-data.ts'

/** What a row shows, and the name of its state */
type RowStatus = StatusShown & { state: string }

/** What the browser says of the device's storage for this app */
interface StorageInfo {
  persisted: boolean | null
  usage: number | null
}

/**
 * DeviceStatus
 *
 * How Chordless is on this device (docs/ROUTING.md, `/device`): first the answer, whether it can be relied on here
 * (device-summary.ts), then a row for each thing behind it: which version is running and whether a new one is
 * ready, whether it will open offline, whether it is installed, and whether the browser will keep this device's
 * songs and setlists or may clear them to make room. Then what is kept here, and the repair page.
 */
export class DeviceStatus extends LitElement {
  static override properties = {
    _installMode: { state: true },
    _running: { state: true },
    _offline: { state: true },
    _storage: { state: true },
    _launch: { state: true },
    _now: { state: true },
    _sync: { state: true },
    _background: { state: true },
    _loaded: { state: true },
  }

  declare _installMode: InstallMode
  declare _running: RunningVersion | null
  declare _offline: boolean | null
  declare _storage: StorageInfo | null
  declare _launch: LaunchReport | null
  declare _now: number
  /** Whether this device has what the others have; null if it cannot be read */
  declare _sync: DeviceSync | null
  declare _background?: RowStatus
  /** Whether everything has been asked: until then the rows are not shown, as each answer would move the ones under it */
  declare _loaded: boolean

  static override styles = [
    panelStyles,
    buttonStyles,
    settingStyles,
    statusStyles,
    css`
      :host {
        display: block;
      }

      .content {
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }

      .panel {
        padding: 1rem;
      }

      .panel h3 {
        margin-bottom: 0.5rem;
      }

      /* The answer: bigger than what is behind it */
      .summary .status {
        margin: 0;
      }

      .summary .status-label {
        font-size: var(--font-ui);
      }

      details {
        font-size: var(--font-ui-small);
        overflow-wrap: anywhere;
      }

      summary {
        cursor: pointer;
      }

      .panel details p {
        margin: 0.25rem 0 0;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem 1rem;
      }

      .actions .btn {
        box-sizing: border-box;
        text-decoration: none;
        min-height: 2.75rem;
        padding: 0.5rem 1rem;
        font-size: var(--font-ui-small);
      }
    `,
  ]

  constructor() {
    super()
    this._installMode = currentInstallMode()
    this._running = null
    this._offline = null
    this._storage = null
    this._launch = null
    this._now = Date.now()
    this._sync = null
    this._loaded = false
  }

  /** What this device's sync is (a test gives its own) */
  readSync: () => Promise<DeviceSync> = deviceSync

  /** How long the page waits for the sync before it shows the rest (a test gives its own) */
  syncWaitMs = 3000

  #tick: ReturnType<typeof setInterval> | undefined

  override connectedCallback() {
    super.connectedCallback()
    // A sync that ends, a change that waits, and the time going by all change what the Sync row says
    document.addEventListener('visibilitychange', this._loadBackground)
    window.addEventListener(SyncStatusEvent.type, this._loadSync)
    window.addEventListener(SpaceOutboxChangedEvent.type, this._loadSync)
    this.#tick = setInterval(this._loadSync, 15_000)
    apiCompatibility.addEventListener('change', this._refresh)
    window.addEventListener(AppUpdateChangeEvent.type, this._refresh)
    window.addEventListener(INSTALL_CHANGE_EVENT, this._refreshInstall)
    // On the first visit the worker takes control of a page that is already showing, and only
    // then can it say which version is running
    navigator.serviceWorker?.addEventListener('controllerchange', this._reload)
    void this._load()
  }

  override disconnectedCallback() {
    document.removeEventListener('visibilitychange', this._loadBackground)
    window.removeEventListener(SyncStatusEvent.type, this._loadSync)
    window.removeEventListener(SpaceOutboxChangedEvent.type, this._loadSync)
    clearInterval(this.#tick)
    apiCompatibility.removeEventListener('change', this._refresh)
    window.removeEventListener(AppUpdateChangeEvent.type, this._refresh)
    window.removeEventListener(INSTALL_CHANGE_EVENT, this._refreshInstall)
    navigator.serviceWorker?.removeEventListener('controllerchange', this._reload)
    super.disconnectedCallback()
  }

  _refresh = (): void => {
    this._now = Date.now()
    // The update controller's state changed, which the timestamp alone may not show
    this.requestUpdate()
  }

  _refreshInstall = (): void => {
    this._installMode = currentInstallMode()
  }

  _reload = (): void => {
    void this._load()
  }

  async _load(): Promise<void> {
    this._running = await appUpdate.runningVersion()
    // Offline use needs this version's files saved: the worker's own copy of them
    try {
      const cache = this._running?.buildId ? this._running.cacheVersion : this._running?.version
      this._offline = cache ? await caches.has(`cache-${cache}`) : false
    } catch {
      this._offline = null
    }
    await this._loadStorage()
    this._launch = await launchReport().catch(() => null)
    // (the local IndexedDB databases can keep it waiting, as while another tab holds them: the rest is not held up for them)
    await Promise.race([
      this._loadSync(),
      new Promise(resolve => setTimeout(resolve, this.syncWaitMs)),
    ])
    this._loaded = true
  }

  #reading = 0
  _loadBackground = async () => {
    const run = ++this.#reading
    const status = await backgroundStatus()
    if (run === this.#reading) this._background = status
  }

  _loadSync = async (): Promise<void> => {
    void this._loadBackground()
    try {
      this._sync = await this.readSync()
    } catch (error) {
      console.warn('[DeviceStatus] Could not read the sync:', error)
      this._sync = null
    }
  }

  async _loadStorage(): Promise<void> {
    const storage = navigator.storage
    if (!storage) {
      this._storage = { persisted: null, usage: null }
      return
    }
    const [persisted, estimate] = await Promise.all([
      storage.persisted?.().catch(() => null) ?? null,
      storage.estimate?.().catch(() => null) ?? null,
    ])
    this._storage = {
      persisted,
      usage: estimate?.usage ?? null,
    }
  }

  // ==================== What each panel shows ====================

  _updateStatus(): RowStatus {
    if (appUpdate.ready) {
      return {
        state: 'ready',
        look: 'warn',
        icon: 'refresh',
        label: t('about-update-ready'),
        detail: t('about-update-ready-detail'),
      }
    }
    if (appUpdate.installing) {
      return {
        state: 'installing',
        look: 'warn',
        icon: 'clock',
        label: t('about-update-getting'),
        detail: t('about-update-getting-detail'),
      }
    }
    if (appUpdate.checking) {
      return {
        state: 'checking',
        look: 'none',
        icon: 'clock',
        label: t('about-update-checking'),
        detail: t('about-update-checking-detail'),
      }
    }
    if (appUpdate.failed) {
      return {
        state: 'failed',
        look: 'bad',
        icon: 'warning',
        label: t('about-update-failed'),
        detail: t('about-update-failed-detail'),
      }
    }
    if (apiCompatibility.retired) {
      return {
        state: 'retired',
        look: 'warn',
        icon: 'warning',
        label: t('api-update-required'),
        detail: t('api-update-required-detail'),
      }
    }
    if (!appUpdate.available) {
      return {
        state: 'none',
        look: 'none',
        icon: 'ban',
        label: t('about-update-none-label'),
        detail: t('about-update-none-detail'),
      }
    }
    return {
      state: 'current',
      look: 'good',
      icon: 'check',
      label: t('about-update-current'),
      detail: appUpdate.lastChecked
        ? t('about-update-checked', { ago: this._ago(appUpdate.lastChecked) })
        : t('about-update-current-detail'),
    }
  }

  /** "just now", "5 minutes ago", "2 hours ago" */
  _ago(time: number): string {
    const minutes = Math.floor((this._now - time) / 60_000)
    if (minutes < 1) return t('ago-now')
    if (minutes < 60) return t('ago-minutes', { count: minutes })
    return t('ago-hours', { count: Math.floor(minutes / 60) })
  }

  _offlineStatus(): RowStatus {
    if (this._offline === null || !navigator.serviceWorker) {
      return {
        state: 'none',
        look: 'none',
        icon: 'ban',
        label: t('about-offline-none'),
        detail: t('about-offline-none-detail'),
      }
    }
    return this._offline
      ? {
          state: 'ready',
          look: 'good',
          icon: 'check',
          label: t('about-offline-ready'),
          detail: t('about-offline-ready-detail'),
        }
      : {
          state: 'not-yet',
          look: 'warn',
          icon: 'clock',
          label: t('about-offline-not-yet'),
          detail: t('about-offline-not-yet-detail'),
        }
  }

  _installStatus(): RowStatus {
    switch (this._installMode) {
      case 'installed':
        return {
          state: 'installed',
          look: 'good',
          icon: 'check',
          label: t('about-install-done'),
          detail: t('about-install-done-detail'),
        }
      case 'elsewhere':
        return {
          state: 'elsewhere',
          look: 'good',
          icon: 'check',
          label: t('about-install-done'),
          detail: t('about-install-elsewhere-detail'),
        }
      case 'prompt':
        return {
          state: 'prompt',
          look: 'none',
          icon: 'add',
          label: t('about-install-not'),
          detail: t('about-install-not-detail'),
        }
      case 'ios':
        return {
          state: 'ios',
          look: 'none',
          icon: 'add',
          label: t('about-install-not'),
          detail: t('about-install-ios-detail'),
        }
      case 'mac-safari':
        return {
          state: 'mac-safari',
          look: 'none',
          icon: 'add',
          label: t('about-install-not'),
          detail: t('about-install-mac-detail'),
        }
      default:
        return {
          state: 'none',
          look: 'none',
          icon: 'ban',
          label: t('about-install-cannot'),
          detail: t('about-install-cannot-detail'),
        }
    }
  }

  _storageStatus(): RowStatus {
    const info = this._storage
    // Only what is used: the quota a browser reports is not the real limit (Chrome says 10 GB
    // more than is used, whatever the disk), and this app uses megabytes
    const usage =
      info?.usage != null ? ` ${t('about-storage-using', { size: this._size(info.usage) })}` : ''
    if (info?.persisted) {
      return {
        state: 'persistent',
        look: 'good',
        icon: 'check',
        label: t('about-storage-protected'),
        detail: `${t('about-storage-protected-detail')}${usage}`,
      }
    }
    if (info?.persisted === false) {
      return {
        state: 'best-effort',
        look: 'warn',
        icon: 'warning',
        label: t('about-storage-not-protected'),
        detail: `${t('about-storage-not-protected-detail')}${usage}`,
      }
    }
    return {
      state: 'unknown',
      look: 'none',
      icon: 'ban',
      label: t('about-storage-unknown'),
      detail: t('about-storage-unknown-detail'),
    }
  }

  /** Whether what the last launch left on this device was still there (src/js/app/storage-survival.ts) */
  _launchStatus(): RowStatus {
    const launch = this._launch
    const kept = launch ? [launch.localStorage, launch.indexedDb].filter(s => s === 'kept') : []
    if (!launch || [launch.localStorage, launch.indexedDb].every(s => s === 'unavailable')) {
      return {
        state: 'unknown',
        look: 'none',
        icon: 'ban',
        label: t('about-launch-unknown'),
        detail: t('about-launch-unknown-detail'),
      }
    }
    if (kept.length === 0) {
      return {
        state: 'first',
        look: 'warn',
        icon: 'warning',
        label: t('about-launch-first'),
        detail: t('about-launch-first-detail'),
      }
    }
    const lost = [
      launch.localStorage === 'new' ? t('about-launch-local') : '',
      launch.indexedDb === 'new' ? t('about-launch-database') : '',
    ].filter(Boolean)
    const first = new Date(launch.firstSeen).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    const history = t('about-launch-kept-detail', {
      count: launch.launches,
      date: first,
      ago: launch.previous ? this._ago(Date.parse(launch.previous)) : '',
    })
    if (lost.length > 0) {
      return {
        state: 'partial',
        look: 'bad',
        icon: 'warning',
        label: t('about-launch-partial'),
        detail: `${t('about-launch-partial-detail', { cleared: lost.join(', ') })} ${history}`,
      }
    }
    return {
      state: 'kept',
      look: 'good',
      icon: 'check',
      label: t('about-launch-kept'),
      detail: history,
    }
  }

  /** A size in words: "3.2 MB", "24 GB" */
  _size(bytes: number): string {
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    let value = bytes
    let unit = 0
    while (value >= 1000 && unit < units.length - 1) {
      value /= 1000
      unit++
    }
    return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
  }

  // ==================== Actions ====================

  async _checkNow(): Promise<void> {
    await appUpdate.check({ force: true })
    this._now = Date.now()
  }

  async _install(): Promise<void> {
    await promptInstall()
    this._installMode = currentInstallMode()
  }

  async _protect(): Promise<void> {
    try {
      await navigator.storage.persist()
    } catch (error) {
      console.warn('[DeviceStatus] Persistent storage request failed:', error)
    }
    await this._loadStorage()
  }

  // ==================== Render ====================

  _renderVersion(launch: RowStatus) {
    const running = this._running
    return renderStatusRow(
      html`<span id="app-version">${versionLine(this._running)}</span>`,
      this._updateStatus(),
      {
        id: 'update-status',
        actions: appUpdate.ready
          ? html`<button class="btn primary" type="button" @click=${() => appUpdate.apply()}>
              ${t('about-reload-now')}
            </button>`
          : html`<button
              class="btn"
              type="button"
              ?disabled=${appUpdate.checking || appUpdate.installing || !appUpdate.available}
              @click=${this._checkNow}
            >
              ${t('action-check-for-updates')}
            </button>`,
        more: html`<details>
            <summary>${t('about-technical-details')}</summary>
            ${
              running
                ? html`<p>${t('about-client-contract', { schema: DB_VERSION, api: CLIENT_API_VERSION })}</p>
                  <p>${t('about-client-build', { build: (running.buildId ?? running.version).slice(0, 12) })}</p>`
                : nothing
            }
            ${
              // (something lost is a row of its own)
              launch.state === 'partial'
                ? nothing
                : html`<p id="launch-status" data-state=${launch.state}>
                    ${t('about-launch-heading')}: ${launch.label}. ${launch.detail}
                  </p>`
            }
          </details>`,
      }
    )
  }

  /** The rows: drawn once, when everything is known, so that none moves from under a finger */
  _renderApp({
    offline,
    storage,
    launch,
    sync,
  }: Record<'offline' | 'storage' | 'launch' | 'sync', RowStatus>) {
    return html`
        <div class="panel">
          <h3>${t('about-app-heading')}</h3>
          <div class="settings">
            ${this._renderVersion(launch)}
            ${renderStatusRow(t('device-sync-heading'), sync, {
              id: 'sync-status',
              actions:
                sync.state === 'synced'
                  ? nothing
                  : html`<a class="btn" href="/account">${t('menu-account')}</a>`,
            })}
            ${this._background ? renderStatusRow(t('device-background-heading'), this._background, { id: 'background-status' }) : nothing}
            ${renderStatusRow(t('about-offline-heading'), offline, { id: 'offline-status' })}
            ${renderStatusRow(t('about-install-heading'), this._installStatus(), {
              id: 'install-status',
              actions: html`<why-install></why-install>
                ${
                  this._installMode === 'prompt'
                    ? html`<button class="btn primary" type="button" @click=${this._install}>
                      ${t('about-install-button')}
                    </button>`
                    : nothing
                }`,
            })}
            ${renderStatusRow(t('about-storage-heading'), storage, {
              id: 'storage-status',
              actions:
                this._storage?.persisted === false
                  ? html`<button class="btn" type="button" @click=${this._protect}>
                      ${t('about-storage-protect')}
                    </button>`
                  : nothing,
            })}
            ${
              launch.state === 'partial'
                ? renderStatusRow(t('about-launch-heading'), launch, { id: 'launch-status' })
                : nothing
            }
          </div>
        </div>
    `
  }

  override render() {
    const offline = this._offlineStatus()
    const storage = this._storageStatus()
    const launch = this._launchStatus()
    const sync = syncStatus(this._sync)
    const summary = deviceSummary({
      known: this._loaded,
      offline: offline.state,
      update: this._updateStatus().state,
      storage: storage.state,
      launch: launch.state,
      sync: sync.state,
    })
    return html`
      <div class="content">
        <div class="panel summary">
          ${renderStatus(summary, { id: 'device-summary', state: summary.state })}
        </div>

        ${this._loaded ? this._renderApp({ offline, storage, launch, sync }) : nothing}

        <device-data></device-data>

        <div class="panel">
          <h3>${t('about-repair-heading')}</h3>
          <p>${t('about-repair-text')}</p>
          <div class="actions">
            <a class="btn" id="repair-link" href="/repair.html" rel="external">${t('about-repair-link')}</a>
          </div>
        </div>
      </div>
    `
  }
}

customElements.define('device-status', DeviceStatus)

declare global {
  interface HTMLElementTagNameMap {
    'device-status': DeviceStatus
  }
}
