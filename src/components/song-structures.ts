import { css, html, LitElement, nothing } from 'lit'
import { openDefaultSpace } from '../js/all-spaces.ts'
import type { ChordlessDB } from '../js/db.ts'
import type { FormDocument, StructureName } from '../js/song-form-document.ts'
import {
  chosenStructure,
  type ShownStructure,
  type SongStructures as Structures,
  songStructures,
  summaryOf,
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
import { buttonStyles } from './shared-styles.ts'
import type { StructureEditorSaveEvent } from './structure-editor.ts'
import './structure-columns.ts'
import './structure-editor.ts'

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
    editable: { type: Boolean },
    _structures: { state: true },
    _may: { state: true },
    _editing: { state: true },
    _busy: { state: true },
  }

  declare uuid: string
  declare db: ChordlessDB | null
  /** In the library: the structures can be changed there (by one who may change songs), and not from a setlist */
  declare editable: boolean
  declare _structures: Structures | null
  declare _may: boolean
  /** The structure being edited, or none */
  declare _editing: StructureName | null
  declare _busy: boolean

  constructor() {
    super()
    this.uuid = ''
    this.db = null
    this.editable = false
    this._structures = null
    this._may = false
    this._editing = null
    this._busy = false
  }

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
        margin-top: 1rem;
      }
      summary {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 0.75rem;
        padding: 0.4rem 0;
        list-style: none;
        cursor: pointer;
      }
      summary::-webkit-details-marker {
        display: none;
      }
      .heading::before {
        content: '▸';
        display: inline-block;
        width: 1em;
        transition: transform 0.15s;
      }
      details[open] .heading::before {
        transform: rotate(90deg);
      }
      summary:focus-visible {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: 2px;
      }
      .heading {
        font-weight: 600;
      }
      .line {
        flex: 1 1 12rem;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      details[open] .line {
        display: none;
      }
      .intro {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      /* (one a line, the width of the column, so each column's lines up with the others') */
      .actions {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        margin-top: 0.5rem;
      }
      .actions .btn {
        padding: 0.4rem 0.9rem;
        font-size: var(--font-ui-small);
      }
      /* (the default's place, where the others have Make default) */
      .actions .is-default:disabled {
        opacity: 1;
        background: none;
        border: 1px solid var(--border-color);
        color: var(--text-secondary);
        cursor: default;
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('uuid') || changed.has('db') || changed.has('editable')) void this._load()
  }

  async _database(): Promise<ChordlessDB> {
    return this.db ?? (await openDefaultSpace())
  }

  async _load(): Promise<void> {
    this._editing = null
    const db = await this._database()
    const song = this.uuid ? await db.getSong(this.uuid) : undefined
    this._may = this.editable && mayChangeSong((await getSpaceById(db.spaceId))?.team?.role ?? null)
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

  _save(steps: string[]): Promise<void> {
    return this._change(form => withEdited(form, steps, { at: new Date().toISOString() }))
  }

  /** What can be done with a structure: under its sections, or an editor in their place */
  _renderSlotted(structure: ShownStructure, structures: Structures) {
    const may = this._may && !this._editing
    return html`
      ${
        this._editing === structure.name
          ? html`<structure-editor
              slot="panel-${structure.name}"
              .runs=${structure.runs}
              .sections=${structures.sections}
              .busy=${this._busy}
              @structure-editor:save=${(event: StructureEditorSaveEvent) => this._save(event.steps)}
              @structure-editor:cancel=${() => {
                this._editing = null
              }}
            ></structure-editor>`
          : nothing
      }
      ${
        may
          ? html`<div class="actions" slot="actions-${structure.name}" data-actions=${structure.name}>
            ${
              structure.isDefault
                ? html`<button class="btn is-default" disabled aria-pressed="true">${t('structure-default')}</button>`
                : html`<button class="btn use" ?disabled=${this._busy} @click=${() => this._use(structure.name)}>${t('structure-use')}</button>`
            }
            <button class="btn edit" ?disabled=${this._busy} @click=${() => {
              this._editing = structure.name
            }}>${t('structure-edit')}</button>
            ${
              structure.name === 'edited'
                ? html`<button class="btn danger remove" ?disabled=${this._busy} @click=${() => this._remove()}>${t('structure-remove')}</button>`
                : nothing
            }
          </div>`
          : nothing
      }
    `
  }

  override render() {
    const structures = this._structures
    if (!structures) return nothing
    const shown = structures.structures
    // (the summary line is the default's: the first where there is none)
    const fallback = chosenStructure(shown, null) as ShownStructure
    return html`
      <details>
        <summary>
          <span class="heading">${t('structures-heading')}</span>
          <span class="line">${summaryOf(fallback.runs)}</span>
        </summary>
        <div class="intro">${t('structures-intro')}</div>
        <structure-columns .structures=${shown} .editing=${this._editing}>
          ${shown.map(structure => this._renderSlotted(structure, structures))}
        </structure-columns>
      </details>
    `
  }
}

customElements.define('song-structures', SongStructures)

declare global {
  interface HTMLElementTagNameMap {
    'song-structures': SongStructures
  }
}
