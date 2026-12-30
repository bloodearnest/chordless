import { html, nothing, type PropertyValues } from 'lit'
import { t } from '../text.ts'
import '../../components/app-header.ts'
import '../../components/app-modal.ts'
import '../../components/capo-selector.ts'
import '../../components/key-selector.ts'
import '../../components/open-songselect.ts'
import '../../components/pitch-selector.ts'
import '../../components/musical-metadata-display.ts'
import '../../components/setlist-bar.ts'
import '../../components/setlist-info-dialog.ts'
import '../../components/setlist-overview.ts'
import '../../components/setlist-print-dialog.ts'
import '../../components/setlist-share.ts'
import '../../components/sign-in-form.ts'
import '../../components/song-card.ts'
import '../../components/song-content.ts'
import '../../components/song-editor.ts'
import '../../components/song-info-dialog.ts'
import '../../components/edit-scope-dialog.ts'
import '../../components/setlist-note-dialog.ts'
import '../../components/song-structure-dialog.ts'
import '../../components/song-version-dialog.ts'
import '../../components/song-section.ts'
import '../../components/song-twice-dialog.ts'
import '../../components/song-bar.ts'
import '../../components/song-settings-popover.ts'
import { currentInstallMode } from '../app/install.ts'
import { goTo } from '../app/navigation.ts'
import { buildUrl } from '../app/router.ts'
import { syncLinkedSetlist } from '../setlist/setlist-access.ts'
import { wakeLock } from '../setlist/wake-lock.ts'
import { guestShareId } from '../share/setlist-link.ts'
import { findSetlistSpace } from '../spaces/all-spaces.ts'
import { joinDevice } from '../spaces/join-device.ts'
import { PageView } from './page-view.ts'
import { SetlistPageHost } from './setlist-page-host.ts'

/**
 * The elements the setlist page works with, for a setlist view and for a share's (which can't
 * be edited, so its header has no edit toggle).
 */
