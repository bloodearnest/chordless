import { html, LitElement } from 'lit'
import { type PitchId, pitchShort } from '../js/chart/instrument-pitch.ts'
import { type Tuning, tuningLabel } from '../js/chart/tuning.ts'
import { t } from '../js/text.ts'
import './icon.ts'
import type { SongCardKeyChangeEvent } from './song-card.ts'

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

/** Add Song was pressed */
export class OverviewAddSongEvent extends Event {
  static readonly type = 'setlist-overview:add-song'
  constructor() {
    super(OverviewAddSongEvent.type, { bubbles: true, composed: true })
  }
}

/** The button for the note on the whole setlist was pressed, to write it or change it */
export class OverviewNoteEvent extends Event {
  static readonly type = 'setlist-overview:note'
  constructor() {
    super(OverviewNoteEvent.type, { bubbles: true, composed: true })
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
    note: { type: String },
  }

  declare songs: unknown[] /* TYPE */
  declare editMode: boolean
  /** Whether the person using the device may change the setlist for everyone: others can change only the songs they added for themselves */
  declare controls: boolean
  /** The space the setlist is in: where a song's melody is read from */
  declare spaceId: string
  /** Whether the capo and tuning controls are on: the line above the songs has the tuning where it is not standard (it is changed in <setlist-bar>) */
  declare showTuning: boolean
  /** The setlist's own tuning, or null for the device's */
  declare tuning: Tuning | null
  declare deviceTuning: number
  /** Whether the pitch controls are on: the line has the instrument pitch where it is not concert pitch */
  declare showPitch: boolean
  /** The setlist's own instrument pitch, or null for the device's */
  declare pitch: PitchId | null
  declare devicePitch: PitchId
  /** What the line above the songs starts with: who leads the setlist, and the kind of service */
  declare subheader: string
  /** The leader's note on the whole setlist, for everyone who has it */
  declare note: string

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
    this.note = ''
  }

  // Render into light DOM so existing CSS/selectors keep working
  override createRenderRoot() {
    return this
  }

  /**
   * The line above the songs: the leader and the kind of service, and how the person plays it where that is not the usual (not in edit
   * mode, when the bar under the header says it)
   */
  _line(): string {
    const tuning = this.tuning ?? this.deviceTuning
    const pitch = this.pitch ?? this.devicePitch
    return [
      this.subheader,
      !this.editMode && this.showTuning && tuning !== 0
        ? t('setlist-bar-tuning', { value: tuningLabel(tuning) })
        : '',
      !this.editMode && this.showPitch && pitch !== 'concert'
        ? t('song-bar-pitch', { value: pitchShort(pitch) })
        : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }

  override render() {
    const line = this._line()
    return html`
      <div class="setlist-overview">
        ${line ? html`<p class="overview-subheader">${line}</p>` : ''}
        ${this.note ? html`<p class="overview-note">${this.note}</p>` : ''}
        ${
          this.editMode && this.controls
            ? html`<button class="overview-note-button" @click=${this._handleNote}>
                <app-icon name=${this.note ? 'edit' : 'add'} size="18"></app-icon>
                ${this.note ? t('setlist-note-change') : t('setlist-note-add')}
              </button>`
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
                @song-card:key-change=${(e: SongCardKeyChangeEvent) => this._handleSongKeyChange(index, e.key)}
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

  _handleNote() {
    this.dispatchEvent(new OverviewNoteEvent())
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
    [OverviewSongKeyChangeEvent.type]: OverviewSongKeyChangeEvent
    [OverviewAddSongEvent.type]: OverviewAddSongEvent
    [OverviewNoteEvent.type]: OverviewNoteEvent
  }
}
