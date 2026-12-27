import { css, html, LitElement, nothing } from 'lit'
import type { ChartAnnotations } from '../js/annotations/shown.ts'
import type { ParsedChart, SectionState } from '../js/data-types.ts'
import type { PitchId } from '../js/instrument-pitch.ts'
import type { SongCues } from '../js/score-section.ts'
import type { ShownScore } from '../js/score-shown.ts'
import {
  DEFAULT_PRINT_LAYOUT,
  everythingStates,
  type PrintContent,
  type PrintMode,
} from '../js/setlist/print-plan.ts'
import type { SungOrder } from '../js/sung-order.ts'
import { t } from '../js/text.ts'
import type { Tuning } from '../js/tuning.ts'
import './score-view.ts'
import './song-display.ts'
import { BarGrid } from './bar-grid.ts'
import type { ScoreView } from './score-view.ts'
import type { SongDisplay } from './song-display.ts'
import type { SongSection } from './song-section.ts'

/** One song as it is printed: what the page has of it, and how it is to be drawn */
export interface PrintSong {
  songIndex: number
  /** Its place in the setlist, and how many songs there are, for "song 5 of 7" (when only some are printed: the setlist's, not the printout's) */
  position?: number
  of?: number
  title: string
  author: string
  /** Key, tempo, time and capo as one line ("Key - G | Tempo - 72") */
  meta: string
  parsed: ParsedChart
  capo: number
  tuning: Tuning | null
  pitch: PitchId | null
  annotations: ChartAnnotations | null
  cues: SongCues | null
  /** In `everything` mode, what of the song is printed */
  content: PrintContent
  /** The lead sheet, for a song that is printed as one; null: the chart */
  sheet: ShownScore | null
  /** The lines at the foot of the page: the copyright, CCLI Song #, CCLI License # */
  notice: string[]
  /**
   * The state each part is printed in, in the order the chart writes them, where it is already worked out (what the Worker is sent: it has no screen to
   * ask, docs/PRINTING.md); otherwise the mode and `resolve` say
   */
  states?: SectionState[]
  /** The order its sections are sung in, as short codes ("V1 C×2 B") (the structure viewer); '' for none */
  structure?: string
  /** The order its sections are drawn in, those the leader's structure does not sing last; none: as the chart is written */
  order?: SungOrder | null
  /** Those not sung are printed too, under a heading (the default), or left out */
  notSung?: boolean
}

/** What the charts read from the page for the paper: its colours, and the sizes of its text (the same for the print and for measuring it) */
const PAPER = css`
    color-scheme: light;
    background: #fff;
    color: #000;
    /* What the charts read from the page, as the light theme has it, at the size of paper (not of the screen) */
    --bg-color: #fff;
    --bg-secondary: #fff;
    --bg-tertiary: #fff;
    --text-color: #000;
    --text-secondary: #333;
    --text-tertiary: #555;
    --text-muted: #777;
    --lyrics-color: #000;
    --chord-color: #0d4a75;
    --annotation-private-color: #333;
    --annotation-shared-color: #8a2d10;
    --border-color: #bbb;
    --border-light: #ddd;
    --sheet-background: #fff;
    --sheet-text: #000;
    --sheet-notice: #333;
    --chord-tint-bg: initial;
    --chord-tint-ink: initial;
    --annotation-tint-bg: initial;
    --annotation-tint-ink: initial;
    --font-scale: 1;
    --font-base: 12pt;
    --font-lyrics: 12pt;
    --font-chords: 11pt;
    --font-annotation: 12pt;
    --font-ui: 10pt;
    --font-ui-small: 9pt;
    --song-margin: 0;
    line-height: 1.35;
`

/** The sizes of the text where the chart is in two columns, which are half a page each */
const TWO_COLUMN_TEXT = css`
  --font-lyrics: 10.5pt;
  --font-chords: 9.5pt;
  --font-annotation: 10.5pt;
`

/** The grids of bars under a node, through the shadow roots of the charts */
function barGridsIn(root: ParentNode): BarGrid[] {
  const found: BarGrid[] = []
  for (const el of root.querySelectorAll('*')) {
    if (el instanceof BarGrid) found.push(el)
    if (el.shadowRoot) found.push(...barGridsIn(el.shadowRoot))
  }
  return found
}

