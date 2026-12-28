import { css, html, LitElement, nothing } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import './song-section.ts'
import { ContextConsumer } from '@lit/context'
import type { ChartAnnotations } from '../js/annotations/shown.ts'
import type { ChartLine, ChartSection, ParsedChart, SectionState } from '../js/data-types.ts'
import { displayPreferencesContext } from '../js/display-preferences.ts'
import { type PitchId, pitchSemitones } from '../js/instrument-pitch.ts'
import { isTap, listenForLongPress } from '../js/long-press.ts'
import type { SongCues } from '../js/score-section.ts'
import { SHOWN } from '../js/section-rules.ts'
import type { ShownChords } from '../js/sheet-chords.ts'
import type { SungOrder } from '../js/sung-order.ts'
import { t } from '../js/text.ts'
import { DEFAULT_NASHVILLE_MINOR, transposeKeyName } from '../js/transpose.ts'
import { shapesFor, type Tuning } from '../js/tuning.ts'
import { annotationStyles, renderAnnotations } from './chart-annotation.ts'
import { AnnotationRequestEvent, NO_ANNOTATIONS, type SongSection } from './song-section.ts'

/** How chords are shown before the page has said */
const NO_DISPLAY_PREFERENCES = {
  nashville: false,
  nashvilleMinor: DEFAULT_NASHVILLE_MINOR,
  unicodeAccidentals: false,
  noteNames: 'scale' as const,
  tuning: 0 as Tuning,
  pitch: 'concert' as PitchId,
}

/**
 * Song Display Component
 * Renders a parsed song's sections
 *
 * @element song-display
 * @property {Object} parsed - Parsed song data from ChordProParser
 * @property {number} songIndex - Index of this song in the setlist
 */
export class SongDisplay extends LitElement {
  static override properties = {
    /** @type {Object} Parsed song data with metadata and sections */
    parsed: { type: Object, attribute: false },
    /** @type {number} Song index in setlist */
    songIndex: { type: Number, attribute: 'song-index' },
    /** @type {number} Current capo value */
    capo: { type: Number },
    /** The tuning this setlist has for the guitar, or null for the device's (docs/PERSONAL_LAYER.md) */
    tuning: { attribute: false },
    /** The instrument pitch this song has, or its setlist: null for the device's (docs/PERSONAL_LAYER.md) */
    pitch: { attribute: false },
    /** The song's annotations, placed on its sections (docs/ANNOTATIONS.md) */
    annotations: { attribute: false },
    /** The notes of the song's lead sheet that its sections show (docs/LEAD_SHEETS.md, "In the chart") */
    cues: { attribute: false },
    /** How each section is shown, by its place in `parsed`: the page's to say, which hears what is pressed in one (`SectionActionEvent`) */
    sectionStates: { attribute: false },
    /** Whether its controls are shown, to change it */
    editMode: { type: Boolean, attribute: false },
    /** Whether the song takes annotations, in edit mode: one of a setlist does, and one looked at in the library has nowhere to keep them */
    annotatable: { type: Boolean, attribute: false },
    /** The order its sections are drawn in, those not sung last; null: as the chart is written (docs/RECONCILE.md) */
    order: { attribute: false },
    /** Its chords that can be pressed to change them, in edit mode (docs/CHART_EDITOR.md): null where none can */
    chords: { attribute: false },
    /** On paper: the sections that are not sung come under a heading that says so, and look it (docs/PRINTING.md) */
    marksNotSung: { type: Boolean, attribute: false },
  }

  declare parsed: ParsedChart | null
  declare songIndex: number
  declare capo: number
  declare tuning: Tuning | null
  declare pitch: PitchId | null
  declare annotations: ChartAnnotations | null
  declare cues: SongCues | null
  declare sectionStates: SectionState[]
  declare editMode: boolean
  declare annotatable: boolean
  declare order: SungOrder | null
  declare chords: ShownChords | null
  declare marksNotSung: boolean

  /** The sections' lines with the place of each chord on them, for the chords they were made with */
  #placed: { chords: ShownChords; parsed: ParsedChart; lines: ChartLine[][] } | null = null

  _display: ContextConsumer<typeof displayPreferencesContext, SongDisplay>

