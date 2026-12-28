import { css, html, LitElement, nothing } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import { stackBarNotes } from '../js/annotations/line-note.ts'
import {
  type BarLayout,
  barLines,
  type Columned,
  fitOf,
  forgetGrid,
  reportSize,
  spanOf,
  squeezeOf,
} from '../js/bar-columns.ts'
import type { ShownAnnotation } from '../js/data-types.ts'
import {
  carriedBeats,
  emptyBarShows,
  type PlacedBar,
  type PlacedChord,
} from '../js/section-bars.ts'
import type { ChordPlace, ShownChords } from '../js/sheet-chords.ts'
import { DEFAULT_NASHVILLE_MINOR, type NashvilleMinor } from '../js/transpose.ts'
import { annotationStyles, renderAnnotations } from './chart-annotation.ts'
import './chord-display.ts'
import { ChordPressEvent, chordPressLabel, chordPressStyles } from './chord-press.ts'

/** Where a bar is in its line of bars */
interface Place {
  first: boolean
  rowStart: boolean
  lineEnd: boolean
  /** The cells it takes: more than one for a bar that is too long for one */
  span: number
}

/** The kinds of barline: how one is drawn is in the styles, and it is the same wherever it is */
type BarLine = 'single' | 'double' | 'final' | 'repeat-start' | 'repeat-end'

/** No chord: a bar of rest, drawn as one and not as a chord */
const NO_CHORD = /^\(?N\.?C\.?\)?$/i

/** Each beat is two columns, so a chord can sit on an off beat */
const PER_BEAT = 2

/** The barline at the end of a bar (at the end of a line: the bars in a line share their lines) */
function closing(bar: PlacedBar): BarLine {
  return bar.barline === 'double' || bar.barline === 'final' || bar.barline === 'repeat-end'
    ? bar.barline
    : 'single'
}

/**
 * A section as bars, the way a jazz chart is written (docs/JAZZ_CHARTS.md): equal-width bars, a bar's chords
 * where they fall in it, a bar with no chord of its own the last chord again. The chords are the chart's; the bars are
 * the lead sheet's. How many bars go on a line is the page's, so the barlines of one section are over those of the
 * next (`bar-columns.ts`).
 */
export class BarGrid extends LitElement implements Columned {
  static override properties = {
    bars: { attribute: false },
    displayAsNashville: { type: Boolean, attribute: 'display-as-nashville' },
    /** Where the numbers of a minor key count from */
    nashvilleMinor: { type: String, attribute: false },
    unicodeAccidentals: { type: Boolean, attribute: 'unicode-accidentals' },
    plainNames: { type: Boolean, attribute: 'plain-names' },
    displayKey: { type: String, attribute: 'display-key' },
    capo: { type: Number },
    capoKey: { type: String, attribute: 'capo-key' },
    /** The time signature of the song ("4/4"): a bar shows its own where it is not that of the bar before */
    meter: { type: String },
    /** Which chord of the lead sheet the nth of a bar is, where those can be pressed to change them */
    placeOf: { attribute: false },
    /** The annotations over its bars, by the bar's place among them, and whether a bar can be tapped for one */
    notes: { attribute: false },
    annotatable: { type: Boolean },
    columns: { state: true },
    scale: { state: true },
    cell: { state: true },
    needs: { state: true },
    pageSig: { state: true },
  }

  declare bars: PlacedBar[]
  declare displayAsNashville: boolean
  declare nashvilleMinor: NashvilleMinor
  declare unicodeAccidentals: boolean
  /** Notes named plainly (F, not E♯ in F♯ major): docs/TRANSPOSING.md */
  declare plainNames: boolean
  declare displayKey: string
  declare capo: number
  declare capoKey: string
  declare meter: string
  declare placeOf: ShownChords['inBar'] | null
  declare notes: Map<number, ShownAnnotation[]>
  declare annotatable: boolean
  declare columns: number
  declare scale: number
  /** The width of a cell, in pixels */
  declare cell: number
  /** What each bar needs to show its chords without touching, at full size, in pixels */
  declare needs: number[]
  /** Whether a bar anywhere on the page shows a time signature (the page's layout says) */
  declare pageSig: boolean

  private resize: ResizeObserver | null = null

