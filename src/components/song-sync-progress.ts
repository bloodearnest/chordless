import { css, html, LitElement } from 'lit'
import { type SavedProgress, watchSaved } from '../js/sync/saved-chart-progress.ts'
import { songProgress, watchSongProgress } from '../js/sync/song-sync-progress.ts'
import { t } from '../js/text.ts'
import './progress-bar.ts'

/** Show the usual status in the slot until there is a long song sync to report. */
export class SongSyncProgress extends LitElement {
  static override properties = { spaceIds: { attribute: false } }
  declare spaceIds?: string[]
  #saved: SavedProgress[] = []
  #unwatch?: () => void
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
    if (this.hasAttribute('restore'))
      this.#unwatch = watchSaved(items => {
        this.#saved = items
        this.requestUpdate()
      })
    this.#stop = watchSongProgress(() => this.requestUpdate())
    this.requestUpdate()
  }

  override disconnectedCallback() {
    this.#unwatch?.()
    this.#saved = []
    this.#stop?.()
    super.disconnectedCallback()
  }

  override render() {
    const active = songProgress(this.spaceIds)
    const saved = this.#saved.filter(
      item =>
        item.spaceIds.some(id => !this.spaceIds || this.spaceIds.includes(id)) &&
        !active.some(song => item.spaceIds.includes(song.spaceId))
    )
    const labels = {
      running: 'chart-running',
      paused: 'chart-paused',
      queued: 'chart-queued',
    } as const
    return html`${!active.length ? html`<slot></slot>` : null}${[...active, ...saved].map(item => {
      const { name, done, total } = item
      const key = 'status' in item ? labels[item.status] : 'song-sync-progress'
      const message = t(key, {
        name,
        done,
        total,
      })
      return html`<div class="sync">
        ${message}
        <progress-bar .label=${message} .current=${done} .total=${total}></progress-bar>
      </div>`
    })}`
  }
}

customElements.define('song-sync-progress', SongSyncProgress)

declare global {
  interface HTMLElementTagNameMap {
    'song-sync-progress': SongSyncProgress
  }
}