export function setlistTemplate({
  editable,
  shareable = false,
  belowHeader = nothing,
}: {
  editable: boolean
  /** The setlist can be shared by link: the header's button on the overview shares it (and prints it), where otherwise it only prints */
  shareable?: boolean
  /** Something to show under the header, e.g. a share's banner */
  belowHeader?: unknown
}) {
  return html`
      <app-header
        id="app-header"
        heading=${t('page-loading')}
        ?show-edit-toggle=${editable}
        show-info-button
      >
        <setlist-sync-mark slot="live" id="setlist-sync"></setlist-sync-mark>
        <button
          slot="live"
          class="live-status"
          id="live-status"
          aria-label=${t('live-status-connecting')}
          aria-disabled="true"
          hidden
        >
          <app-icon name="radio" size="24"></app-icon>
        </button>
        <div slot="controls" class="header-controls-slot">
          <!-- Musical metadata display / settings trigger -->
          <musical-metadata-display
            id="musical-metadata"
            key-value=""
            capo-value="0"
            bpm=""
            time-signature=""
          ></musical-metadata-display>

          <!-- Song settings popover (the key, the tempo, and reset) -->
          <song-settings-popover id="song-settings-popover">
            <key-selector id="key-selector" slot="key-selector"></key-selector>
          </song-settings-popover>
        </div>
        <!-- The bar under the header, in edit mode: the song's structure and annotation, and each person's own (how it is
             shown, capo, instrument pitch, pads) -->
        <song-bar id="song-bar" slot="bar" hidden>
          <capo-selector id="capo-selector" slot="capo"></capo-selector>
          <pitch-selector id="pitch-selector" slot="pitch"></pitch-selector>
        </song-bar>
        <!-- The same for the overview: how the person plays this setlist (tuning, instrument pitch) -->
        <setlist-bar id="setlist-bar" slot="bar"></setlist-bar>
      </app-header>
      ${belowHeader}

      <main id="main-content">
        <div class="song-container">
          <p>${t('status-setlist-loading')}</p>
        </div>
      </main>

      <song-info-dialog id="song-info-dialog"></song-info-dialog>
      ${editable ? html`<song-editor id="song-editor"></song-editor>` : nothing}
      <song-structure-dialog id="song-structure-dialog"></song-structure-dialog>
      <edit-scope-dialog id="edit-scope-dialog"></edit-scope-dialog>
      <setlist-note-dialog id="setlist-note-dialog"></setlist-note-dialog>
      <song-version-dialog id="song-version-dialog"></song-version-dialog>
      <setlist-info-dialog id="setlist-info-dialog"></setlist-info-dialog>
      ${shareable ? html`<setlist-share id="setlist-share"></setlist-share>` : nothing}
      <setlist-print-dialog id="setlist-print-dialog"></setlist-print-dialog>

      <app-modal
        id="reset-confirm-modal"
        type="confirm"
        heading=${t('confirm-song-reset-heading')}
        message=${t('confirm-song-reset-message-setlist')}
        confirm-label=${t('confirm-song-reset-button')}
      >
      </app-modal>

      <app-modal id="add-song-modal" size="fullscreen">
        <div slot="header" class="song-library-header">
          <input
            type="text"
            id="add-song-search-input"
            class="song-search-input"
            placeholder=${t('songs-search')}
            autocomplete="off"
          />
        </div>
        <open-songselect id="add-song-songselect"></open-songselect>
        <div id="add-song-results" class="song-library-list">
          <p style="text-align: center; color: #95a5a6">${t('songs-search-start')}</p>
        </div>
      </app-modal>
      <song-version-dialog id="add-song-version-dialog"></song-version-dialog>
      <song-twice-dialog id="song-twice-dialog"></song-twice-dialog>

      <app-modal
        id="delete-setlist-modal"
        type="confirm"
        heading=${t('confirm-setlist-delete-heading')}
        confirm-label=${t('confirm-setlist-delete-button')}
      >
        <p id="delete-setlist-text"></p>
      </app-modal>

      <app-modal
        id="move-setlist-modal"
        type="confirm"
        heading=${t('confirm-setlist-move-heading')}
        confirm-label=${t('confirm-setlist-move-button')}
      >
        <p id="move-setlist-text"></p>
      </app-modal>

      <app-modal
        id="delete-song-modal"
        type="confirm"
        heading=${t('confirm-song-remove-heading')}
        confirm-label=${t('confirm-song-remove-button')}
      >
        <p id="delete-song-text"></p>
      </app-modal>
    `
}

/**
 * A setlist: its overview, and each of its songs next to it. The page logic is
 * SetlistPage, which this starts when the view is shown and disposes of when
 * it is left, so nothing it did to the window, <body> or the menu is left behind.
 */
export class SetlistView extends PageView {
  static override properties = {
    ...PageView.properties,
    _state: { state: true },
    _copied: { state: true },
  }

  declare _state: 'loading' | 'choice' | 'ready' | 'sign-in' | 'denied' | 'unavailable'
  declare _copied: boolean
  /** The device's copy and link handoff. Tests can supply a session and storage of their own. */
  linkAccess = {
    find: findSetlistSpace,
    sync: syncLinkedSetlist,
    /* v8 ignore next -- standalone mode and the clipboard are supplied by the browser */
    separateBrowser: () => joinDevice().separateApp && currentInstallMode() !== 'installed',
    /* v8 ignore next -- tests supply a clipboard */
    copy: (text: string) => navigator.clipboard.writeText(text),
  }
  #page = new SetlistPageHost()
  #link = ''
  #guestShare?: string

  constructor() {
    super()
    this._state = 'loading'
    this._copied = false
  }

