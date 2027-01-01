import { css, html, LitElement, nothing } from 'lit'
import {
  loadMediaSettings,
  type MediaSettings,
  saveMediaSettings,
} from '../js/media/media-settings.ts'
import type { PadSet } from '../js/media/pad-set-service.ts'
import { PadSetsController } from '../js/media/pad-sets-controller.ts'
import { t } from '../js/text.ts'
import './pad-set-upload.ts'
import { renderCheckboxSetting, renderSetting } from './setting-row.ts'
import { fieldStyles, settingStyles } from './shared-styles.ts'

/** The settings that are on or off */
type OnOffSetting = {
  [K in keyof MediaSettings]-?: MediaSettings[K] extends boolean ? K : never
}[keyof MediaSettings]

/** The choices for the loudest the pads can be, in percent */
const MAX_PAD_VOLUMES = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]

/** A screen tall enough for every setting, with none folded away */
const hasRoom = () => matchMedia('(min-height: 60rem)').matches

/** The media player settings changed; settings is the new settings */
export class MediaSettingsChangeEvent extends Event {
  static readonly type = 'media-player-settings:change'
  readonly settings: MediaSettings
  constructor(settings: MediaSettings) {
    super(MediaSettingsChangeEvent.type, { bubbles: true, composed: true })
    this.settings = settings
  }
}

/**
 * MediaPlayerSettings Component
 *
 * Global settings for the media player functionality.
 * Controls which features are enabled/disabled globally.
 *
 * Properties:
 * @property {Boolean} mediaPlayerEnabled - Master enable/disable for all media player features
 * @property {Boolean} padsEnabled - Enable/disable pad audio playback
 * @property {Boolean} metronomeEnabled - Enable/disable metronome/click track
 * @property {Boolean} stereoSplitEnabled - Enable L/R channel split (pads left, click right)
 *
 * Events:
 * @fires MediaSettingsChangeEvent - When any setting changes (settings)
 */
export class MediaPlayerSettings extends LitElement {
  static override properties = {
    mediaPlayerEnabled: { type: Boolean, attribute: false },
    padsEnabled: { type: Boolean, attribute: false },
    metronomeEnabled: { type: Boolean, attribute: false },
    stereoSplitEnabled: { type: Boolean, attribute: false },
    emphasiseDownbeat: { type: Boolean, attribute: false },
    autoDoubleClick: { type: Boolean, attribute: false },
    doubleClickBelowBpm: { type: Number, attribute: false },
    maxPadVolume: { type: Number, attribute: false },
    folds: { type: Boolean },
    _uploadOpen: { state: true },
    _padsUnfolded: { state: true },
  }

  declare mediaPlayerEnabled: boolean
  /** Fold the click's own settings, and the pads', away on a screen too short for them all (in a dialog, which must not scroll on a phone) */
  declare folds: boolean
  /** The upload form is open, under the select */
  declare _uploadOpen: boolean
  /** The pads' own settings are not folded away */
  declare _padsUnfolded: boolean
  declare padsEnabled: boolean
  declare metronomeEnabled: boolean
  declare stereoSplitEnabled: boolean
  declare emphasiseDownbeat: boolean
  declare autoDoubleClick: boolean
  declare doubleClickBelowBpm: number
  declare maxPadVolume: number

  _padSets: PadSetsController

  static override styles = [
    settingStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }

      .bpm-input {
        width: 6rem;
      }

      .padset-message {
        font-size: var(--font-ui-small);
        margin-top: 0.4rem;
        opacity: 0.8;
      }

