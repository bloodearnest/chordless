import { css, html, LitElement } from 'lit'
import { songProgress, watchSongProgress } from '../js/sync/song-sync-progress.ts'
import { t } from '../js/text.ts'
import './progress-bar.ts'

/** Show the usual status in the slot until there is a long song sync to report. */
export class SongSyncProgress extends LitElement {
  static override properties = { spaceIds: { attribute: false } }
  declare spaceIds?: string[]
  #stop?: () => void

  static override styles = css`
    :host { display: contents; }
    .sync {
      min-width: 0;
      max-width: 800px;
      margin-inline: auto;
      width: 100%;
      box-sizing: border-box;
      padding: .5rem 0;
      font-size: var(--font-ui-small);
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
  `

  override connectedCallback() {
    super.connectedCallback()
    this.#stop = watchSongProgress(() => this.requestUpdate())
    this.requestUpdate()
  }

  override disconnectedCallback() {
    this.#stop?.()
    super.disconnectedCallback()
  }

  override render() {
    const active = songProgress(this.spaceIds)
    if (!active.length) return html`<slot></slot>`
    return active.map(({ name, done, total }) => {
      const message = t('song-sync-progress', { name, done, total })
      return html`<div class="sync">
        ${message}
        <progress-bar .label=${message} .current=${done} .total=${total}></progress-bar>
      </div>`
    })
  }
}

customElements.define('song-sync-progress', SongSyncProgress)

declare global {
  interface HTMLElementTagNameMap {
    'song-sync-progress': SongSyncProgress
  }
}
