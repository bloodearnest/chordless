import { html, LitElement } from 'lit'
import type { PitchId } from '../js/instrument-pitch.ts'
import { t } from '../js/text.ts'
import type { Tuning } from '../js/tuning.ts'
import './icon.ts'
import type { PitchChangeEvent } from './pitch-selector.ts'
import type { SongCardBpmChangeEvent, SongCardKeyChangeEvent } from './song-card.ts'
import './pitch-selector.ts'
import type { TuningChangeEvent } from './tuning-selector.ts'
import './tuning-selector.ts'

/** A song's card was clicked; index is its place in the setlist */
export class OverviewSongClickEvent extends Event {
  static readonly type = 'setlist-overview:song-click'
  readonly index: number
  constructor(index: number) {
    super(OverviewSongClickEvent.type, { bubbles: true, composed: true })
    this.index = index
  }
}

/** A song's delete button was pressed */
export class OverviewSongDeleteEvent extends Event {
  static readonly type = 'setlist-overview:song-delete'
  readonly index: number
  constructor(index: number) {
    super(OverviewSongDeleteEvent.type, { bubbles: true, composed: true })
    this.index = index
  }
}

/** A song's structure button was pressed (docs/RECONCILE.md, "Structures") */
export class OverviewSongStructureEvent extends Event {
  static readonly type = 'setlist-overview:song-structure'
  readonly index: number
  constructor(index: number) {
    super(OverviewSongStructureEvent.type, { bubbles: true, composed: true })
    this.index = index
  }
}

/** A song's key was changed */
export class OverviewSongKeyChangeEvent extends Event {
  static readonly type = 'setlist-overview:song-key-change'
  readonly index: number
  readonly key: string
  constructor(index: number, key: string) {
    super(OverviewSongKeyChangeEvent.type, { bubbles: true, composed: true })
    this.index = index
    this.key = key
  }
}

/** A song's tempo was changed */
export class OverviewSongBpmChangeEvent extends Event {
  static readonly type = 'setlist-overview:song-bpm-change'
  readonly index: number
  readonly bpm: number
  constructor(index: number, bpm: number) {
    super(OverviewSongBpmChangeEvent.type, { bubbles: true, composed: true })
    this.index = index
    this.bpm = bpm
  }
}

/** A tuning was chosen for the setlist (null: the device's again) */
export class OverviewTuningChangeEvent extends Event {
  static readonly type = 'setlist-overview:tuning-change'
  readonly tuning: Tuning | null
  constructor(tuning: Tuning | null) {
    super(OverviewTuningChangeEvent.type, { bubbles: true, composed: true })
    this.tuning = tuning
  }
}

/** An instrument pitch was chosen for the setlist (null: the device's again) */
export class OverviewPitchChangeEvent extends Event {
  static readonly type = 'setlist-overview:pitch-change'
  readonly pitch: PitchId | null
  constructor(pitch: PitchId | null) {
    super(OverviewPitchChangeEvent.type, { bubbles: true, composed: true })
    this.pitch = pitch
  }
}

/** The print button, in the band at the top of the overview, was pressed */
export class OverviewPrintEvent extends Event {
  static readonly type = 'setlist-overview:print'
  constructor() {
    super(OverviewPrintEvent.type, { bubbles: true, composed: true })
  }
}

/** The share button, in the band at the top of the overview, was pressed */
export class OverviewShareEvent extends Event {
  static readonly type = 'setlist-overview:share'
  constructor() {
    super(OverviewShareEvent.type, { bubbles: true, composed: true })
  }
}

