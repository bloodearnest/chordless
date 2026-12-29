import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { namesOf, SECTION_NAMES } from '../js/chart/mark-sections.ts'
import { t } from '../js/text.ts'
import { fieldStyles } from './shared-styles.ts'

/** What the parts of the chart are called now: a name for each, null for one that is more of the one above. Null until all are said */
export class NameSectionsChangeEvent extends Event {
  static readonly type = 'name-sections:change'
  readonly names: (string | null)[] | null
  constructor(names: (string | null)[] | null) {
    super(NameSectionsChangeEvent.type, { bubbles: true, composed: true })
    this.names = names
  }
}

/** The choice for a part that goes on the section above it */
const MORE = '+'

/**
 * Saying what each part of a chart is, for one that names no section (docs/IMPORT_WIZARD.md, "A chart with no sections"). Nothing is chosen to
 * begin with: which part is the chorus is not in the chart, and a guess would be taken for something it says.
 *
 * Usage:
 *   <name-sections .stanzas=${[['Amazing grace', 'How sweet the sound']]} @name-sections:change=${…}></name-sections>
 */
export class NameSections extends LitElement {
  static override properties = {
    stanzas: { attribute: false },
    _chosen: { state: true },
  }

  /** The lines of each part */
  declare stanzas: string[][]
  /** What was chosen for each: a name, `MORE`, or nothing yet */
  declare _chosen: string[]

  static override styles = [
    fieldStyles,
    css`
      :host {
        display: block;
      }

      ol {
        margin: 0;
        padding: 0;
        list-style: none;
      }

      li {
        margin-bottom: 0.75rem;
        padding: 0.7rem 0.8rem;
        border: 1px solid var(--border-color);
        border-radius: 6px;
        overflow-wrap: anywhere;
      }

      p {
        margin: 0.5rem 0 0;
        white-space: pre-line;
      }
    `,
  ]

  constructor() {
    super()
    this.stanzas = []
    this._chosen = []
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('stanzas')) this._chosen = this.stanzas.map(() => '')
  }

  #choose(at: number, value: string): void {
    this._chosen = this._chosen.with(at, value)
    const kinds = this._chosen.map(chosen => (chosen === MORE ? null : chosen))
    const names = kinds.includes('') ? null : namesOf(kinds, this.stanzas)
    this.dispatchEvent(new NameSectionsChangeEvent(names))
  }

  override render() {
    return html`<ol>
      ${this.stanzas.map(
        (lines, at) => html`<li>
          <select
            class="field"
            aria-label=${t('check-sections-part', { n: at + 1 })}
            .value=${this._chosen[at] as string}
            @change=${(event: Event) => this.#choose(at, (event.target as HTMLSelectElement).value)}
          >
            <option value="" disabled selected>${t('check-sections-choose')}</option>
            ${at > 0 ? html`<option value=${MORE}>${t('check-sections-same')}</option>` : nothing}
            ${SECTION_NAMES.map(name => html`<option value=${name}>${name}</option>`)}
          </select>
          <p>${lines.join('\n')}</p>
        </li>`
      )}
    </ol>`
  }
}
customElements.define('name-sections', NameSections)

declare global {
  interface HTMLElementTagNameMap {
    'name-sections': NameSections
  }
}
