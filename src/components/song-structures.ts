import { css, html, LitElement, nothing } from 'lit'
import { openDefaultSpace } from '../js/all-spaces.ts'
import type { ChordlessDB } from '../js/db.ts'
import type { Doubt, FormDocument, StructureName } from '../js/song-form-document.ts'
import {
  type Run,
  type ShownStructure,
  type StructureSection,
  type SongStructures as Structures,
  songStructures,
  stepsOf,
  tidyRuns,
  withDefault,
  withEdited,
  withoutEdited,
} from '../js/song-structures.ts'
import { changeSongForm } from '../js/song-utils.ts'
import { getSpaceById } from '../js/space.ts'
import { mayChangeSong } from '../js/team-roles.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** A structure being edited: which it was, and its steps as they are now */
interface Editing {
  from: StructureName
  runs: Run[]
}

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
 * A song's structures in its info dialog (docs/RECONCILE.md, "Structures"): the orders its sections are sung in, from its lead
 * sheet, from its chart, and one a person edited, and which is the default, the one a leader starts from when they set the song's structure in a setlist. Someone who may change
 * the song (a writer or above) chooses that one, edits one (the edited one is then used), or removes the edited one. The change is
 * kept on this device and sent by the library's sync, as any change to a song. Shows nothing for a song with no form.
 *
 * Usage:
 *   <song-structures .uuid=${song.uuid} .db=${db}></song-structures>
 */
export class SongStructures extends LitElement {
  static override properties = {
    uuid: { attribute: false },
    db: { attribute: false },
    _structures: { state: true },
    _may: { state: true },
    _editing: { state: true },
    _busy: { state: true },
  }

  declare uuid: string
  declare db: ChordlessDB | null
  declare _structures: Structures | null
  declare _may: boolean
  /** The structure being edited, and its steps as they are now, or none */
  declare _editing: Editing | null
  declare _busy: boolean