  static override styles = [
    annotationStyles,
    chordPressStyles,
    css`
    :host {
      display: block;
      margin-bottom: 0.5rem;
    }

    /* One grid of all the bars, in order: a line ends where the next bar is put in the first column. A change of the bars to a
       line changes this style and nothing else, so no element is made again (a new chord is measured before it is drawn, and
       the page would never settle). A cell is as wide as a typical bar needs, and never less than about five chord heights; a bar
       that is too long for one takes two (or four), and its line is then two bars of two cells. */
    .grid {
      /* One unit for the lines and the room round the chords: 1px at the screen's chord size (1.2rem, 19.2px), and in step with the chords at any
         other (11pt on paper, 9.5pt in two columns), so that what a bar is drawn with is the same bar whatever size it is. A line was 22px wide, and a
         page of smaller chords had the dots of a repeat sign printed over the first chord. */
      --u: calc(var(--font-chords, 1.2rem) / 19.2);
      --bar-pad: calc(18.24 * var(--u));
      display: grid;
      /* Until the grid has been measured (a print's paper is measured before it is printed, and a grid is for a moment) it has no layout of its own: cells of
         eight chord heights, as wide as a bar gets, and as many to a line as there is room for. Not no width, which drew the chords of a grid that was
         never measured as a gap. The layout the page chooses (\`--bar-columns\`, \`--bar-cell\`) replaces this once it has measured. */
      grid-template-columns: repeat(
        var(--bar-columns, auto-fill),
        minmax(0, var(--bar-cell, calc(var(--font-chords, 1.2rem) * 8)))
      );
      justify-content: start;
      row-gap: 0.25rem;
    }

    .bar {
      grid-column: span var(--span, 1);
    }

    /* The annotations over a line of bars: a row across it, with the same cells, where each has the room as far as the next */
    .notes {
      grid-column: 1 / -1;
      display: grid;
      grid-template-columns: subgrid;
      font-size: var(--font-annotation);
      line-height: 1.05;
    }

    .notes > span {
      min-width: 0;
      padding-left: var(--bar-pad);
    }

    .notes > .own-row {
      grid-column-end: -1 !important;
    }

    .notes .annotation {
      white-space: normal;
      overflow-wrap: anywhere;
    }

    .bar[tabindex],
    .bar[tabindex] ~ .notes .annotation,
    :host([annotatable]) .annotation {
      cursor: pointer;
      -webkit-user-select: none;
      user-select: none;
    }

    .bar[tabindex]:hover {
      background: color-mix(in srgb, var(--annotation-private-color) 10%, transparent);
    }

    .bar[tabindex]:focus-visible {
      outline: 2px solid var(--focus-ring, #3498db);
    }

    .bar.row-start {
      grid-column: 1 / span var(--span, 1);
    }

    /* The padding is the same in every bar, and wide enough for a barline that is a double or a repeat sign, so a chord never touches one. */
    .bar {
      position: relative;
      display: grid;
      grid-template-columns: repeat(var(--units), minmax(0, 1fr));
      align-items: baseline;
      /* As tall as the chords are (1.6em of the page's text is 1.33 chord heights at the default size, as it was): on paper the chords are 11pt and
         the text round them is not, so a bar of the text's size was twice as tall as its chord, and its barlines with it */
      min-height: calc(var(--font-chords, 1.2rem) * 1.333);
      /* (above and below: as much as 0.15em of the page's text was at the default size, and a share of the chords' size on paper, where they are smaller) */
      padding: calc(var(--font-chords, 1.2rem) * 0.125) var(--bar-pad);
    }

    /* A time signature has a place of its own at the start of a bar: a gutter the same in every bar of a section that has one anywhere, so
       the chords start at the same place in all of them, whether or not a bar shows a signature. */
    .bar.opens-repeat .sig {
      left: var(--bar-pad);
    }

    .grid.with-sig .bar {
      padding-left: calc(var(--bar-pad) + 0.9em * var(--bar-scale, 1));
    }

    /* The signature is close to the barline: its own place at the start of the bar, after a repeat sign's dots where the bar opens one */
    .sig {
      position: absolute;
      left: 0.4em;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      font-size: calc(var(--font-chords, 1.2rem) * var(--bar-scale, 1) * 0.62);
      font-weight: 700;
      line-height: 0.95;
      color: var(--text-secondary, #7f8c8d);
    }

    /* A barline is drawn in a box of its own at the edge of a bar, and flush with it. Every line is at the RIGHT edge of the bar it closes
       (the line between two bars, and the double bar or the repeat sign that ends a line), so they all end at the same place whatever
       kind they are: the single line in the middle of a line and the double bar that ends the line below it are right-aligned to the
       same edge. Only the first bar of a line has a line at its left (what the line opens with), flush with that. All are the same grey. */
    .bl {
      --line: var(--text-secondary, #7f8c8d);
      position: absolute;
      top: 0;
      bottom: 0;
      width: calc(22 * var(--u));
      pointer-events: none;
      background-repeat: no-repeat;
      /* The lines are backgrounds, which a browser leaves out of a print unless it is told not to (and the Worker's PDF is made with backgrounds off) */
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .bl.left {
      left: 0;
    }

    .bl.right {
      right: 0;
    }

    .bl.left.single {
      background-image: linear-gradient(var(--line), var(--line));
      background-position: 0 0;
      background-size: calc(2 * var(--u)) 100%;
    }

    .bl.right.single {
      background-image: linear-gradient(var(--line), var(--line));
      background-position: calc(20 * var(--u)) 0;
      background-size: calc(2 * var(--u)) 100%;
    }

    /* A double bar: two thin lines close together, not two single bars */
    .bl.double {
      background-image: linear-gradient(var(--line), var(--line)),
        linear-gradient(var(--line), var(--line));
      background-position:
        calc(15 * var(--u)) 0,
        calc(20 * var(--u)) 0;
      background-size: calc(2 * var(--u)) 100%;
    }

    /* The final bar: a thin line and a thick one */
    .bl.final {
      background-image: linear-gradient(var(--line), var(--line)),
        linear-gradient(var(--line), var(--line));
      background-position:
        calc(12 * var(--u)) 0,
        calc(17 * var(--u)) 0;
      background-size:
        calc(2 * var(--u)) 100%,
        calc(5 * var(--u)) 100%;
    }

    /* A repeat sign: a thick line on the edge, a thin one, and two dots on the side of the bars that are repeated */
    .bl.repeat-start {
      background-image:
        linear-gradient(var(--line), var(--line)), linear-gradient(var(--line), var(--line)),
        radial-gradient(circle, var(--line) calc(1.7 * var(--u)), transparent calc(2 * var(--u))),
        radial-gradient(circle, var(--line) calc(1.7 * var(--u)), transparent calc(2 * var(--u)));
      background-position:
        0 0,
        calc(6 * var(--u)) 0,
        calc(11 * var(--u)) 36%,
        calc(11 * var(--u)) 64%;
      background-size:
        calc(4 * var(--u)) 100%,
        calc(2 * var(--u)) 100%,
        calc(4 * var(--u)) calc(4 * var(--u)),
        calc(4 * var(--u)) calc(4 * var(--u));
    }

    .bl.repeat-end {
      background-image:
        linear-gradient(var(--line), var(--line)), linear-gradient(var(--line), var(--line)),
        radial-gradient(circle, var(--line) calc(1.7 * var(--u)), transparent calc(2 * var(--u))),
        radial-gradient(circle, var(--line) calc(1.7 * var(--u)), transparent calc(2 * var(--u)));
      background-position:
        calc(18 * var(--u)) 0,
        calc(14 * var(--u)) 0,
        calc(7 * var(--u)) 36%,
        calc(7 * var(--u)) 64%;
      background-size:
        calc(4 * var(--u)) 100%,
        calc(2 * var(--u)) 100%,
        calc(4 * var(--u)) calc(4 * var(--u)),
        calc(4 * var(--u)) calc(4 * var(--u));
    }

    .chord,
    .carry {
      min-width: 0;
      white-space: nowrap;
      font-size: calc(var(--font-chords, 1.2rem) * var(--bar-scale, 1) * var(--bar-fit, 1));
      line-height: 1.1em;
    }

    .chord {
      color: var(--chord-tint-ink, var(--chord-color, #1d6a9c));
      font-weight: bold;
      font-family: var(--font-family-chords, 'Source Sans Pro', 'Segoe UI', sans-serif);
    }

    /* A long chord is squeezed across and not up, as iReal's narrow chords are: the same height as the others, and only as narrow as
       the bar makes it. */
    .chord chord-display {
      display: inline-block;
      transform: scaleX(var(--bar-squeeze, 1));
      transform-origin: 0 50%;
      background: var(--chord-tint-bg, transparent);
      border-radius: 0.2em;
      box-shadow: 0 0 0 0.15em var(--chord-tint-bg, transparent);
    }

    .chord.rest {
      color: var(--text-tertiary, #95a5a6);
      font-style: italic;
      font-weight: normal;
    }

    .chord.near {
      text-decoration: underline dotted;
      text-underline-offset: 0.2em;
    }

    .chord.inferred {
      font-style: italic;
      text-decoration: underline dashed;
      text-underline-offset: 0.2em;
      opacity: 0.75;
    }

    /* A slash starts where a chord on that beat would: the same space after the barline, so the slashes of a bar and the
       chord of the bar below it begin at the same place. */
    .carry {
      color: var(--text-tertiary, #95a5a6);
      text-align: left;
      font-weight: 700;
    }

    .chord sup.chord-extension {
      display: inline-block;
      font-size: calc(var(--font-chords, 1.2rem) * var(--bar-scale, 1) * var(--bar-fit, 1) * 0.75);
      line-height: 1;
      vertical-align: baseline;
      transform: translateY(-0.3em);
      margin-left: 0.05em;
    }
  `,
  ]

