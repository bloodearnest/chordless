import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import { placeLineNote } from '../js/annotations/line-note.ts'
import type { SectionAnnotations } from '../js/annotations/shown.ts'
import { type AnnotationsInView, annotationsInView } from '../js/annotations/views.ts'
import { collapseEmptyChordRows } from '../js/chart/chord-rows.ts'
import {
  DEFAULT_NASHVILLE_MINOR,
  type NashvilleMinor,
  transposeKeyName,
} from '../js/chart/transpose.ts'
import type { ChartLine, ChartSegment, HideMode } from '../js/data-types.ts'
import type { IconName } from '../js/icons.ts'
import { isTap, listenForLongPress } from '../js/long-press.ts'
import type { Score } from '../js/score/score.ts'
import { t } from '../js/text.ts'
import { chordFitsOverWords, groupSegmentsIntoUnits } from '../js/utils/chart-line-units.ts'
import { convertAccidentalsToSymbols, isBarMarker } from '../js/utils/chord-utils.ts'
import {
  formatHiddenLyricsText,
  normalizeSegmentsForHiddenChords,
  segmentHasVisibleLyrics,
} from '../js/utils/lyrics-normalizer.ts'
import type { BarGroupData, Measure } from './bar-group.ts'
import './bar-group.ts'
import type { Placement } from '../js/chart/section-bars.ts'
import { chordsAndWords } from '../js/chart/section-content.ts'
import { isFolded } from '../js/chart/section-rules.ts'
import './bar-grid.ts'
import { annotationStyles, renderAnnotations } from './chart-annotation.ts'
import './chord-display.ts'
import './icon.ts'

/** A Show option or the collapse button was pressed: action is show-all, show-lyrics, show-chords, show-none or collapse */
export class SectionActionEvent extends Event {
  static readonly type = 'song-section:action'
  readonly songIndex: number
  readonly sectionIndex: number
  readonly action: string
  constructor(songIndex: number, sectionIndex: number, action: string) {
    super(SectionActionEvent.type, { bubbles: true, composed: true })
    this.songIndex = songIndex
    this.sectionIndex = sectionIndex
    this.action = action
  }
}

/** Where on a song an annotation is, or is to be: the song itself, or a section's title, a line or a bar of it */
export type AnnotationSpot =
  | { place: 'song' }
  | { place: 'title' }
  | { place: 'line'; line: number }
  /** (counted as its anchor counts it: `AnnotationAnchor`) */
  | { place: 'bar'; bar: number }

/** In edit mode, a place on the chart that takes an annotation was pressed and held, or an annotation on it (`annotationId`), to change it */
export class AnnotationRequestEvent extends Event {
  static readonly type = 'song-section:annotation-request'
  readonly songIndex: number
  readonly sectionIndex: number
  readonly spot: AnnotationSpot
  readonly annotationId: string | undefined
  /** What was pressed, to open the editor beside */
  readonly element: HTMLElement
  constructor(
    section: { songIndex: number; sectionIndex: number },
    spot: AnnotationSpot,
    element: HTMLElement,
    annotationId?: string
  ) {
    super(AnnotationRequestEvent.type, { bubbles: true, composed: true })
    this.songIndex = section.songIndex
    this.sectionIndex = section.sectionIndex
    this.spot = spot
    this.element = element
    this.annotationId = annotationId
  }
}

/** A line was chosen, to be changed: `to` is the line after it, or after the last of a grid of bars, which is chosen whole */
export class LineChosenEvent extends Event {
  static readonly type = 'song-section:line-chosen'
  readonly sectionIndex: number
  readonly from: number
  readonly to: number
  constructor(sectionIndex: number, from: number, to: number) {
    super(LineChosenEvent.type, { bubbles: true, composed: true })
    this.sectionIndex = sectionIndex
    this.from = from
    this.to = to
  }
}

/** Its lines are there to be chosen from, to change one (the song editor), and nothing else in it is pressed */
export interface LineChoice {
  /** Those that are not as they were */
  changed: ReadonlySet<number>
  /** The one that is being changed: what changes it is in the slot `open` */
  open: number | null
}

/** What a section renders: a line of lyrics and chords, or a run of bar-only lines laid out together */
type ContentBlock =
  | { type: 'bar-group'; data: BarGroupData; from: number; to: number }
  | { type: 'line'; line: ChartLine; lineIndex: number }

/** (one for every section with none, so that it is not drawn again for being given another) */
export const NO_ANNOTATIONS: SectionAnnotations = { title: [], lines: [], bars: [] }

/** A segment as rendered; hiding chords marks which join the word before them */
type RenderedSegment = ChartSegment & { __joinWithPrev?: boolean }

/**
 * A custom element for rendering a section of a song with chords and lyrics.
 * Supports collapsing, hiding chords/lyrics, and special bar notation rendering.
 *
 * @element song-section
 * @slot open - What the line that is open is changed with (`choosing`)
 * @fires SectionActionEvent - When a Show option, or the fold button or heading ('collapse'), is pressed
 * @fires LineChosenEvent - With `choosing`, when a line is pressed
 */