  static override styles = [
    annotationStyles,
    css`
      :host {
        display: block;
      }

      .song-annotations {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 0.8em;
        margin: 0 0.5rem 0.25rem;
      }

      /* (a long one, such as the song's structure written out, wraps, and keeps its lines) */
      .song-annotations .annotation {
        min-width: 0;
        white-space: pre-line;
        overflow-wrap: anywhere;
        -webkit-user-select: none;
        user-select: none;
      }

      .song-annotations.editing .annotation {
        cursor: pointer;
      }

      /* Not sung, on paper: in italics, and grey where there is colour (in black and white the grey is black, and the italics say it) */
      .not-sung {
        font-style: italic;
        --lyrics-color: var(--text-tertiary);
        --chord-color: var(--text-tertiary);
        --text-secondary: var(--text-tertiary);
      }

      /* (in line with the titles of the sections: the margin, border and padding of a song-section on a page this wide) */
      h2.not-sung {
        margin: 0.6em calc(1rem + 2px) 0.3em;
        padding-top: 0.3em;
        border-top: 1px solid var(--border-color);
        font-size: var(--font-ui);
        color: var(--text-tertiary);
        break-after: avoid;
      }
    `,
  ]

  constructor() {
    super()
    this.parsed = null
    this.songIndex = 0
    this.capo = 0
    this.tuning = null
    this.pitch = null
    this.annotations = null
    this.cues = null
    this.sectionStates = []
    this.editMode = false
    this.annotatable = true
    this.order = null
    this.chords = null
    this.marksNotSung = false
    // How chords are shown (Nashville numbers, unicode accidentals), passed
    // down to the sections; re-renders when a preference changes
    this._display = new ContextConsumer(this, {
      context: displayPreferencesContext,
      subscribe: true,
    })
  }

  override render() {
    if (!this.parsed?.sections) {
      return nothing
    }

    const all = this.parsed.sections
    const { sung, notSung } = this.order ?? { sung: [...all.keys()], notSung: [] }
    const order = [...sung, ...notSung]
    const drawn = (places: number[], from: number) =>
      // (each keeps its element as the order changes, and with it how it is shown)
      repeat(
        places,
        index => index,
        (index, k) => this._renderSection(all[index], index, all[order[from + k - 1]])
      )

    // (a new one is added from the bar under the header, in edit mode: nothing is added here, so the song does not move)
    const song = this.annotations?.song ?? []
    return html`${
      song.length
        ? html`<div class=${this.editMode ? 'song-annotations editing' : 'song-annotations'} @click=${this._onSongAnnotationClick}>
              ${song.map(annotation => renderAnnotations([annotation], annotation.orphan))}
            </div>`
        : nothing
    }${
      this.marksNotSung
        ? html`${drawn(sung, 0)}<h2 class="not-sung">${t('print-not-sung')}</h2>${drawn(notSung, sung.length)}`
        : drawn(order, 0)
    }`
  }

  /** It is drawn once its sections are */
  override async getUpdateComplete(): Promise<boolean> {
    const done = await super.getUpdateComplete()
    const sections = this.renderRoot.querySelectorAll<SongSection>('song-section')
    await Promise.all([...sections].map(section => section.updateComplete))
    return done
  }

  /**
   * Where a section (an index into `parsed`'s) is drawn, or, where it is hidden and so has no place, the next one that is shown;
   * null where nothing is from there on
   */
  sectionAt(index: number): Element | null {
    let section = this.shadowRoot?.querySelector(`song-section[section-index="${index}"]`) ?? null
    while (section && !section.getClientRects().length) section = section.nextElementSibling
    return section
  }

  /** Edit mode: an annotation of the song's is pressed and held to change it */
  override firstUpdated(): void {
    listenForLongPress(this.renderRoot, event => this.#songAnnotationAt(event))
  }

  #songAnnotationAt({ target }: Event): HTMLElement | null {
    return this.editMode
      ? (target as HTMLElement).closest<HTMLElement>('.song-annotations [data-annotation-id]')
      : null
  }

  _onSongAnnotationClick(event: Event): void {
    const annotation = this.#songAnnotationAt(event)
    if (!annotation || isTap(event)) return
    this.dispatchEvent(
      new AnnotationRequestEvent(
        { songIndex: this.songIndex, sectionIndex: 0 },
        { place: 'song' },
        annotation,
        { annotationId: annotation.dataset.annotationId }
      )
    )
  }

