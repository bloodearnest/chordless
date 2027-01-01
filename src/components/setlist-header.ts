import { html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { PitchId } from '../js/chart/instrument-pitch.ts'
import type { Run } from '../js/chart/song-structures.ts'
import type { Tuning } from '../js/chart/tuning.ts'
import type { LiveStatus } from '../js/sync/live-channel.ts'
import { t } from '../js/text.ts'
import type { AppHeader } from './app-header.ts'
import './app-header.ts'
import './capo-selector.ts'
import './key-selector.ts'
import './live-status.ts'
import type { MetadataControl } from './musical-metadata-display.ts'
import './musical-metadata-display.ts'
import './pitch-selector.ts'
import './setlist-bar.ts'
import './setlist-sync-mark.ts'
import type { SongDisplay } from './song-bar.ts'
import './song-bar.ts'
import './tempo-popover.ts'

/** What the header says of the song shown */
export interface SongShown {
  /** Its place in the setlist */
  index: number
  /** '' for none */
  key: string
  keys: string[]
  originalKey: string
  /** The key and the tempo are the person's to change */
  mayChange: boolean
  /** What is changed of it in the setlist (its key, tempo, structure, version), others have too */
  forEveryone: boolean
  capo: number
  /** The key the shapes are in with no capo */
  capoKey: string
  pitch: PitchId | null
  bpm: number | null
  /** The song's own tempo, whatever the setlist has; null where it has none */
  originalBpm: number | null
  time: string
  /** How it is shown: '' where its sections are shown different ways */
  display: SongDisplay | ''
  structure: Run[] | null
  hasForm: boolean
  hasVersions: boolean
  /** The song itself may be changed, from where its version is chosen */
  editable: boolean
  /** It has a cue on the whole of it for everyone */
  hasNote: boolean
}

/** Everything the header of a setlist shows, as `SetlistHeader` (js/setlist/setlist-header.ts) works it out from the page */
export interface HeaderShown {
  heading: string
  phoneHeading: string
  subheading: string
  /** The song, or null for the overview */
  song: SongShown | null
  /** Edit mode, of a song and of the overview */
  editing: { song: boolean; overview: boolean }
  /** The controls are out of sight, while what they say is changed */
  faded: boolean
  /** The song that is coming is shown as its lead sheet: the header has the colour of the page */
  melodyMode: boolean
  sheetUnavailable: boolean
  shareAction: '' | 'share' | 'print'
  shared: boolean
  /** Whose changes the mark is of: null for a setlist that is nobody's to send */
  sync: { setlistId: string; spaceId: string } | null
  live: { sync: LiveStatus | null; leader: boolean; others: number }
  /** The person controls the setlist */
  controls: boolean
  /** The setlist is a team's: others have it too */
  team: boolean
  /** How they play it (`InstrumentController`) */
  capoEnabled: boolean
  pitchEnabled: boolean
  tuning: Tuning
  /** The instrument pitch in words, '' for concert pitch */
  instrument: string
  /** The pitch a song with none of its own follows */
  followedPitch: PitchId
  /** The overview's own tuning and pitch, for its bar */
  setlist: {
    showTuning: boolean
    tuning: Tuning | null
    deviceTuning: Tuning
    showPitch: boolean
    pitch: PitchId | null
    devicePitch: PitchId
  }
}

/** The tempo the settings show for a song that has none */
const DEFAULT_BPM = 120

/** What of a song the person may change in the header: its key and tempo are for whoever may change the setlist, and how they play it is their own */
const changeable = (shown: HeaderShown, song: SongShown): MetadataControl[] => [
  ...(song.mayChange && song.keys.length ? (['key'] as const) : []),
  ...(song.mayChange ? (['tempo'] as const) : []),
  ...(shown.pitchEnabled ? (['pitch'] as const) : []),
  ...(shown.capoEnabled ? (['capo'] as const) : []),
]

/**
 * The header of the setlist page: the title, the song's key, capo and tempo with their settings, the bar under them in edit mode (a song's, or the
 * overview's), and the marks for the sync and the live channel. It draws what it is given and decides nothing: what is shown is worked out in one
 * place (`SetlistHeader`, js/setlist/setlist-header.ts), and what its controls do is the page's, which listens to them.
 *
 * It is in the page and not in a shadow root, as the page listens to its parts, and has no box of its own (`style.css`): the header is laid out as the
 * page's.
 *
 * Usage:
 *   <setlist-header ?editable=${true}></setlist-header>
 *   element.show(shown, { instant: true })
 */
export class SetlistHeaderView extends LitElement {
  static override properties = {
    editable: { type: Boolean },
    _shown: { state: true },
  }

  /** It has an edit toggle before there is a setlist to show (once there is, everyone has it) */
  declare editable: boolean
  declare _shown: HeaderShown | null

  #header: Ref<AppHeader> = createRef()

  constructor() {
    super()
    this.editable = false
    this._shown = null
  }

  override createRenderRoot() {
    return this
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // (its parts are there for the page to listen to as soon as it is)
    if (!this.hasUpdated) this.performUpdate()
  }

  /**
   * Show this, now and not in a moment: a song's key and capo are never there with another's chart. `instant`: with no fade of the title
   */
  show(shown: HeaderShown, { instant = false }: { instant?: boolean } = {}): void {
    this._shown = shown
    if (instant) this.#header.value?.setTitleInstant(shown.heading)
    this.performUpdate()
  }

  override render() {
    const shown = this._shown
    const song = shown?.song ?? null
    const editing = shown?.editing ?? { song: false, overview: false }
    const everyones = song?.forEveryone ? 'everyone' : ''
    const mine = shown?.team ? 'you' : ''
    const opacity = shown ? (shown.faded ? 0 : 1) : nothing
    return html`
      <app-header
        ${ref(this.#header)}
        id="app-header"
        show-info-button
        .showEditToggle=${this.editable || shown !== null}
        .heading=${shown?.heading ?? t('page-loading')}
        .phoneHeading=${shown?.phoneHeading ?? ''}
        .subheading=${shown?.subheading ?? ''}
        .editMode=${editing.song || editing.overview}
        .melodyMode=${shown?.melodyMode ?? false}
        .shareAction=${shown?.shareAction ?? ''}
        .shared=${shown?.shared ?? false}
      >
        <setlist-sync-mark
          slot="live"
          id="setlist-sync"
          .setlistId=${shown?.sync?.setlistId}
          .spaceId=${shown?.sync?.spaceId}
        ></setlist-sync-mark>
        <live-status
          slot="live"
          .sync=${shown?.live.sync ?? null}
          .leader=${shown?.live.leader ?? false}
          .others=${shown?.live.others ?? 0}
          .onSong=${song !== null}
        ></live-status>
        <div slot="controls" class="header-controls-slot" style=${opacity === nothing ? nothing : `opacity: ${opacity}`}>
          <!-- What the song is played in: in edit mode each that can be changed is a button, that opens what is slotted in for it -->
          <musical-metadata-display
            id="musical-metadata"
            style=${shown && !song ? 'display: none' : nothing}
            .editMode=${editing.song}
            .changeable=${shown && song ? changeable(shown, song) : []}
            .everyone=${song?.forEveryone ?? false}
            .keyValue=${song?.key ?? ''}
            .capoValue=${shown?.capoEnabled ? (song?.capo ?? 0) : 0}
            .tuning=${shown?.tuning ?? 0}
            .instrument=${shown?.instrument ?? ''}
            .bpm=${song?.bpm ?? null}
            .timeSignature=${song?.time ?? ''}
          >
            <key-selector
              id="key-selector"
              slot="key"
              popup-only
              .who=${everyones}
              .value=${song?.key || '-'}
              .keys=${song?.keys ?? []}
              .originalKey=${song?.originalKey ?? ''}
              .editMode=${editing.song && Boolean(song?.mayChange)}
            ></key-selector>
            <tempo-popover
              id="tempo-popover"
              slot="tempo"
              .who=${everyones}
              .value=${song?.bpm || DEFAULT_BPM}
              .original=${song?.originalBpm ?? null}
            ></tempo-popover>
            <pitch-selector
              id="pitch-selector"
              slot="pitch"
              popup-only
              .who=${mine}
              .value=${song?.pitch ?? ''}
              .followed=${shown?.followedPitch ?? 'concert'}
              .follows=${'the setlist'}
              .editMode=${editing.song}
            ></pitch-selector>
            <capo-selector
              id="capo-selector"
              slot="capo"
              popup-only
              .who=${mine}
              .value=${song?.capo ?? 0}
              .referenceKey=${song?.capoKey ?? ''}
              .editMode=${editing.song}
            ></capo-selector>
          </musical-metadata-display>
        </div>
        ${this.#renderSongBar(shown, song, editing.song)}
        <!-- The same for the overview: how the person plays this setlist (tuning, instrument pitch) -->
        <setlist-bar
          id="setlist-bar"
          slot="bar"
          .editMode=${editing.overview}
          .team=${shown?.team ?? false}
          .showTuning=${shown?.setlist.showTuning ?? false}
          .tuning=${shown?.setlist.tuning ?? null}
          .deviceTuning=${shown?.setlist.deviceTuning ?? 0}
          .showPitch=${shown?.setlist.showPitch ?? false}
          .pitch=${shown?.setlist.pitch ?? null}
          .devicePitch=${shown?.setlist.devicePitch ?? 'concert'}
        ></setlist-bar>
      </app-header>
    `
  }

  /**
   * The bar under the header, in edit mode: the song's version, structure and note, and how each person has it shown
   */
  #renderSongBar(shown: HeaderShown | null, song: SongShown | null, isEditing: boolean) {
    return html`
      <song-bar
        id="song-bar"
        slot="bar"
        ?hidden=${song === null}
        .editMode=${isEditing}
        .songIndex=${song?.index ?? -1}
        .display=${song?.display ?? 'both'}
        .sheetUnavailable=${shown?.sheetUnavailable ?? false}
        .structure=${song?.structure ?? null}
        .hasForm=${song?.hasForm ?? false}
        .hasVersions=${song?.hasVersions ?? false}
        .editsInVersions=${song?.editable ?? false}
        .hasNote=${song?.hasNote ?? false}
        .leader=${shown?.controls ?? false}
        .team=${shown?.team ?? false}
        .forEveryone=${song?.forEveryone ?? false}
      ></song-bar>
    `
  }
}

customElements.define('setlist-header', SetlistHeaderView)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-header': SetlistHeaderView
  }
}
