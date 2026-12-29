import { ContextConsumer } from '@lit/context'
import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { AppUpdateChangeEvent, appUpdate } from '../js/app/app-update.ts'
import { WaitingImportsEvent, waitingImports } from '../js/import/waiting-imports.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import './icon.ts'
import { type HelpPage, helpFor } from '../js/app/help-content.ts'
import { goTo } from '../js/app/navigation.ts'
import { routeContext } from '../js/app/route-context.ts'
import { DialogPopup } from '../js/dialog-popup.ts'
import { pastedSetlistLink } from '../js/share/setlist-link.ts'
import { HeaderMenuClickEvent } from './app-header.ts'

/** The back item was chosen */
export class MenuBackClickEvent extends Event {
  static readonly type = 'nav-menu:back-click'
  constructor() {
    super(MenuBackClickEvent.type, { bubbles: true, composed: true })
  }
}

/** The setlist overview item was chosen */
export class MenuOverviewClickEvent extends Event {
  static readonly type = 'nav-menu:overview-click'
  constructor() {
    super(MenuOverviewClickEvent.type, { bubbles: true, composed: true })
  }
}

/** A song in the setlist was chosen; index is its place in the setlist */
export class MenuSongClickEvent extends Event {
  static readonly type = 'nav-menu:song-click'
  readonly index: number
  constructor(index: number) {
    super(MenuSongClickEvent.type, { bubbles: true, composed: true })
    this.index = index
  }
}

/**
 * NavMenu Component
 *
 * A navigation menu used across the application, shown in a modal <dialog> under
 * its trigger (see DialogPopup).
 * Contains links to main sections (Setlists, Songs, Preferences, Bookmarklet)
 * and optionally a back button.
 *
 * It opens from its trigger: the button named by its `for` attribute (a button
 * id, as with <label for>), or the menu button of an <app-header>, which fires
 * nav-menu-click.
 *
 *   <button id="nav-menu-button">…</button>
 *   <nav-menu for="nav-menu-button"></nav-menu>
 *
 * Properties:
 * @property {String} for - id of the button that opens the menu
 * @property {Boolean} showBackButton - Whether to show the back button
 * @property {String} backLabel - Label for the back button (default: "Back")
 * @property {String} popoverId - ID for the popover element (default: "nav-menu-popover")
 *
 * Events:
 * @fires MenuBackClickEvent - When the back item is chosen
 * @fires MenuOverviewClickEvent - When the setlist overview item is chosen
 * @fires MenuSongClickEvent - When a song in the setlist is chosen (index)
 *
 * CSS Parts:
 * @csspart popover - The popover container
 * @csspart nav - The nav element
 * @csspart nav-item - Each navigation item
 * @csspart back-button - The back button
 */
export class NavMenu extends LitElement {
  static override properties = {
    triggerId: { type: String, attribute: 'for' },
    showBackButton: { type: Boolean, attribute: 'show-back-button' },
    backLabel: { type: String, attribute: 'back-label' },
    popoverId: { type: String, attribute: 'popover-id' },
    songs: { type: Array, attribute: false },
    showOverviewLink: { type: Boolean, attribute: 'show-overview-link' },
    setlistTitle: { type: String, attribute: 'setlist-title' },
    // Preferences are only rendered once first opened: they load pad sets from Drive
    _preferencesOpened: { state: true },
    // The same for the media player's settings, which list the pad sets
    _mediaOpened: { state: true },
    _updateReady: { state: true }, // whether a new version of the app is waiting
    _waiting: { state: true }, // how many setlists from email wait to be made
    _helpPage: { state: true }, // the help for the page being shown, if there is some
  }

  declare triggerId: string
  declare showBackButton: boolean
  declare backLabel: string
  declare popoverId: string
  declare songs: { title: string }[]
  declare showOverviewLink: boolean
  declare setlistTitle: string
  declare _preferencesOpened: boolean
  declare _mediaOpened: boolean
  declare _updateReady: boolean
  declare _waiting: number
  declare _helpPage: HelpPage | undefined

