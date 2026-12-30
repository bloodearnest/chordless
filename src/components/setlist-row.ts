import { html, LitElement } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { repeat } from 'lit/directives/repeat.js'
import { t } from '../js/text.ts'
import './setlist-overview.ts'
import type { SetlistOverview } from './setlist-overview.ts'
import './setlist-song.ts'
import './status-message.ts'

/** What the overview shows, as the page works it out (`OverviewController`) */
export type OverviewShown = Pick<
  SetlistOverview,
  | 'songs'
  | 'note'
  | 'subheader'
  | 'editMode'
  | 'controls'
  | 'spaceId'
  | 'showTuning'
  | 'tuning'
  | 'deviceTuning'
  | 'showPitch'
  | 'pitch'
  | 'devicePitch'
>

/**
 * The row of a setlist that is swiped through: its overview, and a place for each of its songs (docs/LAZY_SONGS.md). It is the scroller itself,
 * `.song-container`, in the page and not in a shadow root: its styles are `style.css`'s.
 *
 * What it is told it draws at once and not in a microtask, as the page scrolls to a place straight after. What is in a place is not its to say:
 * each is told by itself (`DrawingController`), so nothing here looks at a song again as another is drawn.
 *
 * Usage:
 *   <setlist-row class="song-container"></setlist-row>
 *   row.show(overview, 12)
 */
export class SetlistRow extends LitElement {
  static override properties = {
    _overview: { state: true },
    _places: { state: true },
    _failed: { state: true },
  }

  /** null until there is a setlist to show */
  declare _overview: OverviewShown | null
  /** A key for each place, that goes with it where it is moved. Not its song, which can be put in the place of another */
  declare _places: object[]
  /** What went wrong, in place of the setlist */
  declare _failed: string

  constructor() {
    super()
    this._overview = null
    this._places = []
    this._failed = ''
  }

  override createRenderRoot() {
    return this
  }

  /** Show a setlist of so many songs, each place new and empty */
  show(overview: OverviewShown, songs: number): void {
    // (a browser with no `content-visibility` has the songs that are far from the one in view hidden: `SetlistSongPlace.near`)
    this.toggleAttribute('data-hide-far', !CSS.supports('content-visibility', 'auto'))
    this._failed = ''
    this._overview = overview
    this._places = Array.from({ length: songs }, () => ({}))
    this.#key = {}
    this.performUpdate()
  }

  /** The overview may have something else to show. (It is asked on every move to a song, when it has not: the places are not gone through then) */
  showOverview(overview: OverviewShown): void {
    const shown = this._overview
    if (
      shown &&
      Object.entries(overview).every(([name, value]) => Reflect.get(shown, name) === value)
    )
      return
    this._overview = overview
    this.performUpdate()
  }

  /** A song goes to another place, with all that is drawn of it */
  move(from: number, to: number): void {
    const places = [...this._places]
    places.splice(to, 0, ...places.splice(from, 1))
    this._places = places
    this.performUpdate()
  }

  /** Say what went wrong, in place of the setlist */
  fail(message: string): void {
    this._failed = message
    this.performUpdate()
  }

  /** Another each time a setlist is shown: its overview is a new one */
  #key = {}

  override render() {
    if (this._failed)
      return html`<status-message .message=${this._failed} .state=${'error'}></status-message>`
    if (!this._overview) return html`<p>${t('status-setlist-loading')}</p>`
    return html`${keyed(this.#key, this.#renderOverview(this._overview))}${repeat(
      this._places,
      place => place,
      (_, index) => html`<setlist-song id="song-${index}" class="section"></setlist-song>`
    )}`
  }

  #renderOverview(shown: OverviewShown) {
    return html`<div id="overview" class="section">
      <div class="song-place">
        <setlist-overview
          .songs=${shown.songs}
          .note=${shown.note}
          .subheader=${shown.subheader}
          .editMode=${shown.editMode}
          .controls=${shown.controls}
          .spaceId=${shown.spaceId}
          .showTuning=${shown.showTuning}
          .tuning=${shown.tuning}
          .deviceTuning=${shown.deviceTuning}
          .showPitch=${shown.showPitch}
          .pitch=${shown.pitch}
          .devicePitch=${shown.devicePitch}
        ></setlist-overview>
      </div>
    </div>`
  }
}

customElements.define('setlist-row', SetlistRow)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-row': SetlistRow
  }
}