export class SongSection extends LitElement {
  static override properties = {
    /** @type {number} Index of the song this section belongs to */
    songIndex: { type: Number, attribute: 'song-index', reflect: true },
    /** @type {number} Index of this section within the song */
    sectionIndex: { type: Number, attribute: 'section-index', reflect: true },
    /** @type {boolean} Whether edit mode is active */
    editMode: { type: Boolean, reflect: true, attribute: 'edit-mode' },
    /** In edit mode, whether a line, a bar or the title can be tapped for an annotation: where the song is one of a setlist */
    annotatable: { type: Boolean, reflect: true },
    /** @type {string} Hide mode: 'none', 'collapse', 'chords', or 'lyrics' */
    hideMode: { type: String, attribute: 'hide-mode' },
    /** @type {boolean} Whether the section is collapsed */
    isCollapsed: { type: Boolean, attribute: false },
    /** @type {boolean} Whether the section is hidden */
    isHidden: { type: Boolean, attribute: false },
    /** @type {string} Section label (e.g., "Verse 1", "Chorus") */
    label: { type: String, attribute: 'label' },
    /** @type {string} Text shown after the label, e.g. "(first time a cappella)" */
    note: { type: String, attribute: 'note' },
    keyChange: { type: String, attribute: 'key-change' },
    /** Its annotations (docs/ANNOTATIONS.md), and the bar of the lead sheet that those on its bars count from */
    annotations: { attribute: false },
    firstBar: { type: Number, attribute: false },
    /** @type {Array<{segments: Array<{chord: string, lyrics: string}>}>} Parsed chord/lyric lines */
    lines: { attribute: false },
    /** @type {boolean} Display chords as Nashville numbers */
    displayAsNashville: { type: Boolean, attribute: 'display-as-nashville' },
    /** Where the numbers of a minor key count from */
    nashvilleMinor: { type: String, attribute: false },
    /** Show accidentals as ♯ and ♭ */
    unicodeAccidentals: { type: Boolean, attribute: 'unicode-accidentals' },
    plainNames: { type: Boolean, attribute: 'plain-names' },
    /** @type {string} Key used for Nashville conversion */
    displayKey: { type: String, attribute: 'display-key' },
    /** @type {number} Capo value for display-only transposition */
    capo: { type: Number },
    /** @type {string} Target key after applying capo */
    capoKey: { type: String, attribute: 'capo-key' },
    /** The song's lead sheet and the key it is written in, and which of its measures are this section's (docs/LEAD_SHEETS.md, "In the chart"); none where it has no notes to show */
    melody: { attribute: false },
    melodyKey: { type: String, attribute: false },
    /** How far up the instrument pitch moves the notes of the lead sheet (docs/PERSONAL_LAYER.md) */
    pitchUp: { type: Number, attribute: false },
    melodyMeasures: { attribute: false },
    /** The chart's chords in the lead sheet's bars, for showing the section as chords only as a grid of bars (docs/JAZZ_CHARTS.md) */
    placement: { attribute: false },
    /** The song's time signature as its chart gives it ("4/4"), for the bars to show where it changes */
    time: { type: String, attribute: false },
    choosing: { attribute: false },
    /** Which way it is moving, after its fold button or heading was pressed; null when it is still */
    _sliding: { state: true },
  }

  declare songIndex: number
  declare sectionIndex: number
  declare editMode: boolean
  declare annotatable: boolean
  declare hideMode: HideMode
  declare isCollapsed: boolean
  declare isHidden: boolean
  declare label: string
  declare note: string
  /** The key the song changes to at this section (a `{keychange}`), as it is played: empty where it does not change */
  declare keyChange: string
  declare annotations: SectionAnnotations
  declare firstBar: number
  declare displayAsNashville: boolean
  declare nashvilleMinor: NashvilleMinor
  declare unicodeAccidentals: boolean
  /** Notes named plainly (F, not E♯ in F♯ major): docs/TRANSPOSING.md */
  declare plainNames: boolean
  declare displayKey: string
  declare capo: number
  declare capoKey: string
  declare melody: Score | null
  declare melodyKey: string
  declare pitchUp: number
  declare melodyMeasures: number[] | null
  declare placement: Placement | null
  declare time: string
  /** Its lines are to be chosen from: null where they are only shown */
  declare choosing: LineChoice | null
  declare _sliding: 'open' | 'closed' | null

  _lines: ChartLine[] | undefined
  _contentBlocks: ContentBlock[]
  _hasAnyChords: boolean
  _hasAnyLyrics: boolean