  constructor() {
    super()
    this.bars = []
    this.displayAsNashville = false
    this.nashvilleMinor = DEFAULT_NASHVILLE_MINOR
    this.unicodeAccidentals = false
    this.plainNames = false
    this.displayKey = ''
    this.capo = 0
    this.capoKey = ''
    this.meter = ''
    this.placeOf = null
    this.notes = new Map()
    this.annotatable = false
    this.columns = 4
    this.scale = 1
    this.cell = 0
    this.needs = []
    this.pageSig = false
  }

  setLayout(layout: BarLayout): void {
    if (
      layout.columns === this.columns &&
      layout.scale === this.scale &&
      layout.cell === this.cell &&
      Boolean(layout.sig) === this.pageSig
    )
      return
    this.pageSig = Boolean(layout.sig)
    this.columns = layout.columns
    this.scale = layout.scale
    this.cell = layout.cell
  }

  /** The grids of a print's paper are laid out together, on their own, at the width the paper prints at (`<setlist-print>`) */
  get group(): string {
    for (let node: Node | null = this; node; ) {
      const root: Node = node.getRootNode()
      node = root instanceof ShadowRoot ? root.host : null
      if (node instanceof HTMLElement && node.localName === 'setlist-print') return 'paper'
    }
    return ''
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // (measured on the next frame, not in the observer: a new layout changes the size it observes, in the same frame)
    this.resize = new ResizeObserver(() => requestAnimationFrame(() => void this.measure()))
    this.resize.observe(this)
  }

