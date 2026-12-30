import { css, html, LitElement, nothing } from 'lit'
import { churchActivity } from '../js/spaces/church-activity.ts'
import { t } from '../js/text.ts'
import { panelStyles } from './shared-styles.ts'

/**
 * The link from a church's page to its activity feed, with how many items are new since the person last looked, on any of their devices
 * (docs/LIBRARY_HISTORY.md, slice 3). The count is found when the page is shown, and left out where it cannot be (offline: the
 * link is still there).
 *
 * Usage:
 *   <church-activity-link .churchId=${church.id}></church-activity-link>
 */
export class ChurchActivityLink extends LitElement {
  static override properties = {
    churchId: { attribute: false },
    _count: { state: true },
  }

  declare churchId: string
  declare _count: number

  constructor() {
    super()
    this.churchId = ''
    this._count = 0
  }

  static override styles = [
    panelStyles,
    css`
      :host {
        display: block;
      }
      a {
        display: block;
        color: inherit;
        text-decoration: none;
        min-height: 44px;
      }
      .new {
        color: var(--color-warning, #b24a00);
        font-weight: 600;
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('churchId')) void this._load()
  }

  async _load(): Promise<void> {
    const { churchId } = this
    this._count = 0
    if (!churchId || !navigator.onLine) return
    try {
      const count = await churchActivity.newCount(churchId)
      // (another church may have been shown while this was asked)
      if (churchId === this.churchId) this._count = count
    } catch {
      // (the feed is one tap away: it says what is wrong itself)
    }
  }

  override render() {
    if (!this.churchId) return nothing
    return html`<section class="panel">
      <a href="/account/church/${encodeURIComponent(this.churchId)}/activity">
        <h3>${t('activity-link-heading')}</h3>
        <span>${t('activity-link-text')}</span>
        ${this._count ? html`<div class="new">${t('activity-link-new', { count: this._count })}</div>` : nothing}
      </a>
    </section>`
  }
}

customElements.define('church-activity-link', ChurchActivityLink)

declare global {
  interface HTMLElementTagNameMap {
    'church-activity-link': ChurchActivityLink
  }
}