/** The next frame drawn, or a tenth of a second (a page that is not shown draws none) */
const nextFrame = () =>
  new Promise<void>(done => {
    const late = setTimeout(done, 100)
    requestAnimationFrame(() => {
      clearTimeout(late)
      setTimeout(done, 0)
    })
  })

/**
 * A setlist as paper (docs/PRINTING.md): each song on a page of its own (or more, if it is long), with its
 * title, writers, key and the notice SongSelect's charts have. It is on the page only for as long as it takes
 * to print: `ready()` says when everything in it is drawn, and the stylesheet (style.css, "print") hides the
 * rest of the app for the print, so the person's screen is never changed.
 *
 * Always black on white, in whatever theme the screen has: the colours the charts read from the page are
 * set here, so nothing of the dark theme, a chosen tint or the text size of the screen reaches the paper.
 *
 * @property {PrintSong[]} songs
 * @property {boolean} blackAndWhite - Every colour is black
 * @property {'everything'|'as-set'} mode - `as-set` takes the state of each part from `resolve`
 */
export class SetlistPrint extends LitElement {
  static override properties = {
    songs: { attribute: false },
    mode: { type: String },
    blackAndWhite: { type: Boolean, reflect: true, attribute: 'black-and-white' },
    landscape: { type: Boolean, reflect: true },
    columns: { type: Number, reflect: true },
    measuring: { type: Boolean, reflect: true },
    setlistName: { type: String, attribute: 'setlist-name' },
    resolve: { attribute: false },
  }

  declare songs: PrintSong[]
  /** Laid out where it is not seen, at the width it prints at, while the grids of bars measure what they need (`ready()`) */
  declare measuring: boolean
  declare mode: PrintMode
  /** Every colour is black */
  declare blackAndWhite: boolean
  /** The pages are wider than they are tall (the page's own size, `@page` in style.css) */
  declare landscape: boolean
  /** How many columns a chart is set in: 1 or 2 */
  declare columns: 1 | 2
  declare setlistName: string
  /** The state of a part as the screen has it (the page's section controller), for `as-set` */
  declare resolve:
    | ((songIndex: number, sectionIndex: number, section: SongSection) => SectionState)
    | null

  constructor() {
    super()
    this.songs = []
    this.measuring = false
    this.mode = 'everything'
    this.blackAndWhite = false
    this.landscape = DEFAULT_PRINT_LAYOUT.landscape
    this.columns = DEFAULT_PRINT_LAYOUT.columns
    this.setlistName = ''
    this.resolve = null
  }

