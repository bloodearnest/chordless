import { css, html, LitElement, nothing } from 'lit'
import type { Doubt, StructureName } from '../js/chart/song-form-document.ts'
import type { ShownStructure } from '../js/chart/song-structures.ts'
import { t } from '../js/text.ts'

/** Each structure's heading: the messages are named here, so that the catalogue can be checked against the code */
const NAME_TEXT: Record<StructureName, Parameters<typeof t>[0]> = {
  sheet: 'structure-name-sheet',
  chart: 'structure-name-chart',
  edited: 'structure-name-edited',
}

const WHY_TEXT: Record<Doubt, Parameters<typeof t>[0]> = {
  'ending-mark': 'structure-why-ending-mark',
  'missing-section': 'structure-why-missing-section',
}

/**
 * A song's structures (docs/RECONCILE.md, "Structures") side by side, a column each: the SongSelect lead sheet's, the one
 * suggested from its chart and an edited one, those the song offers, the default marked, each its sections one a line (a section sung again straight after itself
 * once, with its times), whether the sheet's has the chart's names, and why it may be wrong. They wrap where they do not fit. What can be done with each is the owner's:
 * the library's screen and the setlist's dialog put its buttons in the slot "actions-<name>", and an editor in place of its sections
 * in "panel-<name>". While one is being edited (`editing`), it alone is shown, the width of them all.
 *
 * Usage:
 *   <structure-columns .structures=${shown} .editing=${name}><button slot="actions-sheet">…</button></structure-columns>
 *
 * @slot panel-<name> - In place of a structure's sections (an editor)
 * @slot actions-<name> - Under them
 */
export class StructureColumns extends LitElement {
  static override properties = {
    structures: { attribute: false },
    editing: { attribute: false },
  }

  declare structures: ShownStructure[]
  /** The structure being edited, shown alone; or none */
  declare editing: StructureName | null

  constructor() {
    super()
    this.structures = []
    this.editing = null
  }

  static override styles = css`
    :host {
      display: block;
    }
    .columns {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 6rem), 1fr));
      gap: 0.75rem;
    }
    /* (each column's heading, sections and buttons in rows the columns share, so their sections start level whatever the
       headings' wrapping) */
    .structure {
      display: grid;
      grid-row: span 3;
      grid-template-rows: subgrid;
      row-gap: 0;
      min-width: 0;
    }
    slot {
      display: block;
      min-width: 0;
    }
    h4 {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      align-content: flex-end;
      gap: 0.2rem 0.4rem;
      margin: 0 0 0.3rem;
      padding-bottom: 0.3rem;
      border-bottom: 1px solid var(--border-color);
      font-size: var(--font-ui-small);
      overflow-wrap: break-word;
    }
    .default {
      padding: 0 0.4rem;
      border-radius: 1em;
      background: var(--tint);
      color: var(--text-secondary);
      font-weight: normal;
    }
    ol {
      list-style: none;
      margin: 0 0 0.4rem;
      padding: 0;
    }
    li {
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
      padding: 0.1rem 0;
    }
    .name {
      min-width: 0;
      overflow-wrap: break-word;
    }
    .times,
    .why {
      color: var(--text-secondary);
      font-size: var(--font-ui-small);
    }
    .times {
      font-variant-numeric: tabular-nums;
    }

  `

  override render() {
    const shown = this.editing
      ? this.structures.filter(structure => structure.name === this.editing)
      : this.structures
    if (!shown.length) return nothing
    return html`
      <div class="columns">
        ${shown.map(
          structure => html`<section class="structure" data-structure=${structure.name}>
            <h4>
              ${t(NAME_TEXT[structure.name])}
              ${structure.isDefault ? html`<span class="default">${t('structure-default')}</span>` : nothing}
            </h4>
            <slot name="panel-${structure.name}">
              <ol class="steps">
                ${structure.runs.map(
                  ({ section, times }) => html`<li>
                    <span class="name">${section.name}</span>
                    ${times > 1 ? html`<span class="times">${t('structure-times', { times })}</span>` : nothing}
                  </li>`
                )}
              </ol>
              ${structure.chartNames ? html`<div class="why">${t('structure-names-from-chart')}</div>` : nothing}
              ${structure.why.map(why => html`<div class="why">${t(WHY_TEXT[why])}</div>`)}
            </slot>
            <slot name="actions-${structure.name}"></slot>
          </section>`
        )}
      </div>
    `
  }
}

customElements.define('structure-columns', StructureColumns)

declare global {
  interface HTMLElementTagNameMap {
    'structure-columns': StructureColumns
  }
}
