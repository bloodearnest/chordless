import { css, html, LitElement } from 'lit'
import { ref } from 'lit/directives/ref.js'
import { DialogPopup } from '../js/dialog-popup.ts'
import { t } from '../js/text.ts'
import { frameBounds } from '../js/utils/frame.ts'

/** The BPM was changed with - or + */
export class BpmChangeEvent extends Event {
  static readonly type = 'song-settings:bpm-change'
  readonly value: number
  constructor(value: number) {
    super(BpmChangeEvent.type, { bubbles: true, composed: true })
    this.value = value
  }
}

/** A pad set was chosen for the song, or undefined for the device's own */
export class PadSetChoiceEvent extends Event {
  static readonly type = 'song-settings:pad-set-choice'
  readonly value: string | undefined
  constructor(value: string | undefined) {
    super(PadSetChoiceEvent.type, { bubbles: true, composed: true })
    this.value = value
  }
}

/** Reset was pressed */
export class SongResetClickEvent extends Event {
  static readonly type = 'song-settings:reset-click'
  constructor() {
    super(SongResetClickEvent.type, { bubbles: true, composed: true })
  }
}

/** The button that switches the song between its lyrics and its lead sheet was pressed */
export class SongMelodyToggleEvent extends Event {
  static readonly type = 'song-settings:melody-toggle'
  constructor() {
    super(SongMelodyToggleEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * SongSettingsPopover Component
 *
 * A popup, in a modal <dialog> under its trigger (see DialogPopup), containing
 * song editing controls (key, capo, BPM, reset).
 * All controls are rendered directly in this component to ensure proper grid alignment.
 */
export class SongSettingsPopover extends LitElement {
  static override properties = {
    popoverId: { type: String, attribute: 'popover-id' },
    bpmValue: { type: Number, attribute: 'bpm-value' },
    bpmLocked: { type: Boolean, attribute: 'bpm-locked' },
    bpmMin: { type: Number, attribute: 'bpm-min' },
    bpmMax: { type: Number, attribute: 'bpm-max' },
    mediaAvailable: { type: Boolean, attribute: false },
    padSetId: { type: String, attribute: false },
    padSets: { type: Array, attribute: false },
    melodyUnavailable: { type: Boolean, attribute: false },
    melodyMode: { type: Boolean, attribute: false },
  }

  declare popoverId: string
  declare bpmValue: number
  /** The tempo is the setlist's, and not this person's to change */
  declare bpmLocked: boolean
  declare bpmMin: number
  declare bpmMax: number
  /** The media player is on this device and switched on: its choices are shown */
  declare mediaAvailable: boolean
  /** This user's pad set for the song, if not the device's own */
  declare padSetId: string | undefined
  declare padSets: { id: string; name: string }[]
  /** The song has no lead sheet: its button stays, greyed out */
  declare melodyUnavailable: boolean
  /** The song is shown as its lead sheet (the button is pressed) */
  declare melodyMode: boolean

  _popup: DialogPopup
  triggerButton: HTMLElement | null

  static override styles = css`
    /* Room between the controls, and each a full touch target (48px), so a finger lands on the one it
       means: the key and capo pickers in the slots take the size too */
    :host {
      display: contents;
      --control-size: 3rem;
      --control-width: 3.5rem;
      --picker-button-size: var(--control-size);
      --picker-button-width: var(--control-width);
    }

    .settings-popover {
      background-color: var(--header-bg, #2c3e50);
      color: var(--header-text, #fff);
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 8px;
      padding: 1.25rem;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
      margin: 0;
      z-index: 1000;
      min-width: 250px;
      max-width: 90vw;
      max-height: 80dvh;
      overflow-y: auto;
      position: fixed;
      inset: unset;
      top: -9999px;
      left: -9999px;
    }

    .settings-popover::backdrop {
      background-color: rgba(0, 0, 0, 0.3);
    }

    .settings-content {
      display: grid;
      grid-template-columns: auto auto auto auto;
      column-gap: 1rem;
      row-gap: 1.25rem;
      align-items: center;
      color: var(--header-text, #fff);
    }

    .meta-label {
      opacity: 0.8;
      font-size: var(--font-ui-small);
      color: var(--header-text, #fff);
      margin: 0;
      white-space: nowrap;
    }

    /* The BPM row starts a row of its own, whether or not the capo picker above fills the
       first row's other two cells */
    .bpm-label {
      grid-column-start: 1;
    }

    .control-button {
      background-color: color-mix(in srgb, currentColor 20%, transparent);
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      color: var(--header-text, #fff);
      border-radius: 6px;
      min-width: var(--control-width);
      min-height: var(--control-size);
      padding: 0.4rem 0.6rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: var(--font-ui);
      font-weight: normal;
      font-family: inherit;
      text-align: center;
    }

    .control-button:disabled {
      opacity: 0.3;
      cursor: not-allowed;
    }

    .media-choice {
      grid-column: 2 / 5;
      min-height: var(--control-size);
      background-color: color-mix(in srgb, currentColor 20%, transparent);
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      color: var(--header-text, #fff);
      border-radius: 6px;
      padding: 0.4rem 0.6rem;
      font: inherit;
      font-size: var(--font-ui);
    }

    .media-choice option {
      color: #1a1a1a;
    }

    .bpm-value {
      color: var(--header-text, #fff);
      font-size: var(--font-ui);
      min-width: 4ch;
      text-align: center;
      font-family: inherit;
    }

    .reset-button,
    .melody-button {
      grid-column: 1 / 5;
      margin-top: 0.5rem;
      background-color: color-mix(in srgb, currentColor 20%, transparent);
      border: 2px solid color-mix(in srgb, currentColor 30%, transparent);
      color: var(--header-text, #fff);
      border-radius: 6px;
      min-width: var(--control-width);
      min-height: var(--control-size);
      padding: 0.4rem 0.6rem;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: var(--font-ui);
      font-weight: normal;
      font-family: inherit;
      text-align: center;
    }

    .melody-button[aria-pressed='true'] {
      background-color: var(--button-bg, white);
      border-color: var(--button-bg, white);
      color: var(--header-bg, #3498db);
    }

    /* A song with no lead sheet: the button stays, greyed out */
    .melody-button:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
  `

  constructor() {
    super()
    this._popup = new DialogPopup(this, { position: dialog => this._positionPopover(dialog) })
    this.popoverId = 'song-settings-popover'
    this.triggerButton = null
    this.bpmValue = 120
    this.bpmLocked = false
    this.bpmMin = 40
    this.bpmMax = 240
    this.mediaAvailable = false
    this.padSetId = undefined
    this.padSets = []
    this.melodyUnavailable = false
    this.melodyMode = false
  }

  /** The <dialog> (once rendered) */
  get dialog(): HTMLDialogElement | undefined {
    return this._popup.element
  }

  setTriggerButton(button: HTMLElement | null): void {
    this.triggerButton = button
  }

  _positionPopover(dialog: HTMLDialogElement): void {
    if (!this.triggerButton) return
    const buttonRect = this.triggerButton.getBoundingClientRect()
    const frame = frameBounds()
    const left = Math.min(buttonRect.left, frame.right - dialog.offsetWidth - 8)
    dialog.style.top = `${buttonRect.bottom + 4}px`
    dialog.style.left = `${Math.max(frame.left + 8, left)}px`
  }

  show(): void {
    this._popup.show()
  }

  close(): void {
    this._popup.close()
  }

  toggle(): void {
    this._popup.toggle()
  }

  isOpen(): boolean {
    return this._popup.isOpen
  }

  _handleBPMDecrement() {
    const newValue = Math.max(this.bpmMin, this.bpmValue - 1)
    if (newValue !== this.bpmValue) {
      this.dispatchEvent(new BpmChangeEvent(newValue))
    }
  }

  _handleBPMIncrement() {
    const newValue = Math.min(this.bpmMax, this.bpmValue + 1)
    if (newValue !== this.bpmValue) {
      this.dispatchEvent(new BpmChangeEvent(newValue))
    }
  }

  _handlePadSetChoice(event: Event) {
    const value = (event.target as HTMLSelectElement).value
    this.dispatchEvent(new PadSetChoiceEvent(value === '' ? undefined : value))
  }

  _renderMediaChoices() {
    if (!this.mediaAvailable) return ''
    // A pad set that is no longer there is still shown, so the choice can be seen and undone
    const padSets =
      this.padSets.some(set => set.id === this.padSetId) || !this.padSetId
        ? this.padSets
        : [...this.padSets, { id: this.padSetId, name: t('settings-pad-missing') }]
    return html`
      <label class="meta-label bpm-label" for="pad-set-choice">${t('settings-pads')}</label>
      <select id="pad-set-choice" class="media-choice" @change=${this._handlePadSetChoice}>
        <option value="" ?selected=${!this.padSetId}>${t('settings-pad-default')}</option>
        ${padSets.map(
          set =>
            html`<option value=${set.id} ?selected=${set.id === this.padSetId}>${set.name}</option>`
        )}
      </select>
    `
  }

  _handleMelodyToggle() {
    this.dispatchEvent(new SongMelodyToggleEvent())
  }

  _handleReset() {
    this.dispatchEvent(new SongResetClickEvent())
  }

  override render() {
    const canDecrementBPM = this.bpmValue > this.bpmMin
    const canIncrementBPM = this.bpmValue < this.bpmMax

    return html`
      <dialog
        id="${this.popoverId}"
        ${ref(this._popup.ref)}
        class="settings-popover"
        aria-label=${t('settings-label')}
        @click=${this._popup.onClick}
        @close=${this._popup.onClose}
      >
        <div class="settings-content">
          <!-- Row 1: Key selector and Capo selector -->
          <slot name="key-selector"></slot>
          <slot name="capo-selector"></slot>
          <!-- (and the instrument's pitch, for a song that has its own, where the pitch controls are on) -->
          <slot name="pitch-selector"></slot>

          <!-- Row 2: BPM controls -->
          <label class="meta-label bpm-label">${t('settings-bpm')}</label>
          <button
            class="control-button"
            @click=${this._handleBPMDecrement}
            ?disabled=${!canDecrementBPM || this.bpmLocked}
            aria-label=${t('settings-bpm-down')}
            type="button"
          >
            −
          </button>
          <span class="bpm-value">${this.bpmValue || '—'}</span>
          <button
            class="control-button"
            @click=${this._handleBPMIncrement}
            ?disabled=${!canIncrementBPM || this.bpmLocked}
            aria-label=${t('settings-bpm-up')}
            type="button"
          >
            +
          </button>

          <!-- Row 3: this user's pad set for the song -->
          ${this._renderMediaChoices()}

          <!-- The song as its lead sheet, or its lyrics -->
          <button
            class="melody-button"
            @click=${this._handleMelodyToggle}
            aria-pressed=${this.melodyMode ? 'true' : 'false'}
            ?disabled=${this.melodyUnavailable}
            type="button"
          >
            ${
              this.melodyUnavailable
                ? t('leadsheet-none')
                : this.melodyMode
                  ? t('leadsheet-show-lyrics')
                  : t('leadsheet-show')
            }
          </button>

          <!-- Last row: Reset -->
          <button class="reset-button" @click=${this._handleReset} type="button">
            ${t('settings-reset')}
          </button>
        </div>
      </dialog>
    `
  }
}

customElements.define('song-settings-popover', SongSettingsPopover)

declare global {
  interface HTMLElementTagNameMap {
    'song-settings-popover': SongSettingsPopover
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [BpmChangeEvent.type]: BpmChangeEvent
    [PadSetChoiceEvent.type]: PadSetChoiceEvent
    [SongResetClickEvent.type]: SongResetClickEvent
  }
}