  static override styles = css`
    /* Not on the screen, ever: the paper is what the browser prints */
    :host {
      display: none;
    }
    @media print {
      :host {
        display: block;
        ${PAPER}
        height: 100%;
      }
    }

    /* Laid out where nobody sees it, at the width it is printed at, for the grids of bars to measure (\`ready()\`): the same sizes as
       the print, none of its colours */
    :host([measuring]) {
      display: block;
      position: absolute;
      top: 0;
      left: -10000px;
      width: 210mm;
      visibility: hidden;
      pointer-events: none;
      ${PAPER}
    }
    :host([measuring][landscape]) {
      width: 297mm;
    }

    /* The page's orientation: a named page, which style.css gives its size (an @page rule cannot be in a shadow root) */
    :host {
      page: print-portrait;
    }
    :host([landscape]) {
      page: print-landscape;
    }
    /* Two columns: the chart is set in two, which go on to the next page when they are full (and are even on the last
       one: not "fill", which made a page of nothing after it); the title above them and the header and notice around them
       are the page's width. A part is kept whole in one of them (song-section). The words are a little smaller, as a
       column is half a page */
    .chart {
      display: block;
    }
    :host([columns='2']) .chart,
    :host([landscape]) .chart {
      column-count: 2;
      column-gap: 9mm;
    }
    @media print {
      :host([columns='2']),
      :host([landscape]) {
        ${TWO_COLUMN_TEXT}
      }
    }
    :host([measuring][columns='2']),
    :host([measuring][landscape]) {
      ${TWO_COLUMN_TEXT}
    }

    /* Black and white: every colour the charts take from the page is black (the chords, annotations,
       titles and the small print), for a printer that has no colour or a page that is to be copied */
    @media print {
      :host([black-and-white]) {
        --chord-color: #000;
        --annotation-private-color: #000;
        --annotation-shared-color: #000;
        --text-secondary: #000;
        --text-tertiary: #000;
        --text-muted: #000;
        --sheet-notice: #000;
        --border-color: #000;
      }
      :host([black-and-white]) .meta,
      :host([black-and-white]) .notice,
      :host([black-and-white]) .running {
        color: #000;
      }
    }

    /* A song is a table, for what only a table repeats: its <thead> and <tfoot> are on every page the song is on, a
       "Song 3 of 7" at the top and the notice at the foot, whichever the browser (Chrome, Safari and Firefox all do). The
       table is at least a page tall (a percentage, of the page's content area: style.css gives <html>, <body> and
       this a height of 100% in print; not vh, which a browser's print takes from the window), so the foot is at the
       bottom of the page. The page margin is the padding of its cells, so it is repeated with them: the page itself
       has none (style.css), and the browser's own header and footer print in the margin. */
    .song {
      display: contents;
    }
    table {
      width: 100%;
      height: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      break-after: page;
    }
    .song:last-child table {
      break-after: auto;
    }
    th,
    td {
      padding: 0 14mm;
      text-align: left;
      font-weight: normal;
      vertical-align: top;
    }
    thead td {
      padding-top: 14mm;
      padding-bottom: 0.6em;
    }
    tfoot td {
      padding-bottom: 14mm;
      vertical-align: bottom;
    }
    /* Where this page is in the setlist, on every page, big enough to be seen from across a table */
    .running {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 1em;
      font-size: 10pt;
      color: #555;
    }
    .running .where {
      font-size: 12pt;
      font-weight: bold;
      color: #000;
      white-space: nowrap;
    }
    header {
      text-align: center;
      margin-bottom: 0.9em;
      /* (a title is not left at the foot of a page, away from its chart) */
      break-after: avoid;
    }
    h1 {
      margin: 0;
      font-size: 20pt;
      line-height: 1.2;
    }
    .author {
      margin: 0.2em 0 0;
      font-size: 11pt;
      font-style: italic;
    }
    .meta,
    .structure {
      margin: 0.2em 0 0;
      font-size: 10pt;
      color: #333;
    }
    score-view {
      padding-bottom: 0;
    }
    .notice {
      padding-top: 0.8em;
      font-family: Times, 'Times New Roman', serif;
      font-size: 7pt;
      line-height: 1.2;
      text-align: center;
      color: #333;
      break-inside: avoid;
    }
    .notice p {
      margin: 0;
    }
  `

  /**
   * Resolves when every song is drawn, its parts are in the state they are printed in, and its lead sheet is engraved:
   * the time to print.
   */
  async ready(): Promise<void> {
    await this.updateComplete
    const displays = [...this.renderRoot.querySelectorAll<SongDisplay>('song-display')]
    await Promise.all(displays.map(display => display.updateComplete))
    await customElements.whenDefined('song-section')
    for (const song of this.songs) {
      const display = this.renderRoot.querySelector<SongDisplay>(
        `section[data-song-index="${song.songIndex}"] song-display`
      )
      // (a song printed as its lead sheet has no chart to set)
      if (!display) continue
      const sections = [
        ...(display.shadowRoot as ShadowRoot).querySelectorAll<SongSection>('song-section'),
      ]
      const states =
        song.states ??
        everythingStates(
          song.content,
          song.parsed.sections.map(section => section.chordsOnly === true)
        )
      const resolve = this.resolve
      const spare = sections.filter(each => song.order?.notSung.includes(each.sectionIndex))
      for (const section of sections) {
        const state =
          !song.states && this.mode === 'as-set' && resolve
            ? resolve(song.songIndex, section.sectionIndex, section)
            : states[section.sectionIndex]
        section.hideMode = state.hideMode
        section.isCollapsed = state.isCollapsed
        section.isHidden = state.isHidden
        // (left out, but for one the person has shown on the screen, where it is printed as it is there)
        if (!song.states && song.notSung === false && spare.includes(section))
          section.isHidden ||= !state.showsNotSung
        section.editMode = false
      }
      // (a heading over nothing is not printed)
      display.marksNotSung = spare.some(section => !section.isHidden)
      await Promise.all([display, ...sections].map(each => each.updateComplete))
    }
    await this.measureGrids()
    const sheets = [...this.renderRoot.querySelectorAll<ScoreView>('score-view')]
    await Promise.all(sheets.map(sheet => sheet.settled()))
  }