  constructor() {
    super()
    this.uuid = ''
    this.db = null
    this._structures = null
    this._may = false
    this._editing = null
    this._busy = false
  }

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
        margin-top: 1rem;
      }
      h3 {
        margin: 0 0 0.25rem;
        font-size: var(--font-ui);
      }
      h4 {
        margin: 0;
        font-size: var(--font-ui);
      }
      .intro,
      .why,
      .default {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .structures {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
        gap: 0.75rem;
        margin-top: 0.6rem;
      }
      .structure {
        min-width: 0;
        padding: 0.6rem 0.75rem;
        border: 1px solid var(--border-color);
        border-radius: 0.5em;
      }
      .structure.editing {
        grid-column: 1 / -1;
      }
      .title {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 0 0.75rem;
      }
      .default {
        padding: 0 0.5rem;
        border-radius: 1em;
        background: var(--tint);
      }
      ol {
        list-style: none;
        margin: 0.4rem 0;
        padding: 0;
      }
      li {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        min-height: 1.75rem;
        border-bottom: 1px solid var(--tint-border);
      }
      li:last-child {
        border-bottom: none;
      }
      .name {
        flex: 1;
        min-width: 0;
        overflow-wrap: break-word;
      }
      .times {
        color: var(--text-secondary);
        font-size: var(--font-ui-small);
        font-variant-numeric: tabular-nums;
      }
      .editor li {
        flex-wrap: wrap;
        padding: 0.1rem 0;
      }
      .editor .name {
        flex: 1 1 7rem;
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
      .stepper .times {
        min-width: 1.75rem;
        text-align: center;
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
      label {
        display: block;
        margin-top: 0.4rem;
        font-size: var(--font-ui-small);
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('uuid') || changed.has('db')) void this._load()
  }

  async _database(): Promise<ChordlessDB> {
    return this.db ?? (await openDefaultSpace())
  }

  async _load(): Promise<void> {
    this._editing = null
    const db = await this._database()
    const song = this.uuid ? await db.getSong(this.uuid) : undefined
    this._may = mayChangeSong((await getSpaceById(db.spaceId))?.team?.role ?? null)
    this._structures = songStructures(song?.form)
  }

  /** Change the song's form, and show it as it is now */
  async _change(change: (form: FormDocument) => FormDocument): Promise<void> {
    this._busy = true
    try {
      await changeSongForm(this.uuid, change, await this._database())
    } catch (error) {
      console.error('[SongStructures] Could not save the structure:', error)
      toast(t('toast-structure-save-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this._change(change) },
      })
      return
    } finally {
      this._busy = false
    }
    await this._load()
  }

  _use(name: StructureName): Promise<void> {
    return this._change(form => withDefault(form, name))
  }

  _remove(): Promise<void> {
    return this._change(withoutEdited)
  }

  _save(editing: Editing): Promise<void> {
    const steps = stepsOf(editing.runs)
    return this._change(form => withEdited(form, steps, { at: new Date().toISOString() }))
  }

  /** The one being edited with these runs, a section next to another of it joined into one */
  _edit(editing: Editing, runs: Run[]): void {
    this._editing = { ...editing, runs: tidyRuns(runs) }
  }

  /** Move a run of the one being edited by `by` places */
  _move(editing: Editing, index: number, by: number): void {
    const runs = [...editing.runs]
    const [run] = runs.splice(index, 1)
    runs.splice(index + by, 0, run as Run)
    this._edit(editing, runs)
  }

  /** Sing a run's section `by` times more (or fewer), once at least */
  _times(editing: Editing, index: number, by: number): void {
    this._edit(
      editing,
      editing.runs.map((run, at) =>
        at === index ? { ...run, times: Math.max(1, run.times + by) } : run
      )
    )
  }

  _takeOut(editing: Editing, index: number): void {
    this._edit(
      editing,
      editing.runs.filter((_, at) => at !== index)
    )
  }

  _add(editing: Editing, sections: StructureSection[], event: Event): void {
    const select = event.target as HTMLSelectElement
    const section = sections.find(each => each.id === select.value)
    if (section) this._edit(editing, [...editing.runs, { section, times: 1 }])
    select.value = ''
  }

  _renderStructure(structure: ShownStructure, structures: Structures) {
    const may = this._may && !this._editing
    const editing = this._editing?.from === structure.name ? this._editing : null
    return html`
      <section class="structure ${editing ? 'editing' : ''}" data-structure=${structure.name}>
        <div class="title">
          <h4>${t(NAME_TEXT[structure.name])}</h4>
          ${structure.isDefault ? html`<span class="default">${t('structure-default')}</span>` : nothing}
        </div>
        ${
          editing
            ? this._renderEditor(editing, structures)
            : html`<ol class="steps">
              ${structure.runs.map(
                ({ section, times }) => html`<li>
                  <span class="name">${section.name}</span>
                  ${times > 1 ? html`<span class="times">${t('structure-times', { times })}</span>` : nothing}
                </li>`
              )}
            </ol>`
        }
        ${structure.why.map(why => html`<div class="why">${t(WHY_TEXT[why])}</div>`)}
        ${
          may
            ? html`<div class="actions">
              ${
                structure.isDefault
                  ? nothing
                  : html`<button class="btn use" ?disabled=${this._busy} @click=${() => this._use(structure.name)}>${t('structure-use')}</button>`
              }
              <button class="btn edit" ?disabled=${this._busy} @click=${() => {
                this._editing = { from: structure.name, runs: structure.runs }
              }}>${t('structure-edit')}</button>
              ${
                structure.name === 'edited'
                  ? html`<button class="btn danger remove" ?disabled=${this._busy} @click=${() => this._remove()}>${t('structure-remove')}</button>`
                  : nothing
              }
            </div>`
            : nothing
        }
      </section>
    `
  }

  _renderEditor(editing: Editing, structures: Structures) {
    const { runs } = editing
    return html`
      <div class="editor">
        <ol>
          ${runs.map(
            ({ section: { name: section }, times }, index) => html`<li>
              <span class="name">${section}</span>
              <span class="controls">
                <span class="stepper">
                  <button class="icon fewer" ?disabled=${times === 1} aria-label=${t('structure-fewer', { section })} @click=${() => this._times(editing, index, -1)}>−</button>
                  <span class="times" aria-label=${t('structure-times-label', { section, times })}>${t('structure-times', { times })}</span>
                  <button class="icon more" aria-label=${t('structure-more', { section })} @click=${() => this._times(editing, index, 1)}>+</button>
                </span>
                <button class="icon up" ?disabled=${index === 0} aria-label=${t('structure-move-up', { section })} @click=${() => this._move(editing, index, -1)}>↑</button>
                <button class="icon down" ?disabled=${index === runs.length - 1} aria-label=${t('structure-move-down', { section })} @click=${() => this._move(editing, index, 1)}>↓</button>
                <button class="icon take-out" aria-label=${t('structure-take-out', { section })} @click=${() => this._takeOut(editing, index)}>✕</button>
              </span>
            </li>`
          )}
        </ol>
        ${runs.length ? nothing : html`<div class="why">${t('structure-needs-a-section')}</div>`}
        <label>
          ${t('structure-add')}
          <select class="field add" @change=${(event: Event) => this._add(editing, structures.sections, event)}>
            <option value="">${t('structure-add-choose')}</option>
            ${structures.sections.map(section => html`<option value=${section.id}>${section.name}</option>`)}
          </select>
        </label>
        <div class="actions">
          <button class="btn primary save" ?disabled=${this._busy || !runs.length} @click=${() => this._save(editing)}>${t('structure-save')}</button>
          <button class="btn cancel" @click=${() => {
            this._editing = null
          }}>${t('action-cancel')}</button>
        </div>
      </div>
    `
  }

  override render() {
    const structures = this._structures
    if (!structures) return nothing
    return html`
      <h3>${t('structures-heading')}</h3>
      <div class="intro">${t('structures-intro')}</div>
      <div class="structures">
        ${structures.structures.map(structure => this._renderStructure(structure, structures))}
      </div>
    `
  }
}

customElements.define('song-structures', SongStructures)

declare global {
  interface HTMLElementTagNameMap {
    'song-structures': SongStructures
  }
}