  override disconnectedCallback(): void {
    this.resize?.disconnect()
    forgetGrid(this)
    super.disconnectedCallback()
  }

  override updated(): void {
    void this.measure()
    // (how long an annotation is goes by its font)
    if (this.notes.size) void document.fonts?.ready.then(() => this.measure())
  }

  /** The chords are measured once they are drawn: a new `<chord-display>` has no width until it has rendered */
  private async measure(): Promise<void> {
    const drawn = [
      ...this.renderRoot.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>(
        'chord-display'
      ),
    ]
    await Promise.all(drawn.map(c => c.updateComplete))
    for (const row of this.renderRoot.querySelectorAll<HTMLElement>('.notes')) stackBarNotes(row)
    if (this.isConnected) this.report()
  }

  /**
   * Tell the page what each of this grid's bars needs, so it can choose how many go on a line and how wide they are. Each is
   * measured at full size, whatever size it is drawn at now (its scale is put to 1 for the measure and back at once, with no paint
   * between): a measure that depended on the size it chose could change that size, and so on without end.
   */
  private report(): void {
    const grid = this.renderRoot.querySelector<HTMLElement>('.grid')
    const page = grid?.style.getPropertyValue('--bar-scale') ?? ''
    grid?.style.setProperty('--bar-scale', '1')
    const needs: number[] = []
    let font = 0
    for (const bar of this.renderRoot.querySelectorAll<HTMLElement>('.bar')) {
      const fit = bar.style.getPropertyValue('--bar-fit')
      const squeeze = bar.style.getPropertyValue('--bar-squeeze')
      bar.style.setProperty('--bar-fit', '1')
      bar.style.setProperty('--bar-squeeze', '1')
      /* v8 ignore next 2 -- guards for a style that has not been read: the bar has both set when it is drawn */
      const units = Number(bar.style.getPropertyValue('--units')) || 1
      const pad = Number.parseFloat(getComputedStyle(bar).paddingLeft) || 0
      let need = 0
      for (const chord of bar.querySelectorAll<HTMLElement>('.chord')) {
        /* v8 ignore next 3 -- guards for a chord that has not been drawn: the bar has them all when it is measured */
        const span = Number(chord.dataset.span) || 1
        const text = chord.querySelector('chord-display')?.getBoundingClientRect().width ?? 0
        font = Number.parseFloat(getComputedStyle(chord).fontSize) || font
        const gap = 0.45 * font
        // (the space the chord is given is its share of the bar, so a bar must be as many times its width, and have its sides)
        need = Math.max(need, ((text + gap) * units) / span + 2 * pad)
      }
      // (and never less than the floor: a bar of one short chord is as wide as that, and the page counts it so)
      needs.push(Math.max(need, Math.round(font * 5)))
      if (fit) bar.style.setProperty('--bar-fit', fit)
      if (squeeze) bar.style.setProperty('--bar-squeeze', squeeze)
    }
    if (page) grid?.style.setProperty('--bar-scale', page)
    if (
      needs.length !== this.needs.length ||
      needs.some((n, i) => Math.ceil(n) !== Math.ceil(this.needs[i] ?? 0))
    )
      this.needs = needs
    reportSize(this, {
      needs,
      width: this.clientWidth,
      longest: this.bars.length,
      sig: this.showsSig(),
    })
  }

