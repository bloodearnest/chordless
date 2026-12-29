import { css, html, LitElement, nothing } from 'lit'
import type { FormDocument, StructureName } from '../js/chart/song-form-document.ts'
import {
  chosenStructure,
  type ShownStructure,
  type SongStructures as Structures,
  songStructures,
  summaryOf,
  withDefault,
  withEdited,
  withoutEdited,
  withStructuresOf,
} from '../js/chart/song-structures.ts'
import type { ChordlessDB } from '../js/db.ts'
import { churchChanged } from '../js/library/library-change.ts'
import { changeSongForm } from '../js/library/song-change.ts'
import { openDefaultSpace } from '../js/spaces/all-spaces.ts'
import { getSpaceById } from '../js/spaces/space.ts'
import { mayChangeSong } from '../js/spaces/team-roles.ts'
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
 * the song (a writer or above) chooses that one, edits one (the edited one is then used), or removes the edited one. It says first that
 * this changes the song in the library, and for whom, and each change can be undone while the song's details are open. The change is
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
    _church: { state: true },
    _before: { state: true },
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
  /** The church whose library the song is in; '' for the person's own */
  declare _church: string
  /** The form as it was before the last change made here, to go back to; none once that is done, or another song is shown */
  declare _before: FormDocument | null

  constructor() {
    super()
    this.uuid = ''
    this.db = null
    this.editable = false
    this._structures = null
    this._may = false
    this._editing = null
    this._busy = false
    this._church = ''
    this._before = null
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
      .library {
        margin: 0.5rem 0;
        padding: 0.5rem 0.75rem;
        border-left: 4px solid var(--color-warning, #f39c12);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-warning, #f39c12) 12%, transparent);
        font-size: var(--font-ui-small);
        overflow-wrap: anywhere;
      }
      .changed {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.25rem 0.75rem;
        font-size: var(--font-ui-small);
      }
      .changed .btn {
        padding: 0.4rem 0.9rem;
        font-size: var(--font-ui-small);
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
    if (changed.has('uuid') || changed.has('db') || changed.has('editable')) {
      this._before = null
      void this._load()
    }
  }

  async _database(): Promise<ChordlessDB> {
    return this.db ?? (await openDefaultSpace())
  }

  async _load(): Promise<void> {
    this._editing = null
    const db = await this._database()
    const song = this.uuid ? await db.getSong(this.uuid) : undefined
    const space = await getSpaceById(db.spaceId)
    this._church = churchChanged(space)
    this._may = this.editable && mayChangeSong(space?.team?.role ?? null)
    this._structures = songStructures(song?.form)
  }

  /** Change the song's form in the library, and show it as it is now, with the way back (`undoing`: this is it) */
  async _change(change: (form: FormDocument) => FormDocument, undoing = false): Promise<void> {
    this._busy = true
    let before: FormDocument | null = null
    try {
      await changeSongForm(
        this.uuid,
        form => {
          before = form
          return change(form)
        },
        await this._database()
      )
    } catch (error) {
      console.error('[SongStructures] Could not save the structure:', error)
      toast(t('toast-structure-save-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this._change(change, undoing) },
      })
      return
    } finally {
      this._busy = false
    }
    this._before = undoing ? null : before
    await this._load()
  }

  _undo(before: FormDocument): Promise<void> {
    return this._change(form => withStructuresOf(form, before), true)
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
  _renderSlotted(structure: ShownStructure) {
    const may = this._may && !this._editing
    return html`
      ${
        this._editing === structure.name
          ? html`<structure-editor
              slot="panel-${structure.name}"
              .runs=${structure.runs}
              .sections=${structure.parts}
              .busy=${this._busy}
              save-label=${t('structure-save-library')}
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
        ${
          this._may
            ? html`<p class="library">${
                this._church
                  ? t('structures-library-church', { church: this._church })
                  : t('structures-library-own')
              }</p>`
            : nothing
        }
        <div class="changed" role="status">${
          this._before && !this._editing
            ? html`${t('structure-changed')}
                <button class="btn undo" ?disabled=${this._busy} @click=${() => this._undo(this._before as FormDocument)}>${t('action-undo')}</button>`
            : nothing
        }</div>
        <structure-columns .structures=${shown} .editing=${this._editing}>
          ${shown.map(structure => this._renderSlotted(structure))}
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
