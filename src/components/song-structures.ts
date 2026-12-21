import { css, html, LitElement, nothing } from 'lit'
import { openDefaultSpace } from '../js/all-spaces.ts'
import type { ChordlessDB } from '../js/db.ts'
import type { Doubt, FormDocument, StructureName } from '../js/song-form-document.ts'
import {
  type ShownStructure,
  type SongStructures as Structures,
  songStructures,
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
 * sheet, from its chart, and one a person edited, and which a setlist copies when the song is added to it. Someone who may change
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
  /** The structure being edited, and its steps as they are now (the sections' ids), or none */
  declare _editing: { from: StructureName; steps: string[] } | null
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
      .note,
      .why,
      .default {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .structure {
        padding: 0.6rem 0;
        border-bottom: 1px solid var(--border-color);
      }
      .title {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 0.75rem;
      }
      .steps {
        display: flex;
        flex-wrap: wrap;
        gap: 0.3rem;
        list-style: none;
        margin: 0.4rem 0 0;
        padding: 0;
      }
      .steps li {
        padding: 0.1rem 0.5rem;
        border: 1px solid var(--border-color);
        border-radius: 1em;
        font-size: var(--font-ui-small);
        overflow-wrap: anywhere;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin-top: 0.4rem;
      }
      .editor ol {
        margin: 0.4rem 0;
        padding-left: 1.25rem;
      }
      .editor li {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        padding: 0.1rem 0;
      }
      .editor .name {
        flex: 1;
        min-width: 0;
        overflow-wrap: break-word;
      }
      .editor li .btn {
        flex: none;
        min-width: 2rem;
        padding: 0.3rem 0.4rem;
        line-height: 1;
      }
      .editor label {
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

  _save(): Promise<void> {
    const steps = this._editing?.steps ?? []
    return this._change(form => withEdited(form, steps, { at: new Date().toISOString() }))
  }

  /** Move a step of the one being edited by `by` places */
  _move(editing: { from: StructureName; steps: string[] }, index: number, by: number): void {
    const steps = [...editing.steps]
    const [step] = steps.splice(index, 1)
    steps.splice(index + by, 0, step as string)
    this._editing = { ...editing, steps }
  }

  _takeOut(editing: { from: StructureName; steps: string[] }, index: number): void {
    this._editing = { ...editing, steps: editing.steps.filter((_, at) => at !== index) }
  }

  _add(editing: { from: StructureName; steps: string[] }, event: Event): void {
    const select = event.target as HTMLSelectElement
    if (select.value) this._editing = { ...editing, steps: [...editing.steps, select.value] }
    select.value = ''
  }

  _renderStructure(structure: ShownStructure, structures: Structures) {
    const may = this._may && !this._editing
    const editing = this._editing?.from === structure.name ? this._editing : null
    return html`
      <div class="structure" data-structure=${structure.name}>
        <div class="title">
          <h4>${t(NAME_TEXT[structure.name])}</h4>
          ${structure.isDefault ? html`<span class="default">${t('structure-default')}</span>` : nothing}
        </div>
        ${
          editing
            ? this._renderEditor(editing, structures)
            : html`<ol class="steps">
              ${structure.steps.map(step => html`<li>${step.name}</li>`)}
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
                this._editing = {
                  from: structure.name,
                  steps: structure.steps.map(step => step.id),
                }
              }}>${t('structure-edit')}</button>
              ${
                structure.name === 'edited'
                  ? html`<button class="btn danger remove" ?disabled=${this._busy} @click=${() => this._remove()}>${t('structure-remove')}</button>`
                  : nothing
              }
            </div>`
            : nothing
        }
      </div>
    `
  }

  _renderEditor(editing: { from: StructureName; steps: string[] }, structures: Structures) {
    const { steps } = editing
    const nameOf = new Map(structures.sections.map(section => [section.id, section.name]))
    return html`
      <div class="editor">
        <div class="note">${t('structure-editor-heading')}</div>
        <ol>
          ${steps.map((id, index) => {
            const section = nameOf.get(id) ?? id
            return html`<li>
              <span class="name">${section}</span>
              <button class="btn up" ?disabled=${index === 0} aria-label=${t('structure-move-up', { section })} @click=${() => this._move(editing, index, -1)}>↑</button>
              <button class="btn down" ?disabled=${index === steps.length - 1} aria-label=${t('structure-move-down', { section })} @click=${() => this._move(editing, index, 1)}>↓</button>
              <button class="btn take-out" aria-label=${t('structure-take-out', { section })} @click=${() => this._takeOut(editing, index)}>✕</button>
            </li>`
          })}
        </ol>
        ${steps.length ? nothing : html`<div class="why">${t('structure-needs-a-section')}</div>`}
        <label>
          ${t('structure-add')}
          <select class="field add" @change=${(event: Event) => this._add(editing, event)}>
            <option value="">${t('structure-add-choose')}</option>
            ${structures.sections.map(section => html`<option value=${section.id}>${section.name}</option>`)}
          </select>
        </label>
        <div class="actions">
          <button class="btn primary save" ?disabled=${this._busy || !steps.length} @click=${() => this._save()}>${t('structure-save')}</button>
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
      ${structures.structures.map(structure => this._renderStructure(structure, structures))}
    `
  }
}

customElements.define('song-structures', SongStructures)

declare global {
  interface HTMLElementTagNameMap {
    'song-structures': SongStructures
  }
}