  /** A section's lines, each chord saying which of the lead sheet's it is where it can be pressed */
  #linesOf(index: number): ChartLine[] {
    const { chords } = this
    const parsed = this.parsed as ParsedChart
    if (!chords || !this.editMode) return (parsed.sections[index] as ChartSection).lines
    if (this.#placed?.chords !== chords || this.#placed.parsed !== parsed) {
      let n = 0
      const lines = parsed.sections.map(section =>
        section.lines.map(line => ({
          segments: line.segments.map(segment =>
            segment.chord ? { ...segment, place: chords.inText[n++] } : segment
          ),
        }))
      )
      this.#placed = { chords, parsed, lines }
    }
    return this.#placed.lines[index] as ChartLine[]
  }

  _renderSection(section: ChartSection, index: number, last?: ChartSection) {
    /* v8 ignore next 2 -- the page provides these as soon as display-preferences loads */
    const { nashville, nashvilleMinor, unicodeAccidentals, noteNames, tuning, pitch } =
      this._display.value ?? NO_DISPLAY_PREFERENCES
    // (a section after a `{keychange}` is in a key of its own: its chords are shown as numbers, and as shapes for the capo, in it)
    const songKey = this.parsed?.metadata?.key || ''
    const displayKey = section.key || songKey
    const before = last?.key || songKey
    const keyChange = section.key && section.key !== before ? section.key : ''
    const capoValue = Number.isFinite(this.capo)
      ? Math.min(Math.max(Math.round(this.capo), 0), 11)
      : 0
    // (the chords are moved up by the tuning and the instrument's pitch (the setlist's or the song's,
    // if it has one) and down by the capo: the same as one capo)
    const up = (this.tuning ?? tuning) + pitchSemitones(this.pitch ?? pitch)
    const shapes = shapesFor(up, capoValue, semitones =>
      displayKey ? transposeKeyName(displayKey, semitones) : ''
    )
    const annotations = this.annotations?.sections[index] ?? NO_ANNOTATIONS
    const { hideMode, isCollapsed, isHidden } = this.sectionStates[index] ?? SHOWN
    return html`
      <song-section
        .lines=${this.#linesOf(index)}
        ?chords-editable=${this.editMode && this.chords !== null}
        .wordsOf=${this.editMode ? (this.chords?.wordsOf ?? null) : null}
        .chordInBar=${this.editMode ? (this.chords?.inBar ?? null) : null}
        .annotations=${annotations}
        .firstBar=${section.part ? section.part.bar - 1 : (this.cues?.placements[index]?.bars[0]?.measure ?? 0)}
        .hideMode=${hideMode}
        .isCollapsed=${isCollapsed}
        .isHidden=${isHidden}
        .editMode=${this.editMode}
        .label=${section.label || ''}
        .note=${section.note || ''}
        .keyChange=${keyChange}
        .songIndex=${this.songIndex}
        .sectionIndex=${index}
        .annotatable=${this.annotatable}
        .displayAsNashville=${nashville}
        .nashvilleMinor=${nashvilleMinor ?? DEFAULT_NASHVILLE_MINOR}
        .unicodeAccidentals=${unicodeAccidentals}
        .plainNames=${noteNames === 'plain'}
        .displayKey=${displayKey}
        .capo=${shapes.capo}
        .capoKey=${shapes.key}
        .pitchUp=${pitchSemitones(this.pitch ?? pitch)}
        .melody=${this.cues?.measures[index] ? this.cues.melody : null}
        .melodyKey=${this.cues?.key ?? ''}
        .melodyMeasures=${this.cues?.measures[index] ?? null}
        .placement=${this.cues?.placements[index] ?? null}
        .time=${String(this.parsed?.metadata?.time ?? '')}
        song-index=${this.songIndex}
        section-index=${index}
        data-label=${section.label || ''}
        class=${this.marksNotSung && this.order?.notSung.includes(index) ? 'not-sung' : ''}
      >
      </song-section>
    `
  }
}

customElements.define('song-display', SongDisplay)

declare global {
  interface HTMLElementTagNameMap {
    'song-display': SongDisplay
  }
}
