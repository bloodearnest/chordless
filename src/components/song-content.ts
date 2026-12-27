import { html, LitElement, nothing, type PropertyValues } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import type { ParsedChart, SectionState } from '../js/data-types.ts'
import type { Score } from '../js/score.ts'
import { type SongCues, songCues } from '../js/score-section.ts'
import type { ViewerEntry } from '../js/structure-viewer.ts'
import type { SongDisplay } from './song-display.ts'
import './song-display.ts'
import './structure-viewer.ts'

/**
 * A song: its chart, or its lead sheet in the chart's place, and the order it is sung in beside it. All of it is the page's to say, and
 * what is pressed in it is said to the page, which decides what comes of it: the library only tries it (docs/PERSONAL_LAYER.md, "Looking
 * through the library"). The setlist page still puts its songs together itself (TODO, "ui").
 *
 * In the page's own DOM, as its styles, the scroller it is in and the lead sheet's colours reach into it.
 *
 * @element song-content
 * @fires SectionActionEvent - One of a section's controls was pressed
 * @fires StructureJumpEvent - A section was tapped in the order beside the song
 */
export class SongContent extends LitElement {
  static override properties = {
    parsed: { attribute: false },
    states: { attribute: false },
    editMode: { attribute: false },
    entries: { attribute: false },
    score: { attribute: false },
    sheetKey: { attribute: false },
    asSheet: { attribute: false },
    _engraver: { state: true },
  }

  /** The chart, in the key it is shown in */
  declare parsed: ParsedChart
  /** How each of its sections is shown */
  declare states: SectionState[]
  declare editMode: boolean
  /** The order it is sung in, to list beside it: none lists nothing */
  declare entries: ViewerEntry[]
  /** Its lead sheet, and the key that is written in */
  declare score: { melody: Score; key: string } | null
  /** The key to show the lead sheet in */
  declare sheetKey: string
  /** Shown as its lead sheet: a song with none stays as its chart */
  declare asSheet: boolean
  /** What draws lead sheets is large: it is loaded the first time one is shown, and the chart stays until it is */
  declare _engraver: boolean

  #cues: SongCues | null = null

  constructor() {
    super()
    this.states = []
    this.editMode = false
    this.entries = []
    this.score = null
    this.sheetKey = ''
    this.asSheet = false
    this._engraver = false
  }

  override createRenderRoot() {
    return this
  }

  override willUpdate(changed: PropertyValues<this>) {
    // (the notes of the lead sheet that its sections have: docs/LEAD_SHEETS.md, "In the chart")
    if (changed.has('parsed') || changed.has('score'))
      this.#cues = songCues(this.score, this.parsed)
    if (this.asSheet && this.score && !this._engraver)
      void import('./score-view.ts').then(() => {
        this._engraver = true
      })
  }

  /** It is drawn once its chart is */
  override async getUpdateComplete(): Promise<boolean> {
    const done = await super.getUpdateComplete()
    await this.querySelector<SongDisplay>('song-display')?.updateComplete
    return done
  }

  override render() {
    const { score } = this
    const sheet = this.asSheet && score !== null && this._engraver
    return html`
      ${this.entries.length ? html`<structure-viewer .songIndex=${0} .entries=${this.entries}></structure-viewer>` : nothing}
      <song-display
        style=${styleMap({ display: sheet ? 'none' : null })}
        .parsed=${this.parsed}
        .sectionStates=${this.states}
        .editMode=${this.editMode}
        .annotatable=${false}
        .cues=${this.#cues}
      ></song-display>
      ${
        // (kept once it has been shown: it is engraved again at a cost, and shows the key it had until it has the new one)
        score && this._engraver
          ? html`<score-view
            ?hidden=${!sheet}
            .melody=${score.melody}
            .melodyKey=${score.key}
            .songKey=${this.sheetKey}
          ></score-view>`
          : nothing
      }
    `
  }
}

customElements.define('song-content', SongContent)

declare global {
  interface HTMLElementTagNameMap {
    'song-content': SongContent
  }
}