  /** This view is only shown for the setlist route */
  #setlistRoute() {
    const route = this.route
    /* v8 ignore next -- the router only shows this view for a setlist route */
    if (route?.name !== 'setlist') throw new Error('The setlist view has no setlist route')
    return route
  }

  #opening?: Promise<void>

  override firstUpdated() {
    this.#opening = this.#openLink()
  }

  // The shell gives the setlist a paint before starting background work. The
  // first Lit update starts the lookup, and the ready template only hosts the page.
  async initialContent(): Promise<void> {
    await this.updateComplete
    await this.#opening
  }

  async #openLink() {
    wakeLock.hold()
    this.#link = location.href
    // biome-ignore lint/plugin: the guest token is the link's fragment
    this.#guestShare = guestShareId(location.hash)
    const local = await this.linkAccess.find(this.#setlistRoute().setlistId)
    if (!this.isConnected) return
    if ((this.#guestShare || !local) && this.linkAccess.separateBrowser()) {
      this._state = 'choice'
    } else if (local) {
      await this.#showSetlist(local.id)
    } else {
      await this.#openHere()
    }
  }

  async #openHere() {
    this._state = 'loading'
    const { setlistId, songIndex } = this.#setlistRoute()
    const local = await this.linkAccess.find(setlistId)
    if (local) {
      await this.#showSetlist(local.id)
      return
    }
    if (!this.isConnected) return
    const outcome = await this.linkAccess.sync(setlistId)
    if (!this.isConnected) return
    if (outcome === 'ready') {
      await this.#showSetlist()
    } else if (this.#guestShare && outcome !== 'sync-failed') {
      await goTo(buildUrl({ name: 'share', fileId: this.#guestShare, songIndex }), {
        replace: true,
      })
    } else {
      this._state = outcome === 'sync-failed' ? 'unavailable' : outcome
    }
  }

  async #showSetlist(spaceId?: string) {
    this._state = 'ready'
    await this.updateComplete
    /* v8 ignore next -- the router can replace the view between the render and the page attaching */
    if (!this.isConnected) return
    const { setlistId, songIndex } = this.#setlistRoute()
    await this.#page.start(
      { root: this, setlistId, spaceId, songIndex, restoredState: this.restoredState },
      () => this.#setlistRoute()
    )
  }

  async #copyForApp() {
    try {
      await this.linkAccess.copy(this.#link)
      this._copied = true
    } catch {
      this.querySelector('input')?.select()
    }
  }

  /** How far each song (and the overview) was scrolled */
  override captureViewState() {
    return this.#page.captureViewState()
  }

  override updated(changed: PropertyValues<this>) {
    // Moves within this setlist (the first route was given to the page at the start)
    if (changed.get('route') !== undefined) this.#page.routeChanged(this.#setlistRoute())
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    wakeLock.letGo()
    this.#page.dispose()
  }

  override render() {
    if (this._state === 'ready') return setlistTemplate({ editable: true, shareable: true })

    const heading = {
      loading: t('status-setlist-loading'),
      choice: t('setlist-link-heading'),
      'sign-in': t('setlist-link-sign-in'),
      denied: t('setlist-not-found'),
      unavailable: t('share-unreachable'),
    }[this._state]
    return html`
      <app-header heading=${heading}></app-header>
      <main class="home-content">
        ${
          this._state === 'choice'
            ? html`
                <p>${t('setlist-link-handoff')}</p>
                <input readonly aria-label=${t('share-link-label')} .value=${this.#link}
                  @focus=${(event: FocusEvent) => (event.target as HTMLInputElement).select()} />
                <p>
                  <button class="btn" @click=${this.#copyForApp}>${this._copied ? t('storage-copied') : t('setlist-link-copy-for-app')}</button>
                  <button class="btn primary" @click=${this.#openHere}>${t('setlist-link-open-here')}</button>
                </p>`
            : nothing
        }
        ${
          this._state === 'sign-in'
            ? html`<sign-in-form .next=${buildUrl(this.#setlistRoute())} @email-code:signed-in=${this.#openHere}></sign-in-form>`
            : nothing
        }
        ${this._state === 'unavailable' ? html`<button class="btn" @click=${this.#openHere}>${t('action-try-again')}</button>` : nothing}
      </main>`
  }
}
customElements.define('setlist-view', SetlistView)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-view': SetlistView
  }
}
