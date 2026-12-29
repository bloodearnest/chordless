import { html, nothing } from 'lit'
import { rich } from '../rich-text.ts'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import type { Route } from '../app/router.ts'
import type { ChordlessDB } from '../db.ts'
import { wakeLock } from '../setlist/wake-lock.ts'
import { openShare, type ShareOpening, shareSetlistId } from '../share/share-receiver.ts'
import { formatSetlistDate } from '../utils/date-utils.ts'
import { PageView } from './page-view.ts'
import { SetlistPageHost } from './setlist-page-host.ts'
import { setlistTemplate } from './setlist-view.ts'

type ShareRoute = Extract<Route, { name: 'share' }>

/** What to tell someone whose link can't show a setlist */
const messages = (): Record<
  Exclude<ShareOpening['state'], 'ready'> | 'loading',
  { heading: string; text: string }
> => ({
  loading: { heading: t('share-loading'), text: t('share-loading-text') },
  ended: { heading: t('share-ended'), text: t('share-ended-text') },
  unavailable: { heading: t('share-unreachable'), text: t('share-unreachable-text') },
})

/**
 * A setlist someone shared by link (/s/<share id>): read-only, and kept on this device
 * on its own, so it still opens offline. The setlist page shows it, from a database of its own.
 */
export class ShareView extends PageView {
  static override properties = {
    ...PageView.properties,
    _opening: { state: true },
  }

  declare _opening: ShareOpening | 'loading'
  /** How a share is opened (a test gives its own) */
  receiver = { openShare }
  #page = new SetlistPageHost()
  #db: ChordlessDB | null = null

  constructor() {
    super()
    this._opening = 'loading'
  }

  #shareRoute(): ShareRoute {
    const route = this.route
    if (route?.name !== 'share') throw new Error('The share view has no share route')
    return route
  }

  override async firstUpdated() {
    wakeLock.hold()
    const { fileId, songIndex } = this.#shareRoute()

    let opening: ShareOpening
    try {
      opening = await this.receiver.openShare(fileId)
    } catch (error) {
      console.error('[ShareView] Failed to open the share:', error)
      opening = { state: 'unavailable', offline: false }
    }
    if (!this.isConnected) {
      if (opening.state === 'ready') opening.db.db?.close()
      return
    }
    this._opening = opening
    if (opening.state !== 'ready') return

    this.#db = opening.db
    await this.updateComplete
    void this.#page.start(
      {
        root: this,
        setlistId: shareSetlistId(fileId),
        songIndex,
        restoredState: this.restoredState,
        db: opening.db,
        readOnly: true,
        routeFor: index => ({ name: 'share', fileId, songIndex: index }),
      },
      () => this.#shareRoute()
    )
  }

  override captureViewState() {
    return this.#page.captureViewState()
  }

  override updated(changed: Map<string, unknown>) {
    if (changed.get('route') !== undefined) this.#page.routeChanged(this.#shareRoute())
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    wakeLock.letGo()
    this.#page.dispose()
    this.#db?.db?.close()
    this.#db = null
  }

  override render() {
    const opening = this._opening
    if (opening !== 'loading' && opening.state === 'ready') {
      // On the overview only: a song takes the whole screen
      const route = this.route as ShareRoute
      const owner = opening.setlist.received?.leaderName?.trim()
      const expires = opening.setlist.received?.expires
      const banner =
        route.songIndex < 0
          ? html`
            <aside class="share-banner" id="share-banner">
              <span>
                ${rich(
                  owner
                    ? expires
                      ? 'share-banner-owner-until'
                      : 'share-banner-owner'
                    : expires
                      ? 'share-banner-until'
                      : 'share-banner',
                  {
                    owner: String(owner),
                    until: expires ? formatSetlistDate(expires, 'long') : '',
                  },
                  { strong: words => html`<strong>${words}</strong>` }
                )}
              </span>
              <a href="/about">${t('share-what')}</a>
            </aside>
          `
          : nothing
      return setlistTemplate({ editable: false, belowHeader: banner })
    }
    const state = opening === 'loading' ? 'loading' : opening.state
    const message =
      state === 'unavailable' &&
      opening !== 'loading' &&
      opening.state === 'unavailable' &&
      opening.offline
        ? { ...messages().unavailable, heading: t('share-offline') }
        : messages()[state as keyof ReturnType<typeof messages>]
    return html`
      <app-header heading=${t('page-shared')}></app-header>
      <main class="home-content">
        <h2 style="margin: 2rem 1rem 1rem 1rem" id="share-status" data-state=${state}>
          ${message.heading}
        </h2>
        <p style="margin: 0 1rem 1rem">${message.text}</p>
        ${
          state === 'loading'
            ? nothing
            : html`<p style="margin: 0 1rem"><a href="/">${t('share-go')}</a></p>`
        }
      </main>
    `
  }
}
customElements.define('share-view', ShareView)

declare global {
  interface HTMLElementTagNameMap {
    'share-view': ShareView
  }
}
