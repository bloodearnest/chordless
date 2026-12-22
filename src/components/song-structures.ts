import { css, html, LitElement, nothing } from 'lit'
import { openDefaultSpace } from '../js/all-spaces.ts'
import type { ChordlessDB } from '../js/db.ts'
import type { Doubt, FormDocument, StructureName } from '../js/song-form-document.ts'
import {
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
import './structure-editor.ts'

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
    _tab: { state: true },
    _busy: { state: true },
  }

  declare uuid: string
  declare db: ChordlessDB | null
  declare _structures: Structures | null
  declare _may: boolean
  /** The structure being edited, or none */
  declare _editing: StructureName | null
  /** The structure whose tab is chosen: the default where none is, or it is gone */
  declare _tab: StructureName | null
  declare _busy: boolean

  constructor() {
    super()
    this.uuid = ''
    this.db = null
    this._structures = null
    this._may = false
    this._editing = null
    this._tab = null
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
      .intro,
      .why,
      .default {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 0.25rem;
        margin-top: 0.6rem;
        border-bottom: 1px solid var(--border-color);
      }
      .tab {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: baseline;
        max-width: 100%;
        text-align: left;
        gap: 0.4rem;
        padding: 0.4rem 0.75rem;
        border: none;
        border-bottom: 2px solid transparent;
        background: none;
        color: var(--text-secondary);
        font: inherit;
        font-size: var(--font-ui-small);
        cursor: pointer;
      }
      .tab[aria-selected='true'] {
        border-bottom-color: var(--button-bg, #2477ad);
        color: inherit;
        font-weight: 600;
      }
      .tab:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .tab:focus-visible {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: -2px;
      }
      .default {
        padding: 0 0.4rem;
        border-radius: 1em;
        background: var(--tint);
        font-weight: normal;
      }
      .structure {
        min-width: 0;
        padding-top: 0.4rem;
      }
      ol {
        list-style: none;
        margin: 0.2rem 0 0.4rem;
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
      .times {
        color: var(--text-secondary);
        font-size: var(--font-ui-small);
        font-variant-numeric: tabular-nums;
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
    this._tab = null
    return this._change(withoutEdited)
  }

  _save(steps: string[]): Promise<void> {
    // (the edited one, which is then the default, is shown)
    this._tab = 'edited'
    return this._change(form => withEdited(form, steps, { at: new Date().toISOString() }))
  }

  _renderStructure(structure: ShownStructure, structures: Structures) {
    const may = this._may && !this._editing
    const editing = this._editing === structure.name
    return html`
      <section class="structure" role="tabpanel" data-structure=${structure.name}>
        ${
          editing
            ? html`<structure-editor
                .runs=${structure.runs}
                .sections=${structures.sections}
                .busy=${this._busy}
                @structure-editor:save=${(event: StructureEditorSaveEvent) => this._save(event.steps)}
                @structure-editor:cancel=${() => {
                  this._editing = null
                }}
              ></structure-editor>`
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
      </section>
    `
  }

  override render() {
    const structures = this._structures
    if (!structures) return nothing
    const shown = structures.structures
    const fallback = shown.find(structure => structure.isDefault) ?? (shown[0] as ShownStructure)
    const selected = shown.find(structure => structure.name === this._tab) ?? fallback
    return html`
      <details>
        <summary>
          <span class="heading">${t('structures-heading')}</span>
          <span class="line">${summaryOf(fallback.runs)}</span>
        </summary>
        <div class="intro">${t('structures-intro')}</div>
        <div class="tabs" role="tablist">
          ${shown.map(
            structure => html`<button
              class="tab"
              role="tab"
              data-tab=${structure.name}
              aria-selected=${structure === selected ? 'true' : 'false'}
              ?disabled=${Boolean(this._editing) && structure !== selected}
              @click=${() => {
                this._tab = structure.name
              }}
            >
              ${t(NAME_TEXT[structure.name])}
              ${structure.isDefault ? html`<span class="default">${t('structure-default')}</span>` : nothing}
            </button>`
          )}
        </div>
        ${this._renderStructure(selected, structures)}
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
