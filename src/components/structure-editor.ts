import { css, html, LitElement, nothing } from 'lit'
import { type Run, type StructureSection, stepsOf, tidyRuns } from '../js/chart/song-structures.ts'
import { t } from '../js/text.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** The structure was saved: its steps, the ids of its sections in the order sung, a section for each time it is sung */
export class StructureEditorSaveEvent extends Event {
  static readonly type = 'structure-editor:save'
  readonly steps: string[]
  constructor(steps: string[]) {
    super(StructureEditorSaveEvent.type, { bubbles: true, composed: true })
    this.steps = steps
  }
}

/** The structure was changed, and is not saved: its steps now (none, if every section was taken out) */
export class StructureEditorChangeEvent extends Event {
  static readonly type = 'structure-editor:change'
  readonly steps: string[]
  constructor(steps: string[]) {
    super(StructureEditorChangeEvent.type, { bubbles: true, composed: true })
    this.steps = steps
  }
}

/** Editing was given up: nothing changed */
export class StructureEditorCancelEvent extends Event {
  static readonly type = 'structure-editor:cancel'
  constructor() {
    super(StructureEditorCancelEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * Editing a song's structure (docs/RECONCILE.md, "Structures"): its sections one a line, in the order sung, each with how many
 * times in a row (a − ×N + stepper), moved up or down or taken out, and sections added from the song's. A section moved or added
 * next to another of it is joined into one. Used for a song's structures in the library and for its structure in a setlist.
 *
 * Usage:
 *   <structure-editor .runs=${runs} .sections=${sections} .busy=${saving}
 *     @structure-editor:save=${...} @structure-editor:cancel=${...}></structure-editor>
 *
 * @fires StructureEditorSaveEvent - Save was pressed (never with no section)
 * @fires StructureEditorCancelEvent - Cancel was pressed
 * @fires StructureEditorChangeEvent - at each change (for one that is `bare`, with no Save or Cancel)
 */
export class StructureEditor extends LitElement {
  static override properties = {
    runs: { attribute: false },
    sections: { attribute: false },
    busy: { type: Boolean },
    bare: { type: Boolean },
    saveLabel: { attribute: 'save-label' },
    _runs: { state: true },
  }

  /** The structure to start from */
  declare runs: Run[]
  /** The song's sections, which can be added */
  declare sections: StructureSection[]
  /** Saving: Save waits */
  declare busy: boolean
  /** With no Save or Cancel: whoever shows it goes by each change */
  declare bare: boolean
  /** What the Save button says, where it is to say what it saves to */
  declare saveLabel: string
  /** The structure as it is now */
  declare _runs: Run[]

  constructor() {
    super()
    this.runs = []
    this.sections = []
    this.busy = false
    this.bare = false
    this.saveLabel = ''
    this._runs = []
  }

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }
      ol {
        list-style: none;
        margin: 0.4rem 0;
        padding: 0;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.25rem;
        min-height: 1.75rem;
        padding: 0.1rem 0;
        border-bottom: 1px solid var(--tint-border);
      }
      li:last-child {
        border-bottom: none;
      }
      .name {
        flex: 1 1 7rem;
        min-width: 0;
        overflow-wrap: break-word;
      }
      .controls {
        display: flex;
        flex: none;
        align-items: center;
        margin-left: auto;
      }
      .icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 1.75rem;
        height: 1.75rem;
        padding: 0;
        border: none;
        border-radius: 0.4rem;
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .icon:hover:not(:disabled) {
        background: var(--tint);
      }
      .icon:disabled {
        opacity: 0.3;
        cursor: default;
      }
      .icon:focus-visible {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: -2px;
      }
      .icon.take-out {
        color: var(--text-secondary);
      }
      .stepper {
        display: inline-flex;
        align-items: center;
        margin-right: 0.25rem;
        border-radius: 1em;
        background: var(--tint-subtle, var(--tint));
      }
      .times {
        min-width: 1.75rem;
        text-align: center;
        color: var(--text-secondary);
        font-size: var(--font-ui-small);
        font-variant-numeric: tabular-nums;
      }
      .why {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      label {
        display: block;
        margin-top: 0.4rem;
        font-size: var(--font-ui-small);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-top: 0.5rem;
      }
      .actions .btn {
        padding: 0.4rem 0.9rem;
        font-size: var(--font-ui-small);
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('runs')) this._runs = this.runs
  }

  /** The structure with these runs, a section next to another of it joined into one */
  _edit(runs: Run[]): void {
    this._runs = tidyRuns(runs)
    this.dispatchEvent(new StructureEditorChangeEvent(stepsOf(this._runs)))
  }

  /** Move a run by `by` places */
  _move(index: number, by: number): void {
    const runs = [...this._runs]
    const [run] = runs.splice(index, 1)
    runs.splice(index + by, 0, run as Run)
    this._edit(runs)
  }

  /** Sing a run's section `by` times more (or fewer), once at least */
  _times(index: number, by: number): void {
    this._edit(
      this._runs.map((run, at) =>
        at === index ? { ...run, times: Math.max(1, run.times + by) } : run
      )
    )
  }

  _takeOut(index: number): void {
    this._edit(this._runs.filter((_, at) => at !== index))
  }

  _add(event: Event): void {
    const select = event.target as HTMLSelectElement
    const section = this.sections.find(each => each.id === select.value)
    if (section) this._edit([...this._runs, { section, times: 1 }])
    select.value = ''
  }

  override render() {
    const runs = this._runs
    return html`
      <ol>
        ${runs.map(
          ({ section: { name: section }, times }, index) => html`<li>
            <span class="name">${section}</span>
            <span class="controls">
              <span class="stepper">
                <button class="icon fewer" ?disabled=${times === 1} aria-label=${t('structure-fewer', { section })} @click=${() => this._times(index, -1)}>−</button>
                <span class="times" aria-label=${t('structure-times-label', { section, times })}>${t('structure-times', { times })}</span>
                <button class="icon more" aria-label=${t('structure-more', { section })} @click=${() => this._times(index, 1)}>+</button>
              </span>
              <button class="icon up" ?disabled=${index === 0} aria-label=${t('structure-move-up', { section })} @click=${() => this._move(index, -1)}>↑</button>
              <button class="icon down" ?disabled=${index === runs.length - 1} aria-label=${t('structure-move-down', { section })} @click=${() => this._move(index, 1)}>↓</button>
              <button class="icon take-out" aria-label=${t('structure-take-out', { section })} @click=${() => this._takeOut(index)}>✕</button>
            </span>
          </li>`
        )}
      </ol>
      ${runs.length ? nothing : html`<div class="why">${t('structure-needs-a-section')}</div>`}
      <label>
        ${t('structure-add')}
        <select class="field add" @change=${(event: Event) => this._add(event)}>
          <option value="">${t('structure-add-choose')}</option>
          ${this.sections.map(section => html`<option value=${section.id}>${section.name}</option>`)}
        </select>
      </label>
      ${
        this.bare
          ? nothing
          : html`<div class="actions">
        <button class="btn primary save" ?disabled=${this.busy || !runs.length} @click=${() => this.dispatchEvent(new StructureEditorSaveEvent(stepsOf(runs)))}>${this.saveLabel || t('structure-save')}</button>
        <button class="btn cancel" @click=${() => this.dispatchEvent(new StructureEditorCancelEvent())}>${t('action-cancel')}</button>
      </div>`
      }
    `
  }
}

customElements.define('structure-editor', StructureEditor)

declare global {
  interface HTMLElementTagNameMap {
    'structure-editor': StructureEditor
  }
}