  /** The time signature a bar shows: where it is not that of the bar before, and for the first bar where it is not the song's */
  private sigText(bar: PlacedBar): string {
    const i = this.bars.indexOf(bar)
    const before = this.bars[i - 1]?.meter ?? (this.meter || '4/4')
    return bar.meter && bar.meter !== before ? bar.meter : ''
  }

  private showsSig(): boolean {
    return !!this.bars?.some(bar => this.sigText(bar))
  }

  override render() {
    if (!this.bars?.length) return nothing
    const layout: BarLayout = { columns: this.columns, scale: this.scale, cell: this.cell }
    const at = new Map(this.bars.map((bar, i) => [bar, i]))
    const need = (bar: PlacedBar) => this.needs[at.get(bar) as number] ?? 0
    // The section's bars take as many cells as the longest needs (one, or two): so its lines all have the same number of bars
    const span = this.cell ? Math.max(1, ...this.bars.map(bar => spanOf(need(bar), layout))) : 1
    // (where each bar is in its line: the first of the section, the first and the last of its line)
    const places = new Map<PlacedBar, Place>()
    /** The annotations over each line of bars, by its first bar */
    const over = new Map<PlacedBar, unknown>()
    barLines(this.bars, this.columns, span).forEach((line, r) => {
      over.set((line[0] as { bar: PlacedBar }).bar, this.renderNotes(line))
      line.forEach(({ bar, span: cells }, i) => {
        places.set(bar, {
          first: r === 0 && i === 0,
          rowStart: i === 0,
          lineEnd: i === line.length - 1,
          span: cells,
        })
      })
    })
    // (a time signature is shown where it is not that of the bar before; a section that shows one anywhere has the gutter for it in every bar)
    const sigOf = (bar: PlacedBar) => this.sigText(bar)
    return html`<div
      class=${classMap({ grid: true, 'with-sig': this.pageSig || this.showsSig() })}
      style="${this.cell ? `--bar-columns: ${this.columns}; --bar-cell: ${this.cell}px;` : ''} --bar-scale: ${this.scale}"
    >
      ${this.bars.map(
        bar =>
          html`${over.get(bar) ?? nothing}${this.renderBar(
            bar,
            places.get(bar) as Place,
            this.cell ? fitOf(need(bar), layout, span) : 1,
            this.cell ? squeezeOf(need(bar), layout, span) : 1,
            sigOf(bar)
          )}`
      )}
    </div>`
  }

  /** What the hover says of a chord that was placed by the lead sheet's chord, or by none: what the lead sheet had */
  private hover(chord: PlacedChord): string {
    if (chord.how === 'near') return `The lead sheet has ${chord.sheet ?? 'a similar chord'} here`
    if (chord.how === 'inferred')
      return 'The lead sheet has no chord here: placed beside the one before'
    return ''
  }

  /** A row of the annotations over the bars of a line, each at its bar and as wide as there is room for before the next: none where there are none */
  private renderNotes(line: { bar: PlacedBar; span: number }[]) {
    let cell = 0
    const starts = line.map(({ bar, span }) => {
      const at = cell
      cell += span
      return { bar, at, notes: this.notes.get(this.bars.indexOf(bar)) }
    })
    const noted = starts.filter(({ notes }) => notes)
    if (!noted.length) return nothing
    return html`<div class="notes">
      ${noted.map(
        ({ bar, at, notes }, i) =>
          html`<span
            data-bar=${bar.measure}
            style="grid-column: ${at + 1} / ${noted[i + 1] ? (noted[i + 1] as { at: number }).at + 1 : -1}"
          >${renderAnnotations(notes)}</span>`
      )}
    </div>`
  }

