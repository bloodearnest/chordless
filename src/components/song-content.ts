import { html, LitElement, nothing, type PropertyValues } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import type { ChartAnnotations } from '../js/annotations/shown.ts'
import type { ParsedChart, SectionState } from '../js/data-types.ts'
import type { PitchId } from '../js/instrument-pitch.ts'
import type { Score } from '../js/score.ts'
import { type SongCues, songCues } from '../js/score-section.ts'
import type { ShownChords } from '../js/sheet-chords.ts'
import type { ViewerEntry } from '../js/structure-viewer.ts'
import type { SungOrder } from '../js/sung-order.ts'
import type { Tuning } from '../js/tuning.ts'
import type { SongDisplay } from './song-display.ts'
import './song-display.ts'
import './structure-viewer.ts'

/** A lead sheet and the key it is written in; null: the song has none */
type ShownSheet = { melody: Score; key: string } | null

/**
 * A song, in a setlist and in the library: its chart, or its lead sheet in the chart's place, and the order it is sung in beside it. All of it
 * is the page's to say, and what is pressed in it is said to the page, which decides what comes of it: a setlist keeps it, and the library
 * only tries it (docs/PERSONAL_LAYER.md, "Looking through the library").
 *
 * In the page's own DOM, as its styles, the scroller it is in and the lead sheet's colours reach into it.
 *
 * @element song-content
 * @fires SectionActionEvent - One of a section's controls was pressed
 * @fires StructureJumpEvent - A section was tapped in the order beside the song
 * @fires ChordPressEvent - In edit mode, a chord that can be changed was pressed
 * @fires AnnotationRequestEvent - In edit mode, an annotation is asked for, or one is pressed to change it
 */
export class SongContent extends LitElement {
  static override properties = {
    songIndex: { attribute: false },
    parsed: { attribute: false },
    order: { attribute: false },
    states: { attribute: false },
    editMode: { attribute: false },
    annotations: { attribute: false },
    annotatable: { attribute: false },
    chords: { attribute: false },
    capo: { attribute: false },
    tuning: { attribute: false },
    pitch: { attribute: false },
    entries: { attribute: false },
    // (looked for again each time a song is come to: the same sheet draws nothing again)
    score: {
      attribute: false,
      hasChanged: (a: ShownSheet, b: ShownSheet) => a?.melody !== b?.melody || a?.key !== b?.key,
    },
    sheetKey: { attribute: false },
    asSheet: { attribute: false },
    _engraver: { state: true },
  }

  /** The song's place in the setlist, given back with what is pressed */
  declare songIndex: number
  /** The chart, in the key it is shown in */
  declare parsed: ParsedChart
  /** The order its sections are drawn in, as a leader has it for a setlist; null: as the chart is written */
  declare order: SungOrder | null
  /** How each of its sections is shown */
  declare states: SectionState[]
  declare editMode: boolean
  /** Its annotations, and whether it takes new ones: a song of a setlist does, and one looked at in the library has nowhere to keep them */
  declare annotations: ChartAnnotations | null
  declare annotatable: boolean
  /** Its chords that can be pressed to change them, in edit mode (docs/CHART_EDITOR.md): null where none can */
  declare chords: ShownChords | null
  /** What its chords are written for: a capo, and the tuning and instrument pitch it has here (null: the device's) */
  declare capo: number
  declare tuning: Tuning | null
  declare pitch: PitchId | null
  /** The order it is sung in, to list beside it: none lists nothing */
  declare entries: ViewerEntry[]
  /** Its lead sheet, and the key that is written in */
  declare score: ShownSheet
  /** The key to show the lead sheet in */
  declare sheetKey: string
  /** Shown as its lead sheet: a song with none stays as its chart */
  declare asSheet: boolean
  /** What draws lead sheets is large: it is loaded the first time one is shown, and the chart stays until it is */
  declare _engraver: boolean

  #cues: SongCues | null = null
  #loading: Promise<void> | undefined

  constructor() {
    super()
    this.songIndex = 0
    this.order = null
    this.states = []
    this.editMode = false
    this.annotations = null
    this.annotatable = false
    this.chords = null
    this.capo = 0
    this.tuning = null
    this.pitch = null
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
      this.#loading ??= import('./score-view.ts').then(() => {
        this._engraver = true
      })
  }

  /** It is drawn once its chart is, and its lead sheet is in the page (the engraving of it comes after) */
  override async getUpdateComplete(): Promise<boolean> {
    let done = await super.getUpdateComplete()
    if (this.#loading) {
      await this.#loading
      done = await super.getUpdateComplete()
    }
    await this.querySelector<SongDisplay>('song-display')?.updateComplete
    return done
  }

  override render() {
    const { score } = this
    const sheet = this.asSheet && score !== null && this._engraver
    return html`
      ${this.entries.length ? html`<structure-viewer .songIndex=${this.songIndex} .entries=${this.entries}></structure-viewer>` : nothing}
      <song-display
        style=${styleMap({ display: sheet ? 'none' : null })}
        .songIndex=${this.songIndex}
        .parsed=${this.parsed}
        .order=${this.order}
        .sectionStates=${this.states}
        .editMode=${this.editMode}
        .annotations=${this.annotations}
        .annotatable=${this.annotatable}
        .chords=${this.chords}
        .capo=${this.capo}
        .tuning=${this.tuning}
        .pitch=${this.pitch}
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