  _popup: DialogPopup
  _preferencesModal: Ref<AppModal>
  _mediaModal: Ref<AppModal>
  #setlistLinkModal = createRef<AppModal>()
  _helpModal: Ref<AppModal>
  triggerButton: HTMLElement | null
  _root?: Node

  static override styles = css`
    :host {
      display: contents;
    }

    * {
      box-sizing: border-box;
    }

    .nav-menu-popover {
      color: var(--text-color, #2c3e50);
      border: none;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      padding: 0;
      background: var(--bg-secondary, white);
      min-width: 250px;
      max-width: 90vw;
      max-height: 80dvh;
      margin: 0;
      position: fixed;
      inset: unset;
      overflow-y: auto;
      /* Start positioned off-screen to prevent flash */
      top: -9999px;
      left: -9999px;
    }

    .nav-menu-popover::backdrop {
      background-color: transparent;
    }

    .nav-menu {
      display: flex;
      flex-direction: column;
      padding: 0.5rem 0;
      width: 100%;
    }

    .nav-menu-item {
      display: flex;
      align-items: center;
      gap: 1rem;
      padding: 1rem 1.5rem;
      text-decoration: none;
      color: var(--text-color, #2c3e50);
      background: transparent;
      border: none;
      font-size: var(--font-ui);
      font-family: inherit;
      cursor: pointer;
      transition: background-color 0.2s;
      width: 100%;
      text-align: left;
      box-sizing: border-box;
    }

    /* A new version is ready: the first item, picked out */
    .nav-menu-item.update-item {
      font-weight: 600;
      border-bottom: 1px solid var(--border-color, #ecf0f1);
      background: color-mix(in srgb, var(--update-dot, #f39c12) 18%, transparent);
    }

    .nav-menu-item:hover {
      background-color: var(--bg-tertiary, #ecf0f1);
    }

    .nav-menu-item:active {
      background-color: var(--hover-bg, rgba(0, 0, 0, 0.1));
    }

    .nav-icon {
      flex-shrink: 0;
      color: var(--color-primary, #2477ad);
    }

    .setlist-section {
      margin-bottom: 0.5rem;
      padding-bottom: 0.5rem;
      position: relative;
    }

    .setlist-section::after {
      content: '';
      position: absolute;
      bottom: 0;
      left: 0;
      right: 0;
      height: 3px;
      background: var(--border-light, #ecf0f1);
    }

    .section-title {
      padding: 0.5rem 1.5rem;
      font-size: var(--font-ui);
      font-weight: 600;
      color: var(--text-secondary, #5f6b6d);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .song-item {
      font-size: var(--font-ui);
    }
  `

  constructor() {
    super()
    this._popup = new DialogPopup(this, { position: dialog => this._positionPopover(dialog) })
    this._preferencesModal = createRef()
    this._mediaModal = createRef()
    this._helpModal = createRef()
    this.showBackButton = false
    this.backLabel = 'Back'
    this.popoverId = 'nav-menu-popover'
    this.triggerButton = null
    this.songs = []
    this._updateReady = appUpdate.ready
    this._waiting = waitingImports.waiting.length
    this.showOverviewLink = false
    this.setlistTitle = 'Setlist'
    // The menu outlives the views: close it when the view changes. (Not for a move within
    // a view, such as a search typed in the library or a swipe to another song: the user
    // may have the menu open by then.) Choosing a link closes it too: see _onClick
    let viewName: string | null | undefined = null
    new ContextConsumer(this, {
      context: routeContext,
      subscribe: true,
      callback: route => {
        this._helpPage = helpFor(route)
        if (route?.name !== viewName) this.close()
        viewName = route?.name
      },
    })
  }