  private renderChord(text: string, place: ChordPlace | undefined) {
    const chord = html`<chord-display
        .chord=${text}
        .displayKey=${this.displayKey}
        .displayAsNashville=${this.displayAsNashville}
        .nashvilleMinor=${this.nashvilleMinor}
        .unicodeAccidentals=${this.unicodeAccidentals}
        .plainNames=${this.plainNames}
        .capo=${this.capo}
        .capoKey=${this.capoKey}
      ></chord-display>`
    if (!place) return chord
    const press = (event: Event) =>
      this.dispatchEvent(
        new ChordPressEvent(event.currentTarget as HTMLElement, place, {
          frame: {
            key: this.displayKey,
            capo: this.capo,
            nashville: this.displayAsNashville,
            nashvilleMinor: this.nashvilleMinor,
          },
        })
      )
    return html`<button
      type="button"
      class=${classMap({ 'chord-press': true, changed: place.changed })}
      title=${chordPressLabel()}
      @click=${press}
    >${chord}</button>`
  }

  private renderBar(
    bar: PlacedBar,
    { first, rowStart, lineEnd, span }: Place,
    fit: number,
    squeeze: number,
    sig: string
  ) {
    const units = Math.max(1, Math.round(bar.beats * PER_BEAT))
    const chords = [...bar.chords].sort((a, b) => a.beat - b.beat)
    const slashes = carriedBeats(chords, first, bar.beats)
    // (one that the sheet has not in this bar, such as the last one going on, is none of its chords)
    const own = chords.filter(chord => chord.sheet !== undefined)
    const chordCell = (chord: PlacedChord, from: number, to: number) => {
      const nth = own.indexOf(chord)
      return html`<span
      class=${classMap({ chord: true, [chord.how]: true, rest: NO_CHORD.test(chord.text) })}
      data-span=${to - from}
      style="grid-column: ${from + 1} / ${to + 1}; grid-row: 1"
      title=${this.hover(chord)}
      >${this.renderChord(chord.text, nth < 0 ? undefined : this.placeOf?.(bar.measure, nth))}</span>`
    }
    let body: unknown[]
    if (chords.length) {
      body = [
        ...slashes.map(
          beat =>
            html`<span class="carry" style="grid-column: ${beat * PER_BEAT + 1} / ${beat * PER_BEAT + 3}; grid-row: 1">/</span>`
        ),
        ...chords.map((chord, k) => {
          const from = Math.min(units - 1, Math.round(chord.beat * PER_BEAT))
          const next = chords[k + 1]
          let to = next
            ? Math.min(units, Math.max(from + 1, Math.round(next.beat * PER_BEAT)))
            : units
          // (a chord with slashes after it has the one beat of its own)
          if (slashes.includes(Math.floor(chord.beat) + 1) && next)
            to = Math.min(to, from + PER_BEAT)
          return chordCell(chord, from, to)
        }),
      ]
    } else {
      // (a bar with no chord of its own is the last chord going on, written again)
      const shows = emptyBarShows(this.bars, this.bars.indexOf(bar))
      body = shows
        ? [chordCell({ ...shows, beat: 0, how: 'exact', sheet: undefined }, 0, units)]
        : []
    }
    // A bar has the line at its right edge: the one between it and the next, or the one its line ends with; the first of a line also has
    // the line the line starts with, at its left
    const opening: BarLine = rowStart && bar.repeatStart ? 'repeat-start' : 'single'
    return html`<div
      class=${classMap({
        bar: true,
        'row-start': rowStart,
        'line-end': lineEnd,
        'opens-repeat': rowStart && bar.repeatStart,
      })}
      data-bar=${bar.measure}
      tabindex=${this.annotatable ? '0' : nothing}
      style="--units: ${units}; --span: ${span}; --bar-fit: ${fit}; --bar-squeeze: ${squeeze}"
    >
      ${rowStart ? html`<i class="bl left ${opening}"></i>` : nothing}${sig ? html`<span class="sig"><span>${sig.split('/')[0]}</span><span>${sig.split('/')[1]}</span></span>` : nothing}<i class="bl right ${lineEnd ? closing(bar) : 'single'}"></i>${body}
    </div>`
  }
}

customElements.define('bar-grid', BarGrid)

declare global {
  interface HTMLElementTagNameMap {
    'bar-grid': BarGrid
  }
}