  static override styles = [
    annotationStyles,
    css`
    .song-section-wrapper {
      padding: 0;
      margin: 0 0 0.1rem 0;
      border: 2px solid transparent;
      border-radius: 8px;
      transition:
        border-color 0.25s ease-in-out,
        background-color 0.25s ease-in-out;
    }

    /* On paper a part goes whole onto the next page, not cut across two (docs/PRINTING.md) */
    @media print {
      /* (a custom element is inline until it is told otherwise, and an inline box is never kept whole) */
      :host {
        display: block;
        break-inside: avoid;
      }
      .song-section-wrapper {
        break-inside: avoid;
      }
    }

    @media (min-width: 48rem) {
      .song-section-wrapper {
        padding: 0rem 0.5rem;
        margin: 0.25rem 0.5rem;
      }
    }

    :host([edit-mode]) .song-section-wrapper {
      border-style: dotted;
      border-color: var(--border-color, #bdc3c7);
      background-color: var(--bg-secondary, #f9f9f9);
    }

    .song-section-wrapper .section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      min-height: 2rem;
      width: 100%;
    }

    .song-section-wrapper .section-title-wrapper {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.1rem 0.4rem;
      min-width: 0;
    }

    .song-section-wrapper details.song-section summary.section-label {
      cursor: pointer;
      user-select: none;
      margin: 0;
      outline: none;
      -webkit-tap-highlight-color: transparent;
      tap-highlight-color: transparent;
      line-height: 1.6rem;
      padding: 0.2rem 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
    }

    /* Outside edit mode a heading is as tall as its words, whatever their size: a row with room for edit mode's
       buttons, in rem, was twice the height of a phone's text, and a song of collapsed parts was mostly gaps.
       The room is round the words of an open part instead.
       (Paper keeps its own spacing: docs/PRINTING.md) */
    @media screen {
      :host(:not([edit-mode])) .song-section-wrapper details.song-section summary.section-label {
        line-height: calc(var(--font-lyrics) * 1.2);
        padding: 0;
      }

      :host(:not([edit-mode])) .song-section-wrapper .section-header {
        min-height: 0;
      }

      /* A heading has about half the room under it that it has above, so it goes with its own part. (Margins of what is
         in the content, not its padding: opening and closing a part takes the content's height to 0, which padding would
         stop short of. A bar's lines are taller than its chords, so a grid needs more to look the same) */
      :host(:not([edit-mode])) details.song-section .section-content > :first-child {
        margin-top: calc(var(--font-lyrics) * 0.2);
      }

      :host(:not([edit-mode])) details.song-section .section-content > :last-child {
        margin-bottom: calc(var(--font-lyrics) * 0.3);
      }

      :host(:not([edit-mode])) details.song-section .section-content > bar-grid:only-child {
        margin-block: calc(var(--font-lyrics) * 0.35) calc(var(--font-lyrics) * 0.5);
      }
    }

    .song-section-wrapper details.song-section summary.section-label::-webkit-details-marker {
      display: none;
    }

    .song-section-wrapper details.song-section summary.section-label::marker {
      content: '';
    }

    .song-section-wrapper details.song-section summary.section-label:focus,
    .song-section-wrapper details.song-section summary.section-label:focus-visible,
    .song-section-wrapper details.song-section summary.section-label:active {
      outline: none;
      background: none;
      box-shadow: none;
    }

    .song-section-wrapper .section-title {
      font-size: var(--font-lyrics);
      color: var(--text-secondary, #5f6b6d);
      font-weight: bold;
      font-style: italic;
      white-space: nowrap;
      margin: 0;
      padding: 0;
    }

    .song-section-wrapper .section-note {
      font-size: var(--font-lyrics);
      color: var(--text-secondary, #5f6b6d);
      font-style: italic;
      white-space: nowrap;
    }

    .song-section-wrapper .section-collapse-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: none;
      background: none;
      color: var(--text-secondary, #5f6b6d);
      font-size: var(--font-ui);
      line-height: 1;
      cursor: pointer;
      width: 1.75rem;
      height: 1.75rem;
      padding: 0.05rem 0.25rem;
      opacity: 0;
      transition:
        opacity 0.25s ease-in-out,
        color 0.2s,
        transform 0.2s;
    }

    :host([edit-mode]) .song-section-wrapper .section-collapse-toggle {
      opacity: 1;
    }

    /* (no room for it outside edit mode: on a phone it wrapped under the title, a line of its own) */
    :host(:not([edit-mode])) .song-section-wrapper .section-collapse-toggle {
      display: none;
    }

    /* The lead sheet has notes for this part: shown in full when it is the part's view */
    .song-section-wrapper .melody-mark {
      display: inline-flex;
      align-items: center;
      color: var(--text-secondary, #5f6b6d);
      opacity: 0.6;
    }

    .song-section-wrapper.melody-shown .melody-mark {
      opacity: 1;
      color: var(--chord-color, #1d6a9c);
    }

    .song-section-wrapper .section-collapse-toggle:hover {
      color: var(--text-color, #34495e);
    }

    .song-section-wrapper .section-collapse-toggle:focus-visible {
      outline: 2px solid var(--focus-ring, #3498db);
      outline-offset: 2px;
      border-radius: 4px;
    }

    .song-section-wrapper .section-collapse-toggle .collapse-icon {
      display: inline-block;
      transition: transform 0.2s ease-in-out;
    }

    .song-section-wrapper.section-collapsed .section-collapse-toggle .collapse-icon {
      transform: rotate(-90deg);
    }

    /* One row, as tall as the content: opening and closing a section moves it between 0fr and 1fr (#startSlide) */
    .song-section-wrapper .section-body {
      display: grid;
      grid-template: 1fr / minmax(0, 1fr);
    }

    .song-section-wrapper .section-content {
      margin-top: 0;
    }

    .song-section-wrapper.sliding .section-content {
      overflow: hidden;
    }

    .song-section-wrapper .section-controls {
      display: flex;
      flex-direction: row;
      gap: 0.2rem;
      align-items: center;
      margin-left: auto;
      transition: opacity 0.25s ease-in-out;
    }

    /* Outside edit mode the controls are not in the page at all. Hidden with opacity they were still
       drawn, one on every section of every song, and an iPad on iOS 17 repainted them over and over
       as a song was scrolled, slowing down on later songs (docs/SPEED_TEST.md, "A trace of a slow
       iPad"). They fade in with edit mode (@starting-style: from Safari 17.5; on 17.4 they appear) */
    :host(:not([edit-mode])) .song-section-wrapper .section-controls {
      display: none;
    }

    @starting-style {
      :host([edit-mode]) .song-section-wrapper .section-controls {
        opacity: 0;
      }
    }

    .song-section-wrapper.section-collapsed .section-content,
    .song-section-wrapper.section-hidden .section-content {
      display: none;
    }

    .song-section-wrapper.section-hidden {
      display: none;
    }

    :host([edit-mode]) .song-section-wrapper.section-hidden {
      display: block;
    }

    :host([edit-mode]) .song-section-wrapper.section-hidden .section-title {
      text-decoration: line-through;
      opacity: 0.6;
    }

    .song-section-wrapper .hide-pill {
      display: flex;
      border: 1.5px solid var(--border-color, #7f8c8d);
      border-radius: 0.5rem;
      overflow: hidden;
      background: var(--bg-tertiary, rgba(255, 255, 255, 0.9));
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
      /* (no backdrop blur: the background is opaque, so there is nothing behind it to see, and one on every
         section is slow to draw and scroll in WebKit: docs/SPEED_TEST.md, "What it found") */
    }

    .song-section-wrapper .hide-pill button {
      border: none;
      background: var(--bg-secondary, rgba(255, 255, 255, 0.95));
      display: flex;
      align-items: center;
      justify-content: center;
      width: 2.25rem;
      height: 1.9rem;
      color: var(--text-secondary, #5f6b6d);
      padding: 0;
      cursor: pointer;
      transition:
        background-color 0.2s,
        color 0.2s;
    }

    .song-section-wrapper .hide-pill button + button {
      border-left: 1px solid var(--border-light, rgba(189, 195, 199, 0.6));
    }

    .song-section-wrapper .hide-pill button:focus-visible {
      outline: 2px solid var(--focus-ring, #3498db);
      outline-offset: -2px;
    }

    .song-section-wrapper .hide-pill button.active {
      background-color: var(--button-bg);
      color: var(--button-text, #fff);
    }

    .song-section-wrapper .hide-pill button:disabled {
      opacity: 0.4;
      cursor: not-allowed;
      background-color: var(--bg-tertiary, rgba(255, 255, 255, 0.5));
      color: var(--text-muted, #bdc3c7);
    }

    .song-section-wrapper.chords-hidden .chord {
      display: none;
    }

    .song-section-wrapper.lyrics-hidden .lyrics {
      display: none;
    }

    .song-section-wrapper .section-content {
      margin-top: 0;
      max-width: 100%;
      overflow-wrap: break-word;
      word-wrap: break-word;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .song-section-wrapper .chord-line {
      display: flex;
      margin-bottom: 0.2rem;
      line-height: 1.5em;
      flex-wrap: wrap;
    }

    /* The annotations of a line are at the end of its first row, or in a row above it (line-note.ts): they take no width of it */
    .song-section-wrapper .chord-line {
      position: relative;
    }

    .song-section-wrapper .chord-line.annotated {
      padding-top: var(--note-above, 0);
    }

    .song-section-wrapper .line-annotations {
      position: absolute;
      left: 0;
      top: 0;
      /* (a line box of the annotations' own, not the line's) */
      font-size: var(--font-annotation);
      line-height: 1.05;
      white-space: nowrap;
      visibility: hidden;
      /* Above the words it may run over, which would take its presses */
      z-index: 1;
    }

    .song-section-wrapper .line-annotations.wrap,
    .song-section-wrapper .line-annotations.wrap .annotation {
      white-space: normal;
    }

    /* In edit mode a line, a bar or a title is held to annotate it, and an annotation to change it */
    :host([edit-mode][annotatable]) .chord-line,
    :host([edit-mode][annotatable]) bar-grid,
    :host([edit-mode][annotatable]) .bar-lines,
    :host([edit-mode][annotatable]) .section-title,
    :host([edit-mode]) .annotation {
      -webkit-touch-callout: none;
      -webkit-user-select: none;
      user-select: none;
      cursor: pointer;
    }

    :host([edit-mode][annotatable]) .chord-line:hover,
    :host([edit-mode][annotatable]) .bar-lines:hover,
    :host([edit-mode][annotatable]) .section-title:hover {
      outline: 1px dashed var(--annotation-private-color);
      outline-offset: 2px;
      border-radius: 3px;
    }

    :host([edit-mode][annotatable]) .chord-line:focus-visible,
    :host([edit-mode][annotatable]) .bar-lines:focus-visible {
      outline: 2px solid var(--focus-ring, #3498db);
      outline-offset: 2px;
      border-radius: 3px;
    }

    .choosing .section-content {
      gap: 0.4rem;
      margin: 0.25rem 0 0.75rem;
    }

    .choice {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      box-sizing: border-box;
      width: 100%;
      min-height: 2.75rem;
      padding: 0.3rem 0.5rem;
      border: 1px solid var(--border-color, #d5dbdb);
      border-radius: 8px;
      background: var(--bg-secondary, #f9f9f9);
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .choice .chosen-from {
      flex: 1;
      min-width: 0;
    }

    .choice .chord-line {
      margin-bottom: 0;
    }

    .choice app-icon {
      flex: none;
      color: var(--text-secondary, #5f6b6d);
    }

    .choice:hover {
      border-color: var(--focus-ring, #3498db);
    }

    .choice:focus-visible {
      outline: 2px solid var(--focus-ring, #3498db);
      outline-offset: 1px;
    }

    .choice.changed {
      background: color-mix(in srgb, var(--color-warning, #f1c40f) 22%, transparent);
    }

    .song-section-wrapper .plain-annotations {
      margin-bottom: 0.1rem;
    }

    /* A word and the chords over it: the line breaks between units, never inside one */
    .song-section-wrapper .chord-unit {
      display: inline-flex;
    }

    .song-section-wrapper .chord-segment {
      display: inline-flex;
      flex-direction: column;
      white-space: pre-wrap;
    }

    .song-section-wrapper .chord-segment.chord-only {
      padding-right: 0.5em;
    }

    .song-section-wrapper.chords-hidden .chord-segment.chord-only {
      display: none;
    }

    .song-section-wrapper .chord {
      color: var(--chord-tint-ink, var(--chord-color, #1d6a9c));
      font-weight: bold;
      font-size: var(--font-chords);
      line-height: 1.1em;
      padding-right: 0.25em;
      font-family: var(--font-family-chords, 'Source Sans Pro', 'Segoe UI', sans-serif);
      display: inline-block;
      white-space: nowrap;
    }

    /* A tint behind the chords (Preferences: Chord highlight), on the chord's text so it also covers
       one that spills over the words after it. The bleed is a shadow, so no chord moves or measures wider. */
    .song-section-wrapper .chord chord-display {
      background: var(--chord-tint-bg, transparent);
      border-radius: 0.2em;
      box-shadow: 0.12em 0 0 var(--chord-tint-bg, transparent), -0.12em 0 0 var(--chord-tint-bg, transparent);
      -webkit-box-decoration-break: clone;
      box-decoration-break: clone;
    }

    /* (a bar line and a chord that is not one are not tinted) */
    .song-section-wrapper .chord.bar chord-display,
    .song-section-wrapper .chord.invalid chord-display {
      background: none;
      box-shadow: none;
    }

    /* A chord over words that go on under the next chord's room takes no width of its own */
    .song-section-wrapper .chord-segment.chord-spills .chord {
      width: 0;
      padding-right: 0;
      overflow: visible;
    }

    .song-section-wrapper .chord.bar {
      color: var(--text-tertiary, #95a5a6);
      font-weight: normal;
    }

    .song-section-wrapper .chord.invalid {
      color: var(--text-muted, #bdc3c7);
      opacity: 0.5;
      font-style: italic;
    }

    .song-section-wrapper .chord-empty {
      visibility: hidden;
    }

    /* A line of a long lyric with no chord over any of it has no row for them (\`collapseEmptyChordRows\`) */
    .song-section-wrapper .chord-unit.no-chords .chord-empty {
      display: none;
    }

    .song-section-wrapper .lyrics {
      color: var(--lyrics-color, inherit);
      font-family: var(--font-family-lyrics, inherit);
      font-size: var(--font-lyrics);
      line-height: 1.4em;
      padding: 0;
      margin: 0;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }

    .song-section-wrapper .chord.invalid {
      color: var(--color-danger, #e74c3c);
    }

    .song-section-wrapper .chord sup.chord-extension {
      display: inline-block;
      font-size: calc(var(--font-chords) * 0.75);
      line-height: 1;
      vertical-align: baseline;
      transform: translateY(-0.3em);
      margin-left: 0.05em;
    }
  `,
  ]

