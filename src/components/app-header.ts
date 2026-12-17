import type { PropertyValues } from 'lit'
import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { AppUpdateChangeEvent, appUpdate } from '../js/app-update.ts'
import { t } from '../js/text.ts'
import { sleep } from '../js/utils/sleep.ts'
import { WaitingImportsEvent, waitingImports } from '../js/waiting-imports.ts'
import './icon.ts'

/** The menu button was pressed; trigger is the button, to open the menu under */
export class HeaderMenuClickEvent extends Event {
  static readonly type = 'app-header:menu-click'
  readonly trigger: HTMLElement
  constructor(trigger: HTMLElement) {
    super(HeaderMenuClickEvent.type, { bubbles: true, composed: true })
    this.trigger = trigger
  }
}

/** The edit mode button was pressed */
export class EditModeToggleEvent extends Event {
  static readonly type = 'app-header:edit-mode-toggle'
  constructor() {
    super(EditModeToggleEvent.type, { bubbles: true, composed: true })
  }
}

/** The melody button was pressed: show the song's melody sheet, or its lyrics again */
export class MelodyToggleEvent extends Event {
  static readonly type = 'app-header:melody-toggle'
  constructor() {
    super(MelodyToggleEvent.type, { bubbles: true, composed: true })
  }
}

