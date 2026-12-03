import { css, html, LitElement, nothing } from 'lit'
import {
  type DeviceStorage,
  deviceStorage,
  type LibraryContents,
  libraryContents,
} from '../js/device-data.ts'
import { t } from '../js/text.ts'
import { formatBytes } from '../js/utils/bytes.ts'
import { panelStyles } from './shared-styles.ts'

/**
 * What this device keeps (docs/CHURCH_UI.md, "The About page"): the browser's total, the app's own files and the pads and media
 * (counted apart, as they are the bulky part), and for Personal and each church how many songs it holds, how many setlists (all
 * its teams') and about how big that is. The sizes take a moment, so the page is there first.
 */
export class DeviceData extends LitElement {
  static override properties = {
    _storage: { state: true },
    _libraries: { state: true },
  }
  /** What the browser says, once asked; null until then */
  declare _storage: DeviceStorage | null
  /** What each library holds, once counted; null until then */
  declare _libraries: LibraryContents[] | null
  /** Where the figures come from (a test gives its own) */
  storage = deviceStorage
  libraries = libraryContents

  static override styles = [
    panelStyles,
    css`
      :host { display: block; }
      ul { list-style: none; margin: 0 0 1rem; padding: 0; display: flex; flex-direction: column; }
      li { font-size: var(--font-ui-small); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.25rem 1rem; padding: 0.4rem 0; border-top: 1px solid var(--panel-border, rgb(128 128 128 / 0.25)); }
      li:first-child { border-top: none; }
      .name { font-weight: 600; overflow-wrap: anywhere; }
      .figure { opacity: 0.85; }
      h4 { margin: 1rem 0 0.25rem; font-size: var(--font-ui-small); text-transform: none; }
      .total { font-weight: 600; }
    `,
  ]

  constructor() {
    super()
    this._storage = null
    this._libraries = null
  }

  override connectedCallback() {
    super.connectedCallback()
    void this.load()
  }

  /** Ask for both: neither waits on the other, and one that cannot be told leaves the other */
  async load() {
    await Promise.all([
      this.storage().then(
        storage => {
          this._storage = storage
        },
        error => console.warn('[DeviceData] Could not read the storage:', error)
      ),
      this.libraries().then(
        libraries => {
          this._libraries = libraries
        },
        error => {
          console.warn('[DeviceData] Could not read the libraries:', error)
          this._libraries = []
        }
      ),
    ])
  }

  _storageFigures(storage: DeviceStorage) {
    return html`<p class="total" id="data-total">${
      storage.usage === null
        ? t('about-data-total-unknown')
        : t('about-data-total', { size: formatBytes(storage.usage) })
    }</p>
      <ul id="data-storage">
        <li><span>${t('about-data-app-files')}</span><span class="figure">${formatBytes(storage.appFiles)}</span></li>
        <li><span>${t('about-data-pads')}</span><span class="figure">${formatBytes(storage.pads)}</span></li>
        ${storage.databases === null ? nothing : html`<li><span>${t('about-data-databases')}</span><span class="figure">${formatBytes(storage.databases)}</span></li>`}
      </ul>`
  }

  _libraryFigures(libraries: LibraryContents[]) {
    if (libraries.length === 0) return html`<p id="data-none">${t('about-data-none')}</p>`
    return html`<ul id="data-libraries">${libraries.map(
      library =>
        html`<li data-library=${library.id}><span class="name">${library.kind === 'personal' ? t('about-data-personal') : library.name}</span><span class="figure">${t('space-summary', { songs: library.songs, setlists: library.setlists, size: formatBytes(library.bytes) })}</span></li>`
    )}</ul>
      <p class="hint">${t('about-data-estimate')}</p>`
  }

  override render() {
    return html`<div class="panel">
      <h3>${t('about-data-heading')}</h3>
      <p>${t('about-data-intro')}</p>
      ${this._storage ? this._storageFigures(this._storage) : html`<p>${t('about-data-counting')}</p>`}
      <h4>${t('about-data-libraries')}</h4>
      ${this._libraries ? this._libraryFigures(this._libraries) : html`<p>${t('about-data-counting')}</p>`}
    </div>`
  }
}
customElements.define('device-data', DeviceData)

declare global {
  interface HTMLElementTagNameMap {
    'device-data': DeviceData
  }
}