  constructor() {
    super()
    this.songIndex = 0
    this.sectionIndex = 0
    this.editMode = false
    this.annotatable = true
    this.hideMode = 'none'
    this.isCollapsed = false
    this.isHidden = false
    this.label = ''
    this.note = ''
    this.keyChange = ''
    this.annotations = NO_ANNOTATIONS
    this.firstBar = 0
    this._lines = undefined // Private storage for lines
    this._contentBlocks = []
    this._hasAnyChords = false
    this._hasAnyLyrics = false
    this._onControlClick = this._onControlClick.bind(this)
    this._onSummaryClick = this._onSummaryClick.bind(this)
    this.displayAsNashville = false
    this.nashvilleMinor = DEFAULT_NASHVILLE_MINOR
    this.unicodeAccidentals = false
    this.plainNames = false
    this.displayKey = ''
    this.capo = 0
    this.capoKey = ''
    this.melody = null
    this.melodyKey = ''
    this.pitchUp = 0
    this.melodyMeasures = null
    this.placement = null
    this.choosing = null
    this.time = ''
    this._sliding = null
  }

  /** The lead sheet has notes for this section, to show as music */
  _hasMelody(): boolean {
    return Boolean(this.melody && this.melodyMeasures?.length)
  }

  /**
   * Get the lines data for this section
   */
  get lines(): ChartLine[] | undefined {
    return this._lines
  }