  /**
   * The grids of bars measure what their bars need, and choose how many go to a line and how wide a cell is, from the width they are
   * drawn at: which the paper never is on a screen. So it is laid out where nobody sees it, at the width it prints at (a page, or a
   * column of it), until they have, and the print is made with what they chose: a crowded bar takes two cells, or its chords are squeezed,
   * as they are on a screen. The grids of the paper are laid out among themselves (`BarGrid.group`), and not with those of the page.
   */
  private async measureGrids(): Promise<void> {
    const grids = barGridsIn(this.renderRoot)
    if (!grids.length) return
    this.measuring = true
    try {
      await this.updateComplete
      // (until each has chosen: a few frames, never for ever, as a page that is not shown draws none)
      for (let frames = 0; frames < 30; frames++) {
        await nextFrame()
        if (grids.every(grid => grid.cell > 0 || !grid.bars?.length)) break
      }
      // (and the frames after, when a grid draws again at the cell it was given, and what it measures then is the same)
      await nextFrame()
      await nextFrame()
    } finally {
      this.measuring = false
    }
  }

  /**
   * The state each part of each song is in now (after `ready()`), in the order the chart writes them, by the song's place in the setlist: for the Worker, which
   * draws the same parts in the same states and has nothing on screen to resolve them from
   */
  collectStates(): Record<number, SectionState[]> {
    const states: Record<number, SectionState[]> = {}
    for (const song of this.songs) {
      const display = this.renderRoot.querySelector<SongDisplay>(
        `section[data-song-index="${song.songIndex}"] song-display`
      )
      if (!display) continue
      states[song.songIndex] = [
        ...(display.shadowRoot as ShadowRoot).querySelectorAll<SongSection>('song-section'),
      ]
        .sort((a, b) => a.sectionIndex - b.sectionIndex)
        .map(({ hideMode, isCollapsed, isHidden }) => ({ hideMode, isCollapsed, isHidden }))
    }
    return states
  }

  override render() {
    const total = this.songs.length
    return html`${this.songs.map(
      (song, place) => html`
        <section class="song" data-song-index=${song.songIndex}>
          <table>
            <thead>
              <tr>
                <td>
                  <div class="running">
                    <span class="setlist">${this.setlistName}</span>
                    <span class="where">${t('print-song-of', { number: song.position ?? place + 1, total: song.of ?? total })}</span>
                  </div>
                </td>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <header>
                    <h1>${song.title}</h1>
                    ${song.author ? html`<p class="author">${song.author}</p>` : nothing}
                    ${song.meta ? html`<p class="meta">${song.meta}</p>` : nothing}
                    ${song.structure ? html`<p class="structure">${song.structure}</p>` : nothing}
                  </header>
                  ${
                    song.sheet
                      ? html`<score-view
                          .melody=${song.sheet.melody}
                          .melodyKey=${song.sheet.key}
                          .songKey=${song.sheet.songKey}
                        ></score-view>`
                      : html`<div class="chart">
                          <song-display
                            .parsed=${song.parsed}
                            .order=${song.order ?? null}
                            .songIndex=${song.songIndex}
                            .capo=${song.capo}
                            .tuning=${song.tuning}
                            .pitch=${song.pitch}
                            .annotations=${song.annotations}
                            .cues=${song.cues}
                            .editable=${false}
                          ></song-display>
                        </div>`
                  }
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>
                  <footer class="notice">
                    ${song.notice.map(line => html`<p>${line}</p>`)}
                  </footer>
                </td>
              </tr>
            </tfoot>
          </table>
        </section>`
    )}`
  }
}
customElements.define('setlist-print', SetlistPrint)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-print': SetlistPrint
  }
}