/** Add Song was pressed */
export class OverviewAddSongEvent extends Event {
  static readonly type = 'setlist-overview:add-song'
  constructor() {
    super(OverviewAddSongEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * SetlistOverview Component
 *
 * Renders the overview list of songs for the setlist page, using song-card
 * components, and exposes events for navigation, deletion, and adding songs.
 */
export class SetlistOverview extends LitElement {
  static override properties = {
    songs: { type: Array, attribute: false },
    editMode: { type: Boolean, attribute: 'edit-mode' },
    controls: { type: Boolean },
    spaceId: { type: String, attribute: 'space-id' },
    showTuning: { type: Boolean, attribute: 'show-tuning' },
    tuning: { attribute: false },
    deviceTuning: { type: Number, attribute: 'device-tuning' },
    showPitch: { type: Boolean, attribute: 'show-pitch' },
    pitch: { attribute: false },
    devicePitch: { attribute: false },
    subheader: { type: String },
    shareable: { type: Boolean },
    shared: { type: Boolean },
  }

  declare songs: unknown[] /* TYPE */
  declare editMode: boolean
  /** Whether the person using the device controls the setlist: others can change only the songs they added for themselves */
  declare controls: boolean
  /** The space the setlist is in: where a song's melody is read from */
  declare spaceId: string
  /**
   * Whether the guitar's tuning for this setlist can be shown (the capo and tuning controls are on):
   * it is, always in edit mode, and out of it only when it is not standard
   */
  declare showTuning: boolean
  /** The setlist's own tuning, or null for the device's */
  declare tuning: Tuning | null
  declare deviceTuning: number
  /** Whether the instrument pitch for this setlist can be shown (the pitch controls are on): in edit mode, or when it is not concert pitch */
  declare showPitch: boolean
  /** The setlist's own instrument pitch, or null for the device's */
  declare pitch: PitchId | null
  declare devicePitch: PitchId
  /** What the band at the top says: who leads the setlist, and the kind of service */
  declare subheader: string
  /** Whether the setlist can be shared by link: the band has a share button */
  declare shareable: boolean
  /** Whether it is shared now: the share button is lit */
  declare shared: boolean

  constructor() {
    super()
    this.songs = []
    this.editMode = false
    this.spaceId = ''
    this.controls = true
    this.showTuning = false
    this.tuning = null
    this.deviceTuning = 0
    this.showPitch = false
    this.pitch = null
    this.devicePitch = 'concert'
    this.subheader = ''
    this.shareable = false
    this.shared = false
  }

  // Render into light DOM so existing CSS/selectors keep working
  override createRenderRoot() {
    return this
  }

  override render() {
    return html`
      <div class="setlist-overview">
        <div class="overview-subheader">
          <span class="overview-subheader-text">${this.subheader}</span>
          <span class="overview-subheader-tools">
            <button
              class="overview-action"
              id="print-button"
              aria-label=${t('setlist-print')}
              title=${t('setlist-print')}
              @click=${() => this.dispatchEvent(new OverviewPrintEvent())}
            >
              <app-icon name="printer" size="24"></app-icon>
            </button>
            ${
              this.shareable
                ? html`<button
                  class="overview-action ${this.shared ? 'shared' : ''}"
                  id="share-button"
                  aria-label=${t('setlist-share')}
                  title=${t('setlist-share')}
                  @click=${() => this.dispatchEvent(new OverviewShareEvent())}
                >
                  <app-icon name="share" size="24"></app-icon>
                </button>`
                : ''
            }
          </span>
        </div>
        ${
          this.showTuning && (this.editMode || (this.tuning ?? this.deviceTuning) !== 0)
            ? html`<div class="overview-tuning">
                <tuning-selector
                  .value=${this.tuning === null ? '' : String(this.tuning)}
                  .deviceTuning=${this.deviceTuning}
                  .editMode=${this.editMode}
                  @tuning-selector:change=${(event: TuningChangeEvent) => {
                    event.stopPropagation()
                    this.dispatchEvent(new OverviewTuningChangeEvent(event.tuning))
                  }}
                ></tuning-selector>
              </div>`
            : ''
        }
        ${
          this.showPitch && (this.editMode || (this.pitch ?? this.devicePitch) !== 'concert')
            ? html`<div class="overview-tuning">
                <pitch-selector
                  .value=${this.pitch ?? ''}
                  .followed=${this.devicePitch}
                  follows="my device"
                  .editMode=${this.editMode}
                  @pitch-selector:change=${(event: PitchChangeEvent) => {
                    event.stopPropagation()
                    this.dispatchEvent(new OverviewPitchChangeEvent(event.pitch))
                  }}
                ></pitch-selector>
              </div>`
            : ''
        }
        <div class="overview-songs">
          ${this.songs.map((song, index) => {
            const local = (song as { _setlistEntry?: { local?: boolean } })._setlistEntry?.local
            return html`
              <song-card
                class="overview-song-card"
                data-song-index=${index}
                .song=${song}
                variant="setlist"
                .editMode=${this.editMode && (this.controls || Boolean(local))}
                .local=${Boolean(local)}
                .spaceId=${this.spaceId}
                @song-card:click=${() => this._handleSongClick(index)}
                @song-card:delete=${() => this._handleSongDelete(index)}
                @song-card:structure=${() => this.dispatchEvent(new OverviewSongStructureEvent(index))}
                @song-card:key-change=${(e: SongCardKeyChangeEvent) => this._handleSongKeyChange(index, e.key)}
                @song-card:bpm-change=${(e: SongCardBpmChangeEvent) => this._handleSongBpmChange(index, e.bpm)}
              ></song-card>
            `
          })}

          <button
            class="song-card add-song-button"
            @click=${this._handleAddSong}
          >
            <div class="song-card-info">
              <div class="song-card-title-row">
                <div class="song-card-title">
                  <app-icon name="add" size="20" style="vertical-align: middle; margin-right: 8px;"></app-icon>
                  Add Song
                </div>
              </div>
            </div>
          </button>
        </div>
      </div>
    `
  }

  _handleSongClick(index: number): void {
    this.dispatchEvent(new OverviewSongClickEvent(index))
  }

  _handleSongDelete(index: number): void {
    this.dispatchEvent(new OverviewSongDeleteEvent(index))
  }

  _handleSongKeyChange(index: number, key: string): void {
    this.dispatchEvent(new OverviewSongKeyChangeEvent(index, key))
  }

  _handleSongBpmChange(index: number, bpm: number): void {
    this.dispatchEvent(new OverviewSongBpmChangeEvent(index, bpm))
  }

  _handleAddSong() {
    this.dispatchEvent(new OverviewAddSongEvent())
  }
}

customElements.define('setlist-overview', SetlistOverview)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-overview': SetlistOverview
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [OverviewSongClickEvent.type]: OverviewSongClickEvent
    [OverviewSongDeleteEvent.type]: OverviewSongDeleteEvent
    [OverviewSongStructureEvent.type]: OverviewSongStructureEvent
    [OverviewSongKeyChangeEvent.type]: OverviewSongKeyChangeEvent
    [OverviewSongBpmChangeEvent.type]: OverviewSongBpmChangeEvent
    [OverviewAddSongEvent.type]: OverviewAddSongEvent
    [OverviewPrintEvent.type]: OverviewPrintEvent
    [OverviewShareEvent.type]: OverviewShareEvent
    [OverviewTuningChangeEvent.type]: OverviewTuningChangeEvent
    [OverviewPitchChangeEvent.type]: OverviewPitchChangeEvent
  }
}