  /**
   * Set the lines data and rebuild content blocks
   */
  set lines(value: ChartLine[] | undefined) {
    const oldValue = this._lines
    this._lines = value
    // (none too: a section is given another text when its song is, and keeps nothing of the one before)
    const lines = value ?? []
    this._contentBlocks = this._buildContentBlocks(lines)
    const { chords, words } = chordsAndWords(lines)
    this._hasAnyChords = chords
    this._hasAnyLyrics = words
    this.requestUpdate('lines', oldValue)
  }

  /**
   * In edit mode: a line, a bar or the title that is pressed and held asks for an annotation on it, and an
   * annotation to change that. (What is beside a title folds it)
   */
  override firstUpdated() {
    const root = this.renderRoot
    const requestAt = (path: HTMLElement[]): AnnotationRequestEvent | null => {
      if (!this.editMode || !this.annotatable) return null
      const annotation = path.find(({ dataset }) => dataset.annotationId !== undefined)
      const element = path.find(node =>
        node.matches('[data-line], [data-bar], .section-title, .plain-annotations')
      )
      const pressed = annotation ?? element
      if (!pressed) return null
      const { line, bar } = element?.dataset ?? {}
      const spot: AnnotationSpot = line
        ? { place: 'line', line: Number(line) }
        : bar
          ? { place: 'bar', bar: Number(bar) - this.firstBar }
          : { place: 'title' }
      return new AnnotationRequestEvent(this, spot, pressed, annotation?.dataset.annotationId)
    }
    const ask = (event: Event, path: HTMLElement[]) => {
      const request = requestAt(path)
      if (!request) return
      // (before the title's own click, which would fold the section)
      event.stopPropagation()
      event.preventDefault()
      this.dispatchEvent(request)
    }
    const pathOf = (event: Event) =>
      event.composedPath().filter(node => node instanceof HTMLElement)
    listenForLongPress(root, event => {
      const path = pathOf(event)
      return requestAt(path) && path[0]
    })
    root.addEventListener(
      'click',
      event => {
        if (!isTap(event)) ask(event, pathOf(event))
      },
      { capture: true }
    )
    root.addEventListener('keydown', event => {
      const { key, shiftKey } = event as KeyboardEvent
      const isMenu = key === 'ContextMenu' || (key === 'F10' && shiftKey)
      const [on] = pathOf(event)
      // (Enter on the heading folds it)
      if (on?.matches('[data-line], [data-bar]') && (key === 'Enter' || isMenu)) ask(event, [on])
      const title = isMenu && on?.querySelector<HTMLElement>(':scope .section-title')
      if (title) ask(event, [title])
    })
  }

  #chordLines: ResizeObserver | undefined
  #chordRowsFrame = 0

  /** Its fold button or heading was pressed: what comes of that moves, and a fold set in any other way is only drawn */
  #pressed = false
  #slide: Animation | undefined

  override willUpdate(changed: PropertyValues<this>) {
    const was = isFolded({
      hideMode: changed.get('hideMode') ?? this.hideMode,
      isCollapsed: changed.get('isCollapsed') ?? this.isCollapsed,
    })
    const folded = isFolded(this)
    if (was === folded) return
    this._sliding = this.#pressed ? (folded ? 'closed' : 'open') : null
    this.#pressed = false
  }

  /**
   * Open or close over a third of a second: the row the content is in goes between none and all of its height, whatever that is on
   * each frame. (A grid of bars is laid out over the first few, and going to a height measured before them ended in a jump.)
   */
  #startSlide() {
    this.#slide?.cancel()
    this.#slide = undefined
    if (!this._sliding) return
    const body = this.renderRoot.querySelector('.section-body') as HTMLElement
    const [shut, open] = [{ gridTemplateRows: '0fr' }, { gridTemplateRows: '1fr' }]
    const slide = body.animate(this._sliding === 'open' ? [shut, open] : [open, shut], {
      duration: 350,
      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    })
    this.#slide = slide
    slide.finished.then(
      () => {
        if (this.#slide === slide) this._sliding = null
      },
      // (stopped: it was pressed again, or is drawn another way)
      () => undefined
    )
  }

  override updated(changed: PropertyValues<this>) {
    if (changed.has('_sliding')) this.#startSlide()
    this.#watchLines()
  }

  /** What goes by where the words are is looked at once a line is laid out, and again when it is at another width, and when a font arrives */
  #watchLines() {
    const lines = Array.from(this.renderRoot.querySelectorAll<HTMLElement>('.chord-line'))
    this.#chordLines?.disconnect()
    if (!lines.length) return
    this.#chordLines ??= new ResizeObserver(() => this.#arrangeLines())
    for (const line of lines) this.#chordLines.observe(line)
    this.#arrangeLines()
    void document.fonts?.ready.then(() => this.#arrangeLines())
  }

