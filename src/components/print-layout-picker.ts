import { css, html, LitElement, svg } from 'lit'
import { DEFAULT_PRINT_LAYOUT, type PrintLayout } from '../js/setlist/print-plan.ts'
import { t } from '../js/text.ts'

/** The layout was chosen: `layout` is the page's orientation and the columns of a chart */
export class PrintLayoutChangeEvent extends Event {
  static readonly type = 'print-layout:change'
  readonly layout: PrintLayout
  constructor(layout: PrintLayout) {
    super(PrintLayoutChangeEvent.type, { bubbles: true, composed: true })
    this.layout = layout
  }
}

/** The four layouts there are, in the order they are shown */
const LAYOUTS: PrintLayout[] = [
  { landscape: false, columns: 1 },
  { landscape: false, columns: 2 },
  { landscape: true, columns: 1 },
  { landscape: true, columns: 2 },
]

/**
 * A page drawn small: its shape (tall or wide) and the lines of a chart in one column or two, under a title, in the
 * outline style of the app's icons. What a person sees is how the printout will be, as the browser's own print window
 * draws the orientation it offers.
 */
function pagePreview({ landscape, columns }: PrintLayout) {
  // (one 40 x 40 square, so that the two shapes sit on the same baseline in a row)
  const page = landscape
    ? { x: 3, y: 9, width: 34, height: 22 }
    : { x: 10, y: 3, width: 20, height: 34 }
  const left = page.x + 5
  const right = page.x + page.width - 5
  const title = page.y + 5.5
  const rows = landscape
    ? [title + 5, title + 9, title + 13]
    : [title + 5, title + 9, title + 13, title + 17, title + 21]
  const middle = (left + right) / 2
  const lines = rows.flatMap(y =>
    columns === 1
      ? [svg`<line x1=${left} x2=${right} y1=${y} y2=${y} />`]
      : [
          svg`<line x1=${left} x2=${middle - 1} y1=${y} y2=${y} />`,
          svg`<line x1=${middle + 1} x2=${right} y1=${y} y2=${y} />`,
        ]
  )
  return svg`<svg viewBox="0 0 40 40" aria-hidden="true">
    <rect x=${page.x} y=${page.y} width=${page.width} height=${page.height} rx="2.5" />
    <line class="title" x1=${left + 2} x2=${right - 2} y1=${title} y2=${title} />
    ${lines}
  </svg>`
}

/** What a layout is called, for people who cannot see the picture, and as the caption under the pictures */
export function layoutName({ landscape, columns }: PrintLayout): string {
  return t(landscape ? 'print-layout-landscape' : 'print-layout-portrait', { columns })
}

/**
 * The page layout of a printed setlist (docs/PRINTING.md): portrait or landscape, in one column or two, as four small
 * pictures to choose from. Fluid: four in a row where there is room, and wrapping where there is not.
 *
 * @property {PrintLayout} layout - The one chosen
 * @fires PrintLayoutChangeEvent
 */
export class PrintLayoutPicker extends LitElement {
  static override properties = {
    layout: { attribute: false },
  }

  declare layout: PrintLayout

  static override styles = css`
    :host {
      display: block;
      min-width: 0;
    }
    /* The heading, and what the chosen one is called, on one row (a name wraps under it where they do not fit) */
    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 0 0.75rem;
      margin-bottom: 0.25rem;
      font-size: var(--font-ui-small);
    }
    #label {
      font-weight: 600;
    }
    /* The four pictures, in a row in the middle of the dialog, as large as there is room for (up to 5rem each): they shrink
       together on a narrow screen, and are let out into the dialog's side padding, which is more than a phone has room for */
    .cards {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 5rem));
      justify-content: center;
      gap: 0.5rem;
      margin-inline: -1rem;
    }
    label.card {
      position: relative;
      display: block;
      border: 1px solid var(--tint-border);
      border-radius: 6px;
      padding: 0.2rem;
      cursor: pointer;
      color: var(--text-secondary, inherit);
    }
    label.card:has(input:checked) {
      border-color: var(--color-primary, #2477ad);
      background: var(--tint);
      color: var(--color-primary, #2477ad);
      box-shadow: inset 0 0 0 1px var(--color-primary, #2477ad);
    }
    label.card:has(input:focus-visible) {
      outline: 2px solid var(--focus-ring, #3498db);
      outline-offset: 2px;
    }
    /* (the radio is there for the keyboard and for a screen reader: the picture is what is pressed) */
    input {
      position: absolute;
      opacity: 0;
      inset: 0;
      margin: 0;
      cursor: pointer;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    svg line:not(.title) {
      stroke-width: 1.2;
      opacity: 0.7;
    }
    .caption {
      opacity: 0.8;
    }
    /* (smaller pictures on a short screen: the dialog is as brief as it can be there) */
    @media (max-height: 700px) {
      .cards {
        grid-template-columns: repeat(4, minmax(0, 3rem));
        gap: 0.4rem;
        margin-inline: 0;
      }
    }
  `

  constructor() {
    super()
    this.layout = DEFAULT_PRINT_LAYOUT
  }

  _choose(layout: PrintLayout) {
    this.dispatchEvent(new PrintLayoutChangeEvent(layout))
  }

  override render() {
    return html`
      <div class="head">
        <span id="label">${t('print-layout-heading')}</span>
        <span class="caption">${layoutName(this.layout)}</span>
      </div>
      <div class="cards" role="radiogroup" aria-labelledby="label">
          ${LAYOUTS.map(
            layout => html`<label class="card" title=${layoutName(layout)}>
              <input
                type="radio"
                name="print-layout"
                aria-label=${layoutName(layout)}
                .checked=${layout.landscape === this.layout.landscape && layout.columns === this.layout.columns}
                @change=${() => this._choose(layout)}
              />
              ${pagePreview(layout)}
            </label>`
          )}
      </div>
    `
  }
}
customElements.define('print-layout-picker', PrintLayoutPicker)

declare global {
  interface HTMLElementTagNameMap {
    'print-layout-picker': PrintLayoutPicker
  }
}