/** The info button was pressed */
export class HeaderInfoClickEvent extends Event {
  static readonly type = 'app-header:info-click'
  constructor() {
    super(HeaderInfoClickEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * AppHeader Component
 *
 * A flexible header component that adapts to different page contexts.
 *
 * Properties:
 * @property {String} title - The main title text to display
 * @property {Boolean} showEditToggle - Whether to show the edit mode toggle button
 * @property {Boolean} showInfoButton - Whether to show the info button
 * @property {Boolean} showMelodyToggle - Whether to show the button that switches the song between its lyrics and its melody sheet
 * @property {Boolean} melodyUnavailable - The song has no melody sheet: the button stays, greyed out, rather than disappearing
 * @property {Boolean} melodyMode - Whether the song is shown as its melody sheet (the button is pressed)
 * @property {Boolean} editMode - Current edit mode state (for styling the toggle button)
 * @property {String} phoneHeading - The title on a phone, if shorter than `heading` (the top row has little room)
 * @property {String} subheading - On a phone, a row of its own under the top row (not shown wider)
 * @property {String} subheader - A second header, a band across the full width under the header (and part of it: it floats and tucks away with it), e.g. who leads a setlist. Nothing when empty
 * @property {Boolean} tucked - On phones, the header is slid right out of the way (by a transform the page sets)
 *
 * Slots:
 * @slot controls - Page-specific controls (the song's key, capo and tempo). On phones they are a
 *   second row under the title; on wider screens they share the one row, before the icons
 * @slot live - The live icon: always right before the edit button, so it stays in one place
 * @slot subheader-tools - Icon buttons at the end of the second header (on the setlist's overview: print and share)
 * @slot actions - Buttons in the top row, after the title (e.g. the home page's create-setlist button)
 *
 * Events:
 * @fires EditModeToggleEvent - When the edit mode button is pressed
 * @fires HeaderInfoClickEvent - When the info button is pressed
 * @fires HeaderMenuClickEvent - When the menu button is pressed (trigger: the button)
 *
 * CSS Parts:
 * @csspart header - The main header element
 * @csspart nav-button - The navigation menu button
 * @csspart title - The title text element
 * @csspart edit-toggle - The edit mode toggle button
 * @csspart info-button - The info button
 */
export class AppHeader extends LitElement {
  static override properties = {
    heading: { type: String, attribute: 'heading' },
    showEditToggle: { type: Boolean, attribute: 'show-edit-toggle' },
    showInfoButton: { type: Boolean, attribute: 'show-info-button' },
    showMelodyToggle: { type: Boolean, attribute: 'show-melody-toggle' },
    // (reflected: the page below the header takes the sheet's colours while one is shown, style.css)
    melodyMode: { type: Boolean, reflect: true, attribute: 'melody-mode' },
    melodyUnavailable: { type: Boolean, attribute: 'melody-unavailable' },
    showLogo: { type: Boolean, attribute: 'show-logo' },
    editMode: { type: Boolean, reflect: true, attribute: 'edit-mode' },
    disableAnimation: { type: Boolean, attribute: 'disable-animation' },
    phoneHeading: { type: String, attribute: 'phone-heading' },
    subheading: { type: String },
    subheader: { type: String },
    subheaderTools: { type: Boolean, attribute: 'subheader-tools' },
    tucked: { type: Boolean, reflect: true },
    _slottedControls: { state: true }, // whether anything is in the controls slot
    _updateReady: { state: true }, // whether a new version of the app is waiting
    _waiting: { state: true }, // how many setlists from email wait to be made
  }

  declare heading: string
  declare showEditToggle: boolean
  declare showInfoButton: boolean
  declare showMelodyToggle: boolean
  declare melodyMode: boolean
  declare melodyUnavailable: boolean
  declare showLogo: boolean
  declare editMode: boolean
  declare disableAnimation: boolean
  declare phoneHeading: string
  declare subheading: string
  declare subheader: string
  /** Show the second header for the buttons in its `subheader-tools` slot, even with no text */
  declare subheaderTools: boolean
  declare tucked: boolean
  declare _slottedControls: boolean
  declare _updateReady: boolean
  declare _waiting: number

  _title: Ref<HTMLElement>
  _previousTitle: string
  _animating: boolean
  /** Set by setTitleInstant for the one update it causes; not reactive, so it causes no other */
  _instant: boolean
  _displayTitle: string
  _displayPhone: string
  _displaySub: string

  static override styles = css`
    :host {
      display: block;
      /* Sticky, opaque and full width, at the top: in the installed iPhone app (iOS 26 and later) the system
         blurs the top of the page unless WebKit finds a fixed or sticky element there, at least 90% of the
         width, with an opaque background and no backdrop-filter; then it paints the status bar in its colour
         instead. Where it floats over a song (below) it is fixed for the same reason. The colour is on the host too: WebKit reads the background of the element it finds, and that is the host,
         not the <header> in the shadow root. */
      position: sticky;
      top: 0;
      z-index: 1;
      background-color: var(--header-bg, #3498db);
      /* The space between things follows the device's text size (--font-base-auto), not the browser's rem
         and not the user's text setting, which would crowd the header */
      --gap: calc(var(--font-base-auto) * 0.4);
    }

    header {
      background-color: var(--header-bg, #3498db);
      color: var(--header-text, white);
      padding: calc(var(--gap) / 2) var(--gap);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      flex-shrink: 0;
      gap: var(--gap);
      width: 100%;
      max-width: 100%;
      box-sizing: border-box;
      min-width: 0;
      overflow: hidden;
      transition: height 0.3s ease-in-out;
    }

    /* A second header: a band under the first, across its width, a shade lighter */
    .subheader {
      padding: 0.35rem var(--gap);
      text-align: left;
      font-size: var(--font-ui-small);
      font-weight: 600;
      letter-spacing: 0.02em;
      background-color: color-mix(in srgb, var(--header-bg), white 14%);
      color: var(--header-text, white);
      border-top: 1px solid color-mix(in srgb, var(--header-bg), white 25%);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--gap);
    }

    .subheader-text {
      flex: 1;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .subheader-tools {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-shrink: 0;
    }

    /* Larger padding and gap on tablet/desktop */
    @media (min-width: 48rem) {
      header {
        padding: 0.5rem 1.5rem;
        gap: 1.5rem;
        flex-wrap: nowrap;
      }
    }

    /* Top row: menu, title, then the icons. Under it, on phones, the controls */
    .header-row-1 {
      display: flex;
      align-items: center;
      gap: var(--gap);
      flex: 1;
      min-width: 0;
    }

    .header-icons {
      display: flex;
      align-items: center;
      gap: var(--gap);
      flex-shrink: 0;
    }

    .header-row-2 {
      display: flex;
      align-items: center;
      gap: var(--gap);
    }

    .nav-menu-button {
      background: none;
      border: none;
      color: var(--header-text, white);
      cursor: pointer;
      padding: 0.5rem;
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      transition:
        transform 0.2s,
        background-color 0.2s;
      border-radius: 4px;
      min-width: 44px;
      min-height: 44px;
    }

    /* A new version of the app is ready, or a setlist from email waits: a dot on the menu button's corner, which takes no room */
    .update-dot {
      position: absolute;
      top: 6px;
      right: 6px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--update-dot, #f39c12);
      border: 2px solid var(--header-bg, #2c3e50);
      box-sizing: content-box;
    }

    .nav-menu-button:hover {
      background-color: rgba(255, 255, 255, 0.15);
      transform: scale(1.05);
    }

    .nav-menu-button:active {
      transform: scale(0.95);
    }

    .title {
      font-size: var(--font-ui);
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: opacity 0.3s ease-in-out;
      display: flex;
      align-items: center;
      gap: var(--gap);
    }

    .title.fade-out {
      opacity: 0;
    }

    .logo {
      width: 32px;
      height: 32px;
      flex-shrink: 0;
    }

    ::slotted(.header-controls-slot) {
      display: flex;
      align-items: center;
      gap: var(--gap);
      transition: opacity 0.3s ease-in-out;
      flex-wrap: nowrap;
      flex-shrink: 1;
      min-width: 0;
      overflow: hidden;
    }

    .header-row-1 .title {
      flex: 1;
      min-width: 0;
    }

    .narrow {
      display: none;
    }

    .subtitle {
      display: none;
    }

    /* Phones: the controls take a row of their own, as little of it as they need */
    @media (max-width: 47.99rem) {
      header {
        padding: calc(var(--gap) / 2) var(--gap);
        gap: 0;
      }

      /* (a basis of its own width, so that what comes after wraps to a row of its own) */
      .header-row-1 {
        flex: 1 1 100%;
      }

      :host {
        /* How far in from the header's padding the menu icon's drawing starts: the button's
           padding (0.5rem) and the space the icon leaves round its lines (6px) */
        --edge: calc(0.5rem + 6px);
      }

      /* Floating over the page, and slid up out of the way by a transform following the scrolling
         (set by the page: see header-autohide.ts). Fixed, not absolute: iOS's blur of the top of the
         page is lifted only by a fixed or sticky element there (see :host above). On a phone the page
         is the whole screen, so it is in the same place. */
      :host([floating]) {
        position: fixed;
        inset: 0 0 auto;
        z-index: 10;
      }

      :host([tucked]) {
        visibility: hidden;
      }

      .wide {
        display: none;
      }

      .narrow {
        display: inline;
      }

      /* A row of its own, under the top row, for the rest of the title (a setlist's name) */
      .subtitle {
        display: block;
        width: 100%;
          padding-left: var(--edge);
        box-sizing: border-box;
        /* The same height as the key's row, which the overview and a song swap (the key's box has
           a 2px border): the header must not change height between them */
        font-size: var(--font-ui);
        padding-block: calc(0.2rem + 2px);
        line-height: 1.2;
        opacity: 0.85;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        transition: opacity 0.3s ease-in-out;
      }

      .subtitle.fade-out {
        opacity: 0;
      }

      .header-row-2 {
        width: 100%;
        justify-content: flex-start;
        flex-wrap: wrap;
        line-height: 1.2;
      }

      /* The key and the rest line up with the menu icon's edge, not indented from it: the
         controls' own padding and border (musical-metadata-display's) are taken off */
      slot[name='controls'] {
        display: flex;
        margin-left: calc(var(--edge) - 2px - 0.45rem);
      }
    }

    /* Tablet/desktop: one row, the controls before the icons */
    @media (min-width: 48rem) {
      .header-row-1 {
        display: contents;
      }

      .header-row-1 .title {
        flex: 0 1 auto;
      }

      .header-row-2 {
        order: 1;
        justify-content: flex-end;
        flex: 1;
        flex-wrap: nowrap;
        white-space: nowrap;
      }

      .header-icons {
        order: 2;
      }
    }

    /* Buttons that stay in the top row, at its end (slot="actions") */
    .header-actions {
      display: flex;
      align-items: center;
      gap: var(--gap);
      margin-left: auto;
    }

    /* Nothing to show in a second row */
    .header-row-2[hidden] {
      display: none !important;
    }

    .icon-button {
      background: none;
      border: 2px solid var(--header-text, white);
      color: var(--header-text, white);
      width: var(--header-button, 2.5rem);
      height: var(--header-button, 2.5rem);
      min-width: var(--header-button, 2.5rem);
      min-height: var(--header-button, 2.5rem);
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: var(--font-icon);
      font-weight: bold;
      /* (not "all": the size follows the window and the text size, and the song under the
         header follows its height, so an animated size left the song a frame behind it) */
      transition:
        background-color 0.2s,
        border-color 0.2s,
        color 0.2s,
        box-shadow 0.2s,
        transform 0.2s;
      flex-shrink: 0;
    }

    /* The i alone, bolder, to match the weight of the circle round it */
    .info-button app-icon {
      --icon-stroke: 3.5;
    }

    .icon-button:hover {
      background-color: rgba(255, 255, 255, 0.2);
      transform: scale(1.05);
    }

    .edit-toggle.active,
    .melody-toggle.active {
      background-color: var(--button-bg, white);
      border-color: var(--button-bg, white);
      color: var(--header-bg, #3498db);
      box-shadow: 0 0 0 3px rgba(52, 152, 219, 0.3);
    }

    /* A song with no lead sheet: the button stays, greyed out */
    .icon-button:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .icon-button:disabled:hover {
      background-color: transparent;
      transform: none;
    }

    .edit-toggle.active:hover,
    .melody-toggle.active:hover {
      background-color: rgba(255, 255, 255, 0.9);
      border-color: rgba(255, 255, 255, 0.9);
      transform: scale(1.05);
    }
  `

  constructor() {
    super()
    this._title = createRef()
    this.heading = ''
    this.showEditToggle = false
    this.showInfoButton = false
    this.showMelodyToggle = false
    this.melodyMode = false
    this.melodyUnavailable = false
    this.showLogo = false
    this.editMode = false
    this.disableAnimation = false
    this.phoneHeading = ''
    this.subheading = ''
    this.subheader = ''
    this.subheaderTools = false
    this.tucked = false
    this._slottedControls = false
    this._updateReady = appUpdate.ready
    this._waiting = waitingImports.waiting.length
    this._previousTitle = ''
    this._animating = false
    this._instant = false
    this._displayTitle = '' // The title actually shown in the UI
    this._displayPhone = ''
    this._displaySub = ''
  }

  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener(AppUpdateChangeEvent.type, this._onUpdateChange)
    window.addEventListener(WaitingImportsEvent.type, this._onWaiting)
    this._updateReady = appUpdate.ready
    this._waiting = waitingImports.waiting.length
    // Initialize display title
    this._commitTitle()
  }

  override disconnectedCallback() {
    window.removeEventListener(AppUpdateChangeEvent.type, this._onUpdateChange)
    window.removeEventListener(WaitingImportsEvent.type, this._onWaiting)
    super.disconnectedCallback()
  }

  _onUpdateChange = (event: AppUpdateChangeEvent): void => {
    this._updateReady = event.ready
  }

  _onWaiting = (event: WaitingImportsEvent): void => {
    this._waiting = event.waiting.length
  }

  override willUpdate(changedProperties: PropertyValues<this>): void {
    // Without animation the new heading is shown by this very update
    if (this._titleChanged(changedProperties) && (this.disableAnimation || this._instant)) {
      this._commitTitle()
    }
  }

  override updated(changedProperties: PropertyValues<this>): void {
    super.updated(changedProperties)

    // Animate a title change (one already running shows the latest heading when done)
    if (this._titleChanged(changedProperties) && !this._animating) {
      this._animateTransition()
    }
  }

  /** All the title's texts as one, to see whether any changed */
  _titleKey(): string {
    return [this.heading, this.phoneHeading, this.subheading].join('\0')
  }

  _titleChanged(changed: PropertyValues<this>): boolean {
    const touched =
      changed.has('heading') || changed.has('phoneHeading') || changed.has('subheading')
    return touched && this._titleKey() !== this._previousTitle
  }

  /** Show the title's texts as they now are */
  _commitTitle(): void {
    this._displayTitle = this.heading
    this._displayPhone = this.phoneHeading
    this._displaySub = this.subheading
    this._previousTitle = this._titleKey()
  }

  async _animateTransition(): Promise<void> {
    this._animating = true

    // Fade out the old title (Lit keeps the same element across renders)
    const titleEls = this.renderRoot.querySelectorAll('.title, .subtitle')
    for (const el of titleEls) el.classList.add('fade-out')

    // Wait for fade-out to complete
    await sleep(300)

    // Update the displayed title
    this._commitTitle()
    this.requestUpdate()

    // Wait for re-render
    await this.updateComplete

    // Fade in the new one
    requestAnimationFrame(() => {
      for (const el of titleEls) el.classList.remove('fade-out')
    })

    // Wait for fade-in to complete
    await sleep(300)

    this._animating = false

    // The heading may have changed again while fading: show the latest
    if (this._titleKey() !== this._previousTitle) {
      this._animateTransition()
    }
  }

  // Public method to update without animation
  setTitleInstant(newTitle: string): void {
    this._instant = true
    this.heading = newTitle
    this.updateComplete.then(() => {
      this._instant = false
    })
  }

  _onControlsSlotChange(event: Event): void {
    this._slottedControls = (event.target as HTMLSlotElement).assignedElements().length > 0
  }

  override render() {
    return html`
      <header part="header">
        <!-- Row 1: menu, title and icons -->
        <div class="header-row-1">
          <button
            class="nav-menu-button"
            part="nav-button"
            @click=${this._handleNavMenuClick}
            aria-label=${this._updateReady ? t('menu-label-update') : this._waiting ? t('menu-label-waiting') : t('menu-label')}
          >
            <app-icon name="menu" size="24"></app-icon>
            ${this._updateReady || this._waiting ? html`<span class="update-dot" aria-hidden="true"></span>` : ''}
          </button>
          <div class="title" part="title" ${ref(this._title)}>
            ${this.showLogo ? html`<img src="/icons/favicon-light.svg" alt="" class="logo" />` : ''}
            <span class="wide">${this._displayTitle}</span>
            <span class="narrow">${this._displayPhone || this._displayTitle}</span>
          </div>
          <div class="header-actions"><slot name="actions"></slot></div>
          <div class="header-icons">
            ${
              this.showMelodyToggle
                ? html`
                  <button
                    class="icon-button melody-toggle ${this.melodyMode ? 'active' : ''}"
                    part="melody-toggle"
                    @click=${this._handleMelodyToggle}
                    aria-label=${
                      this.melodyUnavailable
                        ? t('leadsheet-none')
                        : this.melodyMode
                          ? t('leadsheet-show-lyrics')
                          : t('leadsheet-show')
                    }
                    title=${this.melodyUnavailable ? t('leadsheet-none') : nothing}
                    aria-pressed=${this.melodyMode ? 'true' : 'false'}
                    ?disabled=${this.melodyUnavailable}
                  >
                    <app-icon name="treble-clef"></app-icon>
                  </button>
                `
                : ''
            }
            <slot name="live"></slot>
            ${
              this.showEditToggle
                ? html`
                  <button
                    class="icon-button edit-toggle ${this.editMode ? 'active' : ''}"
                    part="edit-toggle"
                    @click=${this._handleEditToggle}
                    aria-label=${t('header-edit-toggle')}
                  >
                    <app-icon name="edit"></app-icon>
                  </button>
                `
                : ''
            }
            ${
              this.showInfoButton
                ? html`
                  <button
                    class="icon-button info-button"
                    part="info-button"
                    @click=${this._handleInfoClick}
                    aria-label=${t('header-info')}
                  >
                    <app-icon name="info-mark"></app-icon>
                  </button>
                `
                : ''
            }
          </div>
        </div>

        ${
          this._displaySub
            ? html`<div class="subtitle" part="subtitle">${this._displaySub}</div>`
            : ''
        }

        <!-- Row 2: the page's controls (on phones, under the top row) -->
        <div class="header-row-2" ?hidden=${!this._slottedControls}>
          <slot name="controls" @slotchange=${this._onControlsSlotChange}></slot>
        </div>
      </header>
      ${
        this.subheader || this.subheaderTools
          ? html`<div class="subheader" part="subheader">
            <span class="subheader-text">${this.subheader}</span>
            <span class="subheader-tools"><slot name="subheader-tools"></slot></span>
          </div>`
          : ''
      }
    `
  }

  _handleNavMenuClick(event: Event): void {
    this.dispatchEvent(new HeaderMenuClickEvent(event.currentTarget as HTMLElement))
  }

  _handleEditToggle() {
    this.dispatchEvent(new EditModeToggleEvent())
  }

  _handleMelodyToggle() {
    this.dispatchEvent(new MelodyToggleEvent())
  }

  _handleInfoClick() {
    this.dispatchEvent(new HeaderInfoClickEvent())
  }
}

// Define the custom element
customElements.define('app-header', AppHeader)

declare global {
  interface HTMLElementTagNameMap {
    'app-header': AppHeader
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [HeaderMenuClickEvent.type]: HeaderMenuClickEvent
    [EditModeToggleEvent.type]: EditModeToggleEvent
    [MelodyToggleEvent.type]: MelodyToggleEvent
    [HeaderInfoClickEvent.type]: HeaderInfoClickEvent
  }
}