  /** The rows of a line that have no chord have no room for any (`collapseEmptyChordRows`), and then its annotations have their place */
  #arrangeLines() {
    cancelAnimationFrame(this.#chordRowsFrame)
    this.#chordRowsFrame = requestAnimationFrame(() => {
      for (const line of this.renderRoot.querySelectorAll<HTMLElement>('.chord-line')) {
        collapseEmptyChordRows(line)
        if (line.classList.contains('annotated')) placeLineNote(line)
      }
    })
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this.#chordLines?.disconnect()
    cancelAnimationFrame(this.#chordRowsFrame)
  }

  /** @inheritdoc */
  override connectedCallback() {
    super.connectedCallback()
    if (!this.label?.trim() && this.dataset?.label) {
      this.label = this.dataset.label
    }
  }

  override cloneNode(deep = true): Node {
    const clone = super.cloneNode(deep)
    if (clone instanceof SongSection) {
      clone.lines = this._cloneLines(this.lines)
      clone.label = this.label
      clone.note = this.note
      clone.keyChange = this.keyChange
    }
    return clone
  }

  /** Its annotations where they are in what it is shown as: worked out for each time it is drawn */
  #notes: AnnotationsInView = { title: [], at: new Map() }

  override render() {
    const view = this._showsMelody() ? 'neither' : this._showsGrid() ? 'bars' : 'lines'
    this.#notes = annotationsInView(this.annotations, view, {
      lines: this._lines ?? [],
      bars: this.placement?.bars ?? [],
      firstBar: this.firstBar,
    })
    const classes = {
      'song-section-wrapper': true,
      'section-hidden': !!this.isHidden,
      // (one that is closing is there until it has)
      'section-collapsed': isFolded(this) && this._sliding !== 'closed',
      sliding: !!this._sliding,
      'chords-hidden': this.hideMode === 'chords',
      'lyrics-hidden': this.hideMode === 'lyrics',
      'melody-shown': this._showsMelody(),
      'edit-mode-active': !!this.editMode,
    }
    const label = (this.label || '').trim()
    const sectionLabel = label || t('section-numbered', { number: this.sectionIndex + 1 })

    return html` <div
      class=${classMap(classes)}
      role="region"
      aria-label=${sectionLabel}
      data-song-index=${this.songIndex}
      data-section-index=${this.sectionIndex}
    >
      ${label ? this._renderLabeledSection(label) : this._renderPlainSection()}
    </div>`
  }

  // willUpdate not needed - lines setter handles content block building

  _renderKeyChange() {
    if (!this.keyChange) return nothing
    const key = this.unicodeAccidentals
      ? convertAccidentalsToSymbols(this.keyChange)
      : this.keyChange
    return html`<span class="section-note section-key-change">${t('section-key-change', { key })}</span>`
  }

  _renderLabeledSection(label: string) {
    if (this.choosing)
      return html`<div class="song-section choosing">
        <div class="section-title-wrapper">
          <h3 class="section-title">${label}</h3>
          ${this.note ? html`<span class="section-note">${this.note}</span>` : nothing}
          ${this._renderKeyChange()}
        </div>
        <div class="section-content">${this._renderContent()}</div>
      </div>`
    const detailsOpen = this._shouldDetailsBeOpen()
    return html`
      <details class="song-section" ?open=${detailsOpen}>
        <summary class="section-label" @click=${this._onSummaryClick}>
          <div class="section-header">
            <div class="section-title-wrapper">
              <h3 class="section-title">${label}</h3>
              ${this.note ? html`<span class="section-note">${this.note}</span>` : ''}
              ${this._renderKeyChange()}
              ${this._renderMelodyMark()}
              ${renderAnnotations(this.#notes.title)}
              ${this._renderCollapseToggle()}
            </div>
            ${this._renderControls()}
          </div>
        </summary>
        <div class="section-body">
          <div class="section-content">${this._renderContent()}</div>
        </div>
      </details>
    `
  }

  _renderPlainSection() {
    return html`
      <div class="song-section">
        ${this.#notes.title.length ? html`<div class="plain-annotations">${renderAnnotations(this.#notes.title)}</div>` : nothing}
        <div class="section-content">${this._renderContent()}</div>
      </div>
    `
  }

  _renderControls() {
    const showAllActive =
      !this.isHidden &&
      (!this.hideMode ||
        this.hideMode === 'none' ||
        (this.hideMode === 'melody' && !this._hasMelody()))
    const showLyricsActive = !this.isHidden && this.hideMode === 'chords'
    const showChordsActive = !this.isHidden && this.hideMode === 'lyrics'
    const showNoneActive = this.isHidden || this.hideMode === 'hide'

    // Disable controls based on content
    const canShowLyrics = this._hasAnyLyrics
    const canShowChords = this._hasAnyChords
    const canShowAll = canShowLyrics && canShowChords

    const melodyActive = !this.isHidden && this._showsMelody()
    return html`
      <div class="section-controls" role="group" aria-label=${t('section-show-options')}>
        <div class="hide-pill">
          ${this._renderControlButton('show-all', 'lyrics-chords', t('section-all'), showAllActive, !canShowAll)}
          ${this._renderControlButton('show-lyrics', 'lyrics', t('section-lyrics'), showLyricsActive, !canShowLyrics)}
          ${this._renderControlButton('show-chords', 'chords', t('section-chords'), showChordsActive, !canShowChords)}
          ${this._hasMelody() ? this._renderControlButton('show-melody', 'treble-clef', t('section-melody'), melodyActive) : nothing}
          ${this._renderControlButton('show-none', 'hidden', t('section-none'), showNoneActive)}
        </div>
      </div>
    `
  }

  /**
   * A Show option: an icon, the bar's own for the whole song (<song-bar>), with its name for a screen reader and on hover. The icon is
   * made only in edit mode, where the controls are seen: four more components in every section of every song is a cost to an old iPad.
   */
  _renderControlButton(
    action: string,
    icon: IconName,
    label: string,
    active: boolean,
    disabled = false
  ) {
    // (the controls are only in a section with a label)
    const sectionLabel = this.label.trim()
    const ariaLabel = t('section-show-in', { what: label, section: sectionLabel })
    return html`
      <button
        class=${classMap({ active: !!active })}
        data-action=${action}
        aria-label=${ariaLabel}
        title=${ariaLabel}
        aria-pressed=${active ? 'true' : 'false'}
        ?disabled=${disabled}
        @click=${this._onControlClick}
      >
        ${this.editMode ? html`<app-icon name=${icon} size="20"></app-icon>` : nothing}
      </button>
    `
  }

  /** A music note by the title where the lead sheet has notes for the part (shown as them, or one tap away in edit mode) */
  _renderMelodyMark() {
    if (!this._hasMelody()) return nothing
    const shown = this._showsMelody()
    return html`<span
      class="melody-mark"
      role="img"
      aria-label=${t(shown ? 'section-melody-shown' : 'section-melody-has')}
      title=${t(shown ? 'section-melody-shown' : 'section-melody-has')}
      ><app-icon name="music" size="18"></app-icon
    ></span>`
  }

  _renderCollapseToggle() {
    const isCollapsed = isFolded(this)
    const ariaLabel = t(isCollapsed ? 'section-expand' : 'section-collapse')
    const classes = classMap({
      'section-collapse-toggle': true,
      active: isCollapsed,
    })
    return html`
      <button
        class=${classes}
        data-action="collapse"
        aria-label=${ariaLabel}
        aria-pressed=${isCollapsed ? 'true' : 'false'}
        @click=${this._onControlClick}
      >
        <span class="collapse-icon" aria-hidden="true">▾</span>
      </button>
    `
  }

  /** The section is shown as the notes of the lead sheet (and the sheet has them) */
  _showsMelody(): boolean {
    return this.hideMode === 'melody' && this._hasMelody()
  }

  /** The section is shown as the bars of the lead sheet */
  _showsGrid(): boolean {
    // Chords only, where the lead sheet has the bars: the chords by the bar (a section with no sheet keeps its line of chords). A section with no
    // words (an instrumental, an ending) is chords only whatever it is set to, so it is drawn on the page's grid too, and its barlines are over
    // those of the sections with words that are shown as chords: not as the chart's own line of bars (`bar-group`) beside them
    // ('melody' with no melody to show is the plain view: the notes are only shown where there are some)
    const wordless =
      !this._hasAnyLyrics &&
      (!this.hideMode || this.hideMode === 'none' || this.hideMode === 'melody')
    return (this.hideMode === 'lyrics' || wordless) && Boolean(this.placement?.bars.length)
  }

  /** Whether its lines and bars can be held, and reached with the keyboard, for an annotation */
  get #canBeHeld(): boolean {
    return this.editMode && this.annotatable
  }

  _renderContent() {
    if (this._showsMelody()) {
      // (the engraver is large: loaded the first time a section is shown as music)
      void import('./score-view.ts')
      return html`<score-view
        .melody=${this.melody}
        .melodyKey=${this.melodyKey}
        .songKey=${transposeKeyName(this.displayKey || this.melodyKey, this.pitchUp)}
        .measures=${this.melodyMeasures}
      ></score-view>`
    }
    if (this.placement && this._showsGrid()) {
      const grid = html`<bar-grid
        .bars=${this.placement.bars}
        .notes=${this.#notes.at}
        .annotatable=${this.#canBeHeld}
        .meter=${this.time}
        .displayAsNashville=${this.displayAsNashville}
        .nashvilleMinor=${this.nashvilleMinor}
        .unicodeAccidentals=${this.unicodeAccidentals}
        .plainNames=${this.plainNames}
        .displayKey=${this.displayKey}
        .capo=${this.capo}
        .capoKey=${this.capoKey}
      ></bar-grid>`
      // (the bars stay in view over the chords of them, which are changed as a row)
      return this.#toChoose(0, (this._lines as ChartLine[]).length, grid, { stays: true })
    }
    if (!this._contentBlocks || this._contentBlocks.length === 0) {
      return nothing
    }

    return this._contentBlocks.map((block, index) => {
      if (block.type === 'bar-group') {
        const notes = Array.from(
          { length: block.to - block.from },
          (_, i) => block.from + i
        ).flatMap(line => this.#notes.at.get(line) ?? [])
        const above = notes.length
          ? html`<div class="plain-annotations">${renderAnnotations(notes)}</div>`
          : nothing
        if (this.hideMode === 'chords') return above
        const bars = html`<div
          class="bar-lines"
          data-line=${block.from}
          tabindex=${this.#canBeHeld ? '0' : nothing}
        >${above}<bar-group
          .data=${block.data}
          .displayAsNashville=${this.displayAsNashville}
          .nashvilleMinor=${this.nashvilleMinor}
          .unicodeAccidentals=${this.unicodeAccidentals}
          .plainNames=${this.plainNames}
          .displayKey=${this.displayKey}
          .capo=${this.capo}
          .capoKey=${this.capoKey}
        ></bar-group></div>`
        return this.#toChoose(block.from, block.to, bars, { stays: true })
      }
      const { line, lineIndex } = block
      return this.#toChoose(lineIndex, lineIndex + 1, this._renderLine(line, index, lineIndex))
    })
  }

  /** A line as one to choose, or what changes it where it is open */
  #toChoose(
    from: number,
    to: number,
    content: TemplateResult | typeof nothing,
    { stays = false } = {}
  ) {
    if (!this.choosing || content === nothing) return content
    const { changed, open } = this.choosing
    if (open === from) return html`${stays ? content : nothing}<slot name="open"></slot>`
    const isChanged = Array.from({ length: to - from }, (_, i) => from + i).some(line =>
      changed.has(line)
    )
    return html`<button
      type="button"
      class=${classMap({ choice: true, changed: isChanged })}
      data-choice=${from}
      @click=${() => this.dispatchEvent(new LineChosenEvent(this.sectionIndex, from, to))}
    ><span class="chosen-from">${content}</span><app-icon name="edit" size="18"></app-icon></button>`
  }

  /** Go to a line that can be chosen */
  focusLine(from: number): void {
    this.renderRoot.querySelector<HTMLElement>(`[data-choice="${from}"]`)?.focus()
  }

  /** What each segment shows (lyrics that are only hyphens or spaces show none) */
  #shownSegments(normalized: ReturnType<SongSection['_normalizeSegmentLyrics']>): ChartSegment[] {
    let hasPreviousLyrics = false
    return normalized.map(segment => {
      const hasLyrics = this._segmentHasLyrics(segment)
      const lyrics = hasLyrics
        ? this._formatLyricsText(segment.lyrics, hasPreviousLyrics, !!segment.__joinWithPrev)
        : ''
      if (hasLyrics) hasPreviousLyrics = true
      return { ...segment, lyrics }
    })
  }

  _renderLine(line: ChartLine | undefined, index: number, lineIndex = index) {
    const segments = line?.segments || []
    if (segments.length === 0) {
      return nothing
    }

    const normalizedSegments = this._normalizeSegmentLyrics(segments)

    // Check if this line has ANY chords
    const lineHasChords = normalizedSegments.some(seg => seg.chord?.trim())

    // (with the lyrics hidden a chord has no words to spill over or to stay with: each is a chord of its own, with its room)
    const shown = this.#shownSegments(normalizedSegments).map(segment =>
      this.hideMode === 'lyrics' ? { ...segment, lyrics: '' } : segment
    )

    // The line wraps between units: words, with the chords over them, never inside a word
    const units = lineHasChords
      ? groupSegmentsIntoUnits(shown, { reserveChords: this.hideMode !== 'chords' })
      : shown.map(segment => [segment])

    const notes = this.#notes.at.get(lineIndex)
    return html`
      <div
        class=${classMap({ 'chord-line': true, annotated: notes !== undefined })}
        data-line-index=${index}
        data-line=${lineIndex}
        tabindex=${this.#canBeHeld ? '0' : nothing}
      >
        ${units.map(
          unit =>
            html`<span class="chord-unit">${unit.map((piece, at) =>
              // (a chord spills over the chordless words after it, which the unit has made room for)
              this._renderSegment(
                piece,
                lineHasChords,
                !!piece.chord &&
                  unit[at + 1] !== undefined &&
                  !unit[at + 1].chord &&
                  chordFitsOverWords(unit, at)
              )
            )}</span>`
        )}
        ${notes ? html`<span class="line-annotations">${renderAnnotations(notes)}</span>` : nothing}
      </div>
    `
  }

  _renderSegment(segment: ChartSegment, lineHasChords = true, chordSpills = false) {
    const hasLyrics = segment.lyrics.length > 0
    const chordText = segment.chord || ''
    const classes = classMap({
      'chord-segment': true,
      'chord-only': !hasLyrics,
      'chord-spills': chordSpills && hasLyrics,
    })

    // If the line has no chords at all, don't render chord placeholders
    const shouldRenderChordSpace = lineHasChords

    return html`
      <span class=${classes}>
        ${
          shouldRenderChordSpace
            ? chordText
              ? this._renderChord(chordText, segment.valid === false)
              : html`<span class="chord chord-empty">&nbsp;</span>`
            : nothing
        }
        ${hasLyrics ? html`<span class="lyrics">${segment.lyrics}</span>` : nothing}
      </span>
    `
  }

  _renderChord(chordText: string, isInvalid: boolean) {
    const classes = classMap({
      chord: true,
      bar: isBarMarker(chordText),
      invalid: !!isInvalid,
    })
    const chord = html`<chord-display
          .chord=${chordText}
          .displayKey=${this.displayKey}
          .displayAsNashville=${this.displayAsNashville}
          .nashvilleMinor=${this.nashvilleMinor}
          .unicodeAccidentals=${this.unicodeAccidentals}
          .plainNames=${this.plainNames}
          .invalid=${!!isInvalid}
          .capo=${this.capo}
          .capoKey=${this.capoKey}
        ></chord-display>`
    return html`
      <span class=${classes}>
        ${chord}
      </span>
    `
  }

  _onControlClick(event: Event): void {
    event.stopPropagation()
    event.preventDefault()
    this.#act((event.currentTarget as HTMLElement).dataset.action as string)
  }

  _onSummaryClick(event: Event): void {
    event.preventDefault()
    this.#act('collapse')
  }

  #act(action: string): void {
    this.#pressed = action === 'collapse'
    this.dispatchEvent(new SectionActionEvent(this.songIndex, this.sectionIndex, action))
  }

  _shouldDetailsBeOpen(): boolean {
    if (this.editMode) return true
    return !isFolded(this) || this._sliding === 'closed'
  }

  /**
   * Build content blocks from lines, grouping consecutive bar-only lines together
   * @param lines - Raw line data
   * @returns Content blocks for rendering
   * @private
   */
  _buildContentBlocks(lines: ChartLine[]): ContentBlock[] {
    if (!Array.isArray(lines) || lines.length === 0) {
      return []
    }

    const blocks: ContentBlock[] = []
    let i = 0

    while (i < lines.length) {
      const line = lines[i]
      if (this._isBarLineLine(line)) {
        const barLines = this._collectBarGroup(lines, i)
        blocks.push({
          type: 'bar-group',
          data: this._buildBarGroupData(barLines),
          from: i,
          to: i + barLines.length,
        })
        i += barLines.length
      } else {
        blocks.push({ type: 'line', line, lineIndex: i })
        i++
      }
    }

    return blocks
  }

  /**
   * Collect consecutive bar-only lines into a group
   * @param lines - All lines
   * @param startIndex - Index to start collecting from
   * @returns Group of consecutive bar lines
   * @private
   */
  _collectBarGroup(lines: ChartLine[], startIndex: number): ChartLine[] {
    const group: ChartLine[] = []
    for (let i = startIndex; i < lines.length; i++) {
      const candidate = lines[i]
      if (this._isBarLineLine(candidate)) {
        group.push(candidate)
      } else {
        break
      }
    }
    return group
  }

  /**
   * Build structured data for rendering a bar group with aligned measures
   * @param lines - Bar-only lines
   * @returns Structured bar group data
   * @private
   */
  _buildBarGroupData(lines: ChartLine[]): BarGroupData {
    if (!lines.length) {
      return { measuresPerLine: [], maxMeasures: 0 }
    }

    const measuresPerLine = lines.map(line => {
      const items: { chord: string; isBar: boolean }[] = []
      line.segments?.forEach(segment => {
        if (segment.chord) {
          items.push({
            chord: segment.chord,
            isBar: isBarMarker(segment.chord),
          })
        }
      })

      const measures: Measure[] = []
      let currentMeasure: string[] = []

      items.forEach(item => {
        if (item.isBar) {
          measures.push({
            chords: currentMeasure,
            bar: item.chord,
          })
          currentMeasure = []
        } else {
          currentMeasure.push(item.chord)
        }
      })

      if (currentMeasure.length > 0 || measures.length === 0) {
        measures.push({
          chords: currentMeasure,
          bar: null,
        })
      }

      return measures
    })

    const maxMeasures = Math.max(1, ...measuresPerLine.map(measures => measures.length))
    return { measuresPerLine, maxMeasures }
  }

  /**
   * Check if a line contains only chords and bar markers (no lyrics)
   * @param line - Line to check
   * @returns True if line is bar-only
   * @private
   */
  _isBarLineLine(line: ChartLine | undefined): boolean {
    if (!line?.segments || line.segments.length === 0) return false
    let hasBar = false
    for (const segment of line.segments) {
      const hasLyrics = segment.lyrics && segment.lyrics.trim().length > 0
      if (hasLyrics) return false
      if (segment.chord && isBarMarker(segment.chord)) {
        hasBar = true
      }
    }
    return hasBar
  }

  /**
   * Deep clone lines data
   * @param lines - Lines to clone
   * @returns Cloned lines
   * @private
   */
  _cloneLines(lines: ChartLine[] | undefined): ChartLine[] {
    if (!Array.isArray(lines)) {
      return []
    }
    return lines.map(line => ({
      segments: (line.segments || []).map(segment => ({ ...segment })),
    }))
  }

  /**
   * When chords are hidden, collapse filler hyphen markers (e.g. " - ")
   * so lyrics read naturally.
   */
  _formatLyricsText(text: string, previousHadLyrics = false, joinWithPrev = false): string {
    if (!text) {
      return ''
    }
    if (this.hideMode !== 'chords') {
      return text
    }
    return formatHiddenLyricsText(text, previousHadLyrics, joinWithPrev)
  }

  _segmentHasLyrics(segment: ChartSegment): boolean {
    return segmentHasVisibleLyrics(segment)
  }

  _normalizeSegmentLyrics(segments: ChartSegment[]): RenderedSegment[] {
    if (!Array.isArray(segments) || segments.length === 0) {
      return []
    }
    if (this.hideMode !== 'chords') {
      return segments
    }
    return normalizeSegmentsForHiddenChords(segments)
  }
}

customElements.define('song-section', SongSection)

declare global {
  interface HTMLElementTagNameMap {
    'song-section': SongSection
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SectionActionEvent.type]: SectionActionEvent
    [AnnotationRequestEvent.type]: AnnotationRequestEvent
  }
}