      .padset-message.error {
        color: var(--color-danger, #e74c3c);
        opacity: 1;
      }
    `,
  ]

  constructor() {
    super()

    Object.assign(this, loadMediaSettings())
    this.folds = false
    this._uploadOpen = false
    this._padsUnfolded = hasRoom()

    this._padSets = new PadSetsController(this)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener(MediaSettingsChangeEvent.type, this.#onSettings)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.removeEventListener(MediaSettingsChangeEvent.type, this.#onSettings)
  }

  /** A setting was changed somewhere else (the player has a key for the downbeat): show it, and do not save over it */
  #onSettings = (event: MediaSettingsChangeEvent): void => {
    if (event.target !== this) Object.assign(this, event.settings)
  }

  _saveSettings(): void {
    const settings: MediaSettings = {
      mediaPlayerEnabled: this.mediaPlayerEnabled,
      padsEnabled: this.padsEnabled,
      metronomeEnabled: this.metronomeEnabled,
      stereoSplitEnabled: this.stereoSplitEnabled,
      emphasiseDownbeat: this.emphasiseDownbeat,
      autoDoubleClick: this.autoDoubleClick,
      doubleClickBelowBpm: this.doubleClickBelowBpm,
      maxPadVolume: this.maxPadVolume,
    }

    saveMediaSettings(settings)

    // Dispatch event so media player can react
    this.dispatchEvent(new MediaSettingsChangeEvent(settings))
  }

  /** Turn one of the settings on or off, and keep it */
  _turn(setting: OnOffSetting, on: boolean): void {
    this[setting] = on
    this._saveSettings()
  }

  /** The threshold, saved once it is a usable number (a half-typed one is left alone) */
  _handleBelowBpmInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value)
    if (!Number.isFinite(value) || value < 20 || value > 200) return
    this.doubleClickBelowBpm = Math.round(value)
    this._saveSettings()
  }

  _handleMaxPadVolumeChange(event: Event): void {
    this.maxPadVolume = Number((event.target as HTMLSelectElement).value)
    this._saveSettings()
  }

  /** What the select's "Upload a new pad set…" has for a value (no pad set has this id) */
  static readonly UPLOAD = 'upload-a-new-pad-set'

  /** The options for these pad sets */
  _renderPadOptions(sets: PadSet[]) {
    return sets.map(
      set => html`
        <option
          value=${set.id}
          .selected=${!this._uploadOpen && set.id === this._padSets.activeId}
        >
          ${set.name}
        </option>
      `
    )
  }

  /** A pad set was uploaded: the form has done its work, and the list has another set */
  async _onUploaded(): Promise<void> {
    this._uploadOpen = false
    await this._padSets.load(true)
  }

  async _handlePadSetChange(event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement
    if (select.value === MediaPlayerSettings.UPLOAD) {
      this._uploadOpen = true
      return
    }
    this._uploadOpen = false
    try {
      await this._padSets.select(select.value)
    } catch (error) {
      console.error('[MediaPlayerSettings] Failed to switch pad set:', error)
      select.value = this._padSets.activeId
    }
  }

  /** The select of the pad sets, what it is doing, and the upload form it opens */
  _renderPadSelect(disabled: boolean) {
    const { list, groups, activeId, loading, switching, error } = this._padSets
    return html`
      <select
        id="padset-select"
        name="padset-select"
        class="field"
        aria-describedby="padset-select-text"
        @change=${this._handlePadSetChange}
        ?disabled=${loading || switching || disabled}
      >
        ${
          // Selected on the option, not .value on the select: Lit sets the
          // select's value before rendering its options, so a value whose
          // option is new in this render was ignored
          list.length
            ? html`
                ${
                  activeId || this._uploadOpen
                    ? nothing
                    : html`<option value="" selected disabled>${t('mps-padset-choose')}</option>`
                }
                ${groups.map(group =>
                  group.name === null
                    ? this._renderPadOptions(group.sets)
                    : html`<optgroup label=${group.name}>
                        ${this._renderPadOptions(group.sets)}
                      </optgroup>`
                )}
              `
            : this._uploadOpen
              ? nothing
              : html`<option value="" selected disabled>${t('mps-padset-none-yet')}</option>`
        }
        <option value=${MediaPlayerSettings.UPLOAD} .selected=${this._uploadOpen}>
          ${t('mps-padset-upload')}
        </option>
      </select>
      ${loading || switching ? html`<div class="padset-message">${t('mps-padset-preparing')}</div>` : nothing}
      ${error ? html`<div class="padset-message error">${error}</div>` : nothing}
      ${
        this._uploadOpen
          ? html`<pad-set-upload @pad-set-upload:uploaded=${this._onUploaded}></pad-set-upload>`
          : nothing
      }
    `
  }

  /** What the pad select is for, or how to have a pad set when there are none */
  _padSetText() {
    if (this._padSets.list.length || this._padSets.loading) return t('mps-padset-text')
    return t('mps-padset-none')
  }

  /** The rows under the metronome: how its click sounds */
  _renderClickSettings(noClick: boolean) {
    const noDouble = noClick || !this.autoDoubleClick
    return html`
        ${renderCheckboxSetting(
          {
            id: 'stereo-split',
            label: t('mps-stereo'),
            description: t('mps-stereo-text'),
            indent: true,
            disabled: noClick,
          },
          this.stereoSplitEnabled,
          on => this._turn('stereoSplitEnabled', on)
        )}
        ${renderCheckboxSetting(
          {
            id: 'emphasise-downbeat',
            label: t('mps-downbeat'),
            description: t('mps-downbeat-text'),
            indent: true,
            disabled: noClick,
          },
          this.emphasiseDownbeat,
          on => this._turn('emphasiseDownbeat', on)
        )}
        ${renderCheckboxSetting(
          {
            id: 'double-click',
            label: t('mps-double'),
            description: t('mps-double-text'),
            indent: true,
            disabled: noClick,
          },
          this.autoDoubleClick,
          on => this._turn('autoDoubleClick', on)
        )}
        ${renderSetting(
          {
            id: 'double-click-below-bpm',
            label: t('mps-double-below'),
            indent: true,
            disabled: noDouble,
          },
          html`<input
            id="double-click-below-bpm"
            class="field bpm-input"
            type="number"
            inputmode="numeric"
            min="20"
            max="200"
            .value=${String(this.doubleClickBelowBpm)}
            ?disabled=${noDouble}
            @input=${this._handleBelowBpmInput}
          />`
        )}
    `
  }

  /** The rows under the pads: how loud they can be, and which they are */
  _renderPadSettings(noPads: boolean) {
    return html`
        ${renderSetting(
          {
            id: 'max-pad-volume',
            label: t('mps-pad-max'),
            description: t('mps-pad-max-text'),
            indent: true,
            disabled: noPads,
          },
          html`<select
            id="max-pad-volume"
            name="max-pad-volume"
            class="field"
            aria-describedby="max-pad-volume-text"
            ?disabled=${noPads}
            @change=${this._handleMaxPadVolumeChange}
          >
            ${MAX_PAD_VOLUMES.map(
              percent =>
                html`<option value=${percent} .selected=${percent === this.maxPadVolume}>${percent}%</option>`
            )}
          </select>`
        )}
        ${renderSetting(
          {
            id: 'padset-select',
            label: t('mps-padset'),
            description: this._padSetText(),
            indent: true,
            disabled: noPads,
          },
          this._renderPadSelect(noPads),
          { wide: true }
        )}
    `
  }

  /** Have the choice of pads in view: somebody came for it */
  async showPads(): Promise<void> {
    this._padsUnfolded = true
    await this.updateComplete
    this.renderRoot.querySelector('#padset-select')?.scrollIntoView({ block: 'center' })
  }

  /** The rows that belong to the one above, folded away behind a line of their own where that is asked for */
  _fold(summary: string, rows: unknown, open = hasRoom(), toggled?: (open: boolean) => void) {
    if (!this.folds) return rows
    return html`<details
      class="setting-fold"
      ?open=${open}
      @toggle=${(event: Event) => toggled?.((event.target as HTMLDetailsElement).open)}
    >
      <summary>${summary}</summary>
      ${rows}
    </details>`
  }

  override render() {
    // What depends on a setting that is off cannot be chosen
    const noPlayer = !this.mediaPlayerEnabled
    const noClick = noPlayer || !this.metronomeEnabled
    const noPads = noPlayer || !this.padsEnabled
    return html`
      <div class="settings">
        ${renderCheckboxSetting(
          { id: 'media-player-on', label: t('mps-player'), description: t('mps-player-text') },
          this.mediaPlayerEnabled,
          on => this._turn('mediaPlayerEnabled', on)
        )}
        ${renderCheckboxSetting(
          {
            id: 'metronome-on',
            label: t('mps-metronome'),
            description: t('mps-metronome-text'),
            disabled: noPlayer,
          },
          this.metronomeEnabled,
          on => this._turn('metronomeEnabled', on)
        )}
        ${this._fold(t('mps-click-more'), this._renderClickSettings(noClick))}
        ${renderCheckboxSetting(
          {
            id: 'pads-on',
            label: t('mps-pads'),
            description: t('mps-pads-text'),
            disabled: noPlayer,
          },
          this.padsEnabled,
          on => this._turn('padsEnabled', on)
        )}
        ${this._fold(
          t('mps-pads-more'),
          this._renderPadSettings(noPads),
          this._padsUnfolded,
          open => {
            this._padsUnfolded = open
          }
        )}
      </div>
    `
  }
}

// Define the custom element
customElements.define('media-player-settings', MediaPlayerSettings)

declare global {
  interface HTMLElementTagNameMap {
    'media-player-settings': MediaPlayerSettings
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [MediaSettingsChangeEvent.type]: MediaSettingsChangeEvent
  }
}