  /** The <dialog> the menu is in (once rendered) */
  get dialog(): HTMLDialogElement | undefined {
    return this._popup.element
  }

  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener(AppUpdateChangeEvent.type, this._onUpdateChange)
    window.addEventListener(WaitingImportsEvent.type, this._onWaiting)
    this._updateReady = appUpdate.ready
    this._waiting = waitingImports.waiting.length
    // Open from the trigger button, or from an app-header's menu button
    this._onRootClick = this._onRootClick.bind(this)
    this._onNavMenuClick = this._onNavMenuClick.bind(this)
    this._root = this.getRootNode()
    this._root.addEventListener('click', this._onRootClick)
    this._root.addEventListener(HeaderMenuClickEvent.type, this._onNavMenuClick)
  }

  _onUpdateChange = (event: AppUpdateChangeEvent): void => {
    this._updateReady = event.ready
  }

  _onWaiting = (event: WaitingImportsEvent): void => {
    this._waiting = event.waiting.length
  }

  override disconnectedCallback() {
    window.removeEventListener(AppUpdateChangeEvent.type, this._onUpdateChange)
    window.removeEventListener(WaitingImportsEvent.type, this._onWaiting)
    super.disconnectedCallback()
    this._root?.removeEventListener('click', this._onRootClick)
    this._root?.removeEventListener(HeaderMenuClickEvent.type, this._onNavMenuClick)
  }

  _onRootClick(e: Event): void {
    if (!this.triggerId) return
    const trigger = e
      .composedPath()
      .find((el): el is HTMLElement => el instanceof HTMLElement && el.id === this.triggerId)
    if (trigger) this.toggle(trigger)
  }

  _onNavMenuClick(e: Event): void {
    this.toggle((e as HeaderMenuClickEvent).trigger)
  }

  // Position the menu under the trigger button
  _positionPopover(dialog: HTMLDialogElement): void {
    if (!this.triggerButton) return
    const buttonRect = this.triggerButton.getBoundingClientRect()
    dialog.style.top = `${buttonRect.bottom + 4}px`
    dialog.style.left = `${buttonRect.left}px`
  }

  override render() {
    return html`
      <dialog
        id="${this.popoverId}"
        ${ref(this._popup.ref)}
        class="nav-menu-popover"
        part="popover"
        aria-label=${t('menu-label')}
        @click=${this._onClick}
        @close=${this._popup.onClose}
      >
        <nav class="nav-menu" part="nav">
          ${
            this._updateReady
              ? html`
                <button
                  class="nav-menu-item update-item"
                  part="nav-item update-item"
                  @click=${() => {
                    this.close()
                    appUpdate.apply()
                  }}
                >
                  <app-icon name="refresh" size="20" class="nav-icon"></app-icon>
                  <span>${t('menu-update-ready')}</span>
                </button>
              `
              : ''
          }
          ${
            this._waiting
              ? html`
                <a href="/import-setlist" class="nav-menu-item update-item" part="nav-item waiting-item">
                  <app-icon name="upload" size="20" class="nav-icon"></app-icon>
                  <span>${t('menu-email-imports', { count: this._waiting })}</span>
                </a>
              `
              : ''
          }
          ${
            this.showOverviewLink || this.songs?.length > 0
              ? html`
                <div class="setlist-section">
                  <div class="section-title">${this.setlistTitle}</div>
                  ${
                    this.showOverviewLink
                      ? html`
                        <button
                          class="nav-menu-item"
                          part="nav-item overview-item"
                          @click=${this._handleOverviewClick}
                        >
                          <app-icon name="grid" size="20" class="nav-icon"></app-icon>
                          <span>${t('menu-overview')}</span>
                        </button>
                      `
                      : ''
                  }
                  ${this.songs?.map(
                    (song, index) => html`
                      <button
                        class="nav-menu-item song-item"
                        part="nav-item song-item"
                        @click=${() => this._handleSongClick(index)}
                      >
                        <app-icon name="music" size="20" class="nav-icon"></app-icon>
                        <span>${song.title}</span>
                      </button>
                    `
                  )}
                </div>
              `
              : ''
          }
          ${
            this.showBackButton
              ? html`
                <button
                  class="nav-menu-item"
                  part="nav-item back-button"
                  @click=${this._handleBackClick}
                  style="margin-bottom: 0.5rem; padding-bottom: 1rem; border-bottom: 1px solid #ecf0f1;"
                >
                  <app-icon name="arrow-left" size="20" class="nav-icon"></app-icon>
                  <span>${this.backLabel}</span>
                </button>
              `
              : ''
          }

          <a href="/" class="nav-menu-item" part="nav-item">
            <app-icon name="calendar" size="20" class="nav-icon"></app-icon>
            <span>${t('menu-setlists')}</span>
          </a>

          <button class="nav-menu-item" part="nav-item" @click=${this.#showSetlistLink}>
            <app-icon name="share" size="20" class="nav-icon"></app-icon>
            <span>${t('setlist-link-open')}</span>
          </button>

          <a href="/songs" class="nav-menu-item" part="nav-item">
            <app-icon name="music" size="20" class="nav-icon"></app-icon>
            <span>${t('menu-library')}</span>
          </a>

          ${
            this._helpPage
              ? html`<button class="nav-menu-item" part="nav-item" @click=${this._handleHelpClick}>
                <app-icon name="help" size="20" class="nav-icon"></app-icon>
                <span>${t('menu-help', { title: this._helpPage.title })}</span>
              </button>`
              : nothing
          }

          <button class="nav-menu-item" part="nav-item" @click=${this._handlePreferencesClick}>
            <app-icon name="settings" size="20" class="nav-icon"></app-icon>
            <span>${t('menu-preferences')}</span>
          </button>

          <a href="/account" class="nav-menu-item" part="nav-item">
            <app-icon name="layers" size="20" class="nav-icon"></app-icon>
            <span>${t('menu-account')}</span>
          </a>

          <button class="nav-menu-item" part="nav-item" @click=${this._handleMediaClick}>
            <app-icon name="play" size="20" class="nav-icon"></app-icon>
            <span>${t('menu-media-player')}</span>
          </button>

          <a href="/import-song" class="nav-menu-item" part="nav-item">
                <app-icon name="upload" size="20" class="nav-icon"></app-icon>
                <span>${t('menu-import')}</span>
              </a>

          <a href="/device" class="nav-menu-item" part="nav-item">
            <app-icon name="device" size="20" class="nav-icon"></app-icon>
            <span>${t('menu-device')}</span>
          </a>
        </nav>
      </dialog>

      ${
        this._helpPage
          ? html`<app-modal
            ${ref(this._helpModal)}
            size="large"
            heading=${this._helpPage.title}
            @click=${this._onHelpClick}
          >
            <app-help .page=${this._helpPage}></app-help>
          </app-modal>`
          : nothing
      }

      <app-modal ${ref(this._preferencesModal)} size="fullscreen" heading=${t('menu-preferences')}>
        ${this._preferencesOpened ? html`<app-preferences></app-preferences>` : ''}
      </app-modal>

      <app-modal ${ref(this._mediaModal)} heading=${t('player-settings-heading')}>
        ${this._mediaOpened ? html`<media-player-settings folds></media-player-settings>` : ''}
      </app-modal>

      <app-modal ${ref(this.#setlistLinkModal)} heading=${t('setlist-link-open')}>
        <form @submit=${this.#openSetlistLink}>
          <label>
            ${t('setlist-link-paste')}
            <input name="link" type="text" inputmode="url" spellcheck="false" autocapitalize="off"
              autocomplete="off" required @input=${(event: Event) => (event.target as HTMLInputElement).setCustomValidity('')} />
          </label>
          <button type="submit">${t('setlist-link-open-button')}</button>
        </form>
      </app-modal>
    `
  }

  #showSetlistLink() {
    this.close()
    requestAnimationFrame(() => this.#setlistLinkModal.value?.show())
  }

  #openSetlistLink(event: SubmitEvent) {
    event.preventDefault()
    const form = event.currentTarget as HTMLFormElement
    const input = form.elements.namedItem('link') as HTMLInputElement
    const url = pastedSetlistLink(input.value, location.origin)
    if (!url) {
      input.setCustomValidity(t('setlist-link-invalid'))
      input.reportValidity()
      return
    }
    form.reset()
    this.#setlistLinkModal.value?.close()
    void goTo(url.href, { fresh: true })
  }

  /** A click in the menu: on its backdrop (closes it), or on a link (the router follows it) */
  _onClick(event: MouseEvent): void {
    this._popup.onClick(event)
    if (event.composedPath().some(node => node instanceof HTMLAnchorElement)) this.close()
  }

  _handleBackClick(): void {
    this.dispatchEvent(new MenuBackClickEvent())

    // Close the menu after back is clicked
    this.close()
  }

  _handleOverviewClick(): void {
    this.dispatchEvent(new MenuOverviewClickEvent())

    // Close the menu after overview is clicked
    this.close()
  }

  _handleSongClick(index: number): void {
    this.dispatchEvent(new MenuSongClickEvent(index))

    // Close the menu after song is clicked
    this.close()
  }

  /**
   * A link in the help: leave the help for where it goes. Preferences and the media player's
   * settings are modals, so that a setlist is not left to change them: open them over the page.
   */
  _onHelpClick(event: MouseEvent): void {
    const link = event
      .composedPath()
      .find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement)
    if (!link) return
    this._helpModal.value?.close()
    const path = new URL(link.href).pathname
    if (path !== '/preferences' && path !== '/media') return
    event.preventDefault()
    if (path === '/media') void this._handleMediaClick()
    else void this._handlePreferencesClick()
  }

  /** Help for the page being shown, in a modal */
  async _handleHelpClick(): Promise<void> {
    this.close()
    await import('./app-help.ts')
    // Wait for next frame to ensure the menu is closed before showing the modal
    requestAnimationFrame(() => this._helpModal.value?.show())
  }

  async _handlePreferencesClick(): Promise<void> {
    this.close()
    // The preferences panel (and the pad sets and media settings it brings) is not needed to
    // show the first view: load it when first asked for
    await import('./app-preferences.ts')
    this._preferencesOpened = true
    // Wait for next frame to ensure the menu is closed before showing the modal
    requestAnimationFrame(() => {
      const modal = this._preferencesModal.value
      if (modal) {
        modal.show()
      }
    })
  }

  /** The media player's settings, over the page: the ones the player's own button opens, there with the player off too */
  async _handleMediaClick(): Promise<void> {
    this.close()
    await import('./media-player-settings.ts')
    this._mediaOpened = true
    // Wait for next frame to ensure the menu is closed before showing the modal
    requestAnimationFrame(() => this._mediaModal.value?.show())
  }

  /** Open the menu, under the trigger button if it has one */
  show(trigger?: HTMLElement | null): void {
    if (trigger) this.triggerButton = trigger
    this._popup.show()
  }

  close(): void {
    this._popup.close()
  }

  /** Open or close the menu, positioned under the trigger button */
  toggle(trigger?: HTMLElement | null): void {
    if (trigger) this.triggerButton = trigger
    this._popup.toggle()
  }

  isOpen(): boolean {
    return this._popup.isOpen
  }
}

// Define the custom element
customElements.define('nav-menu', NavMenu)

declare global {
  interface HTMLElementTagNameMap {
    'nav-menu': NavMenu
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [MenuBackClickEvent.type]: MenuBackClickEvent
    [MenuOverviewClickEvent.type]: MenuOverviewClickEvent
    [MenuSongClickEvent.type]: MenuSongClickEvent
  }
}
