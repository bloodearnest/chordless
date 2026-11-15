import { css, html, LitElement, nothing } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import {
  type BarLayout,
  barRows,
  type Columned,
  forgetGrid,
  reportSize,
} from '../js/bar-columns.ts'
import {
  carriedBeats,
  emptyBarShows,
  type Placed,
  type PlacedBar,
  type PlacedChord,
} from '../js/section-bars.ts'
import './chord-display.ts'

/** No chord: a bar of rest, drawn as one and not as a chord */
const NO_CHORD = /^\(?N\.?C\.?\)?$/i

/** Each beat is two columns, so a chord can sit on an off beat */
const PER_BEAT = 2

/** What a chord's place says, for a person looking at how well the chart and the lead sheet agree */
const HOW: Record<Placed, string> = {
  exact: '',
  near: 'The lead sheet has a similar chord here',
  inferred: 'The lead sheet has no chord here: placed beside the one before',
}

/**
 * A section as bars, the way a jazz chart is written (docs/JAZZ_CHARTS.md): equal-width bars, a bar's chords
 * where they fall in it, a bar with no chord of its own the one before going on. The chords are the chart's; the bars are
 * the lead sheet's. How many bars go on a line is the page's, so the barlines of one section are over those of the
 * next (`bar-columns.ts`).
 */
export class BarGrid extends LitElement implements Columned {
  static override properties = {
    bars: { attribute: false },
    displayAsNashville: { type: Boolean, attribute: 'display-as-nashville' },
    unicodeAccidentals: { type: Boolean, attribute: 'unicode-accidentals' },
    displayKey: { type: String, attribute: 'display-key' },
    capo: { type: Number },
    capoKey: { type: String, attribute: 'capo-key' },
    columns: { state: true },
    scale: { state: true },
    minBar: { state: true },
  }

  declare bars: PlacedBar[]
  declare displayAsNashville: boolean
  declare unicodeAccidentals: boolean
  declare displayKey: string
  declare capo: number
  declare capoKey: string
  declare columns: number
  declare scale: number
  declare minBar: number

  private resize: ResizeObserver | null = null

  static override styles = css`
    :host {
      display: block;
      margin-bottom: 0.5rem;
    }

    .grid {
      display: flex;
      flex-direction: column;
      row-gap: 0.25rem;
    }

    /* A bar is not longer than about nine chord-heights, or the barlines are too far apart to read as a line of bars: on a wide
       screen the bars stay that long, and the line is not as wide as the page. Never narrower than the widest bar needs. */
    .row {
      display: grid;
      grid-template-columns: repeat(var(--bar-columns, 4), minmax(0, var(--bar-max)));
      justify-content: start;
    }

    .row.endings .bar {
      padding-top: 1.1em;
    }

    .bar {
      position: relative;
      display: grid;
      grid-template-columns: repeat(var(--units), minmax(0, 1fr));
      align-items: baseline;
      min-height: 1.6em;
      padding: 0.15em 0.1em 0.15em 0.35em;
      border-left: 2px solid var(--text-secondary, #7f8c8d);
    }

    .bar.line-end,
    .bar.last {
      border-right: 2px solid var(--text-secondary, #7f8c8d);
    }

    .bar.double-end {
      border-right: 6px double var(--text-secondary, #7f8c8d);
    }

    .bar.repeat-start {
      border-left: 6px double var(--chord-color, #1d6a9c);
    }

    .bar.repeat-end {
      border-right: 6px double var(--chord-color, #1d6a9c);
    }

    /* A first or second time bar: a bracket over the bars it covers, with its number at the left */
    .bar.has-ending::before {
      content: '';
      position: absolute;
      top: 0.15em;
      left: 0;
      right: 0;
      border-top: 2px solid var(--text-secondary, #7f8c8d);
    }

    .ending {
      position: absolute;
      top: 0.2em;
      left: 0.4em;
      font-size: calc(var(--font-chords) * var(--bar-scale, 1) * 0.6);
      line-height: 1;
      color: var(--text-secondary, #7f8c8d);
    }

    .chord,
    .carry {
      min-width: 0;
      white-space: nowrap;
      font-size: calc(var(--font-chords) * var(--bar-scale, 1));
      line-height: 1.1em;
    }

    .chord {
      color: var(--chord-tint-ink, var(--chord-color, #1d6a9c));
      font-weight: bold;
      font-family: var(--font-family-chords, 'Source Sans Pro', 'Segoe UI', sans-serif);
    }

    .chord chord-display {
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

    .carry {
      color: var(--text-tertiary, #95a5a6);
      text-align: center;
    }

    .whole {
      grid-column: 1 / -1;
      color: var(--text-tertiary, #95a5a6);
      text-align: center;
      font-size: calc(var(--font-chords) * var(--bar-scale, 1));
    }

    .chord sup.chord-extension {
      display: inline-block;
      font-size: calc(var(--font-chords) * var(--bar-scale, 1) * 0.75);
      line-height: 1;
      vertical-align: baseline;
      transform: translateY(-0.3em);
      margin-left: 0.05em;
    }
  `

