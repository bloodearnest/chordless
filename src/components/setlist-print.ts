import { css, html, LitElement, nothing } from 'lit'
import type { ChartAnnotations } from '../js/annotations/shown.ts'
import type { ParsedChart, SectionState } from '../js/data-types.ts'
import type { PitchId } from '../js/instrument-pitch.ts'
import type { SongCues } from '../js/score-section.ts'
import type { ShownScore } from '../js/score-shown.ts'
import { everythingStates, type PrintContent, type PrintMode } from '../js/setlist/print-plan.ts'
import { t } from '../js/text.ts'
import type { Tuning } from '../js/tuning.ts'
import './score-view.ts'
import './song-display.ts'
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
   * The state each part is printed in, where it is already worked out (what the Worker is sent: it has no screen to
   * ask, docs/PRINTING.md); otherwise the mode and `resolve` say
   */
  states?: SectionState[]
}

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
    setlistName: { type: String, attribute: 'setlist-name' },
    resolve: { attribute: false },
  }

  declare songs: PrintSong[]
  declare mode: PrintMode
  /** Every colour is black */
  declare blackAndWhite: boolean
  declare setlistName: string
  /** The state of a part as the screen has it (the page's section controller), for `as-set` */
  declare resolve:
    | ((songIndex: number, sectionIndex: number, section: SongSection) => SectionState)
    | null

  constructor() {
    super()
    this.songs = []
    this.mode = 'everything'
    this.blackAndWhite = false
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
        height: 100%;
      }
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
      :host([black-and-white]) .notice .where {
        color: #000;
      }
    }

    /* A song is at least a page tall, with its notice at the foot of its last page (as on SongSelect's
       charts). The height is a percentage, of the page's content area (style.css gives <html>, <body> and
       this a height of 100% in print): not vh, which a browser's print takes from the window, not the page.
       A song longer than a page has its notice after its last part. */
    /* (the page margin, as padding that is repeated on every page the song is on, as the page has no margin
       of its own: style.css) */
    .song {
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      min-height: 100%;
      padding: 14mm;
      box-decoration-break: clone;
      -webkit-box-decoration-break: clone;
      break-after: page;
    }
    .song .notice {
      margin-top: auto;
    }
    .song:last-child {
      break-after: auto;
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
    .meta {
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
    .notice .where {
      margin-top: 0.4em;
      color: #555;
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
      const states = song.states ?? everythingStates(song.content, sections.length)
      const resolve = this.resolve
      sections.forEach((section, index) => {
        const state =
          !song.states && this.mode === 'as-set' && resolve
            ? resolve(song.songIndex, index, section)
            : states[index]
        section.hideMode = state.hideMode
        section.isCollapsed = state.isCollapsed
        section.isHidden = state.isHidden
        section.editMode = false
      })
      await Promise.all(sections.map(section => section.updateComplete))
    }
    const sheets = [...this.renderRoot.querySelectorAll<ScoreView>('score-view')]
    await Promise.all(sheets.map(sheet => sheet.settled()))
  }

  /**
   * The state each part of each song is in now (after `ready()`), by the song's place in the setlist: for the Worker, which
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
      ].map(({ hideMode, isCollapsed, isHidden }) => ({ hideMode, isCollapsed, isHidden }))
    }
    return states
  }

  override render() {
    const total = this.songs.length
    return html`${this.songs.map(
      (song, place) => html`
        <section class="song" data-song-index=${song.songIndex}>
          <header>
            <h1>${song.title}</h1>
            ${song.author ? html`<p class="author">${song.author}</p>` : nothing}
            ${song.meta ? html`<p class="meta">${song.meta}</p>` : nothing}
          </header>
          ${
            song.sheet
              ? html`<score-view
                  .melody=${song.sheet.melody}
                  .melodyKey=${song.sheet.key}
                  .songKey=${song.sheet.songKey}
                ></score-view>`
              : html`<song-display
                  .parsed=${song.parsed}
                  .songIndex=${song.songIndex}
                  .capo=${song.capo}
                  .tuning=${song.tuning}
                  .pitch=${song.pitch}
                  .annotations=${song.annotations}
                  .cues=${song.cues}
                ></song-display>`
          }
          <footer class="notice">
            ${song.notice.map(line => html`<p>${line}</p>`)}
            <p class="where">${t('print-footer', { setlist: this.setlistName, number: song.position ?? place + 1, total: song.of ?? total })}</p>
          </footer>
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