  constructor() {
    super()
    this.bars = []
    this.displayAsNashville = false
    this.unicodeAccidentals = false
    this.displayKey = ''
    this.capo = 0
    this.capoKey = ''
    this.columns = 4
    this.scale = 1
    this.minBar = 0
  }

  setLayout(layout: BarLayout): void {
    const minBar = layout.minBar ?? 0
    if (layout.columns === this.columns && layout.scale === this.scale && minBar === this.minBar)
      return
    this.columns = layout.columns
    this.scale = layout.scale
    this.minBar = minBar
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.resize = new ResizeObserver(() => this.report())
    this.resize.observe(this)
  }

  override disconnectedCallback(): void {
    this.resize?.disconnect()
    forgetGrid(this)
    super.disconnectedCallback()
  }

  override updated(): void {
    this.report()
  }

  /**
   * Tell the page how wide this grid's widest bar needs to be, so it can choose how many go on a line and how small the
   * chords may be. Measured at full size, whatever size they are drawn at now (the scale is put back at once, with no
   * paint between): a measure that depended on the current size could change the size it measures, and so on without end.
   */
  private report(): void {
    const grid = this.renderRoot.querySelector<HTMLElement>('.grid')
    const drawn = grid?.style.getPropertyValue('--bar-scale') ?? ''
    grid?.style.setProperty('--bar-scale', '1')
    let minBar = 0
    for (const bar of this.renderRoot.querySelectorAll<HTMLElement>('.bar')) {
      const units = Number(bar.style.getPropertyValue('--units')) || 1
      for (const chord of bar.querySelectorAll<HTMLElement>('.chord')) {
        const span = Number(chord.dataset.span) || 1
        const text = chord.querySelector('chord-display')?.getBoundingClientRect().width ?? 0
        // (the space the chord is given is its share of the bar, so a bar must be as many times its width)
        minBar = Math.max(minBar, ((text + 8) * units) / span)
      }
    }
    if (drawn) grid?.style.setProperty('--bar-scale', drawn)
    reportSize(this, { minBar: minBar + 12, width: this.clientWidth, longest: this.bars.length })
  }

  override render() {
    if (!this.bars?.length) return nothing
    const rows = barRows(this.bars, this.columns)
    return html`<div class="grid" style="--bar-columns: ${this.columns}; --bar-scale: ${this.scale}; --bar-max: max(${Math.ceil(this.minBar * this.scale)}px, calc(var(--font-chords, 1.2rem) * ${this.scale} * 9))">
      ${rows.map(
        (
          row,
          r
        ) => html`<div class=${classMap({ row: true, endings: row.some(bar => bar.ending) })}>
          ${row.map((bar, i) => this.renderBar(bar, r === 0 && i === 0, row[i - 1], i === row.length - 1))}
        </div>`
      )}
    </div>`
  }

  private renderBar(
    bar: PlacedBar,
    first: boolean,
    before: PlacedBar | undefined,
    lineEnd: boolean
  ) {
    const units = Math.max(1, Math.round(bar.beats * PER_BEAT))
    const classes = classMap({
      bar: true,
      'line-end': lineEnd,
      'has-ending': !!bar.ending,
      'repeat-start': bar.repeatStart,
      'repeat-end': bar.barline === 'repeat-end',
      'double-end': bar.barline === 'double' || bar.barline === 'final',
    })
    const chords = [...bar.chords].sort((a, b) => a.beat - b.beat)
    const slashes = carriedBeats(chords, first)
    const chordCell = (chord: PlacedChord, from: number, to: number) => html`<span
      class=${classMap({ chord: true, [chord.how]: true, rest: NO_CHORD.test(chord.text) })}
      data-span=${to - from}
      style="grid-column: ${from + 1} / ${to + 1}"
      title=${HOW[chord.how]}
      ><chord-display
        .chord=${chord.text}
        .displayKey=${this.displayKey}
        .displayAsNashville=${this.displayAsNashville}
        .unicodeAccidentals=${this.unicodeAccidentals}
        .capo=${this.capo}
        .capoKey=${this.capoKey}
      ></chord-display
    ></span>`
    let body: unknown[]
    if (chords.length) {
      body = [
        ...slashes.map(
          beat =>
            html`<span class="carry" style="grid-column: ${beat * PER_BEAT + 1} / ${beat * PER_BEAT + 3}">/</span>`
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
      // (the chord of the last bar goes on: after one chord, the repeat sign; after several, the last of them)
      const shows = emptyBarShows(this.bars, this.bars.indexOf(bar))
      body =
        shows === 'repeat'
          ? [html`<span class="whole" aria-label="Same as the bar before">%</span>`]
          : shows
            ? [chordCell({ ...shows, beat: 0, how: 'exact' }, 0, units)]
            : []
    }
    return html`<div class=${classes} style="--units: ${units}">
      ${bar.ending && bar.ending !== before?.ending ? html`<span class="ending">${bar.ending}.</span>` : nothing}${body}
    </div>`
  }
}

customElements.define('bar-grid', BarGrid)

declare global {
  interface HTMLElementTagNameMap {
    'bar-grid': BarGrid
  }
}
