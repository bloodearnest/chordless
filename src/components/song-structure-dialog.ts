import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { copyOfStructure, editedStructure, type SetlistStructure } from '../js/setlist-structure.ts'
import type { StructureName } from '../js/song-form-document.ts'
import { runsFor, type SongStructures, songStructures, summaryOf } from '../js/song-structures.ts'
import { t } from '../js/text.ts'
import type { AppModal, ModalCloseEvent } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'
import type { StructureEditorSaveEvent } from './structure-editor.ts'
import './structure-editor.ts'

/** Each structure's name: the messages are named here, so that the catalogue can be checked against the code */
const NAME_TEXT: Record<StructureName, Parameters<typeof t>[0]> = {
  sheet: 'structure-name-sheet',
  chart: 'structure-name-chart',
  edited: 'structure-name-edited',
}

/** What the dialog is given: a song of a setlist */
export interface StructuredSong {
  title: string
  /** The song's form in the library: its sections and structures */
  form?: Record<string, unknown> | null
  /** Its structure in this setlist, if a leader set one */
  structure?: SetlistStructure
}

/**
 * A song's structure in a setlist (docs/RECONCILE.md, "Structures"), set by a leader: the order its sections are sung in, here only.
 * With none, the leader starts from one of the song's structures in the library (its default first); with one, they edit it, start
 * again from the library, or remove it (the song is sung as its chart is written). It changes nothing in the library.
 *
 * Usage:
 *   <song-structure-dialog id="song-structure-dialog"></song-structure-dialog>
 *   const chosen = await dialog.choose(song) // the structure, null to remove it, undefined for no change
 */
export class SongStructureDialog extends LitElement {
  static override properties = {
    _song: { state: true },
    _structures: { state: true },
    _editing: { state: true },
  }

  declare _song: StructuredSong | null
  declare _structures: SongStructures | null
  /** The structure being edited (a copy, or the setlist's), or none: choosing where to start */
  declare _editing: SetlistStructure | null

  _modal: Ref<AppModal> = createRef()
  /** Settles the open choose(): the structure, null to remove it, undefined for no change */
  #settle: ((chosen: SetlistStructure | null | undefined) => void) | null = null
  #chosen: SetlistStructure | null | undefined = undefined

  constructor() {
    super()
    this._song = null
    this._structures = null
    this._editing = null
  }

  static override styles = [
    buttonStyles,
    css`
      .intro,
      .note,
      .default {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }
      .starts {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
        gap: 0.75rem;
        margin-top: 0.6rem;
      }
      .start {
        min-width: 0;
        padding: 0.6rem 0.75rem;
        border: 1px solid var(--border-color);
        border-radius: 0.5em;
      }
      .title {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 0 0.75rem;
      }
      h3 {
        margin: 0;
        font-size: var(--font-ui);
      }
      .default {
        padding: 0 0.5rem;
        border-radius: 1em;
        background: var(--tint);
      }
      .summary {
        margin: 0.3rem 0;
        overflow-wrap: anywhere;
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
      structure-editor {
        margin-top: 0.4rem;
      }
    `,
  ]

  /** Open the dialog for a song; settles when it closes */
  async choose(song: StructuredSong): Promise<SetlistStructure | null | undefined> {
    this.#settle?.(undefined)
    this._song = song
    this._structures = songStructures(song.form)
    this._editing = song.structure ?? null
    this.#chosen = undefined
    const chosen = new Promise<SetlistStructure | null | undefined>(resolve => {
      this.#settle = resolve
    })
    await this.updateComplete
    this._modal.value?.show()
    return chosen
  }

  /** The dialog closed, however it was closed */
  _closed(): void {
    const settle = this.#settle
    this.#settle = null
    settle?.(this.#chosen)
  }

  /** Close with this as the song's structure (null: none) */
  _done(chosen: SetlistStructure | null): void {
    this.#chosen = chosen
    this._modal.value?.close()
  }

  /** Start from one of the song's structures (one it has: the buttons are its structures) */
  _start(name: StructureName): void {
    this._editing = copyOfStructure(this._song?.form, name) as SetlistStructure
  }

  _renderStarts(structures: SongStructures) {
    return html`
      <div class="intro">${t('song-structure-intro')}</div>
      <div class="starts">
        ${structures.structures.map(
          structure => html`<section class="start" data-structure=${structure.name}>
            <div class="title">
              <h3>${t(NAME_TEXT[structure.name])}</h3>
              ${structure.isDefault ? html`<span class="default">${t('structure-default')}</span>` : nothing}
            </div>
            <div class="summary">${summaryOf(structure.runs)}</div>
            <div class="actions">
              <button class="btn ${structure.isDefault ? 'primary' : ''} start-from" @click=${() => this._start(structure.name)}>${t('song-structure-start')}</button>
            </div>
          </section>`
        )}
      </div>
    `
  }

  _renderEditor(editing: SetlistStructure, structures: SongStructures) {
    const had = this._song?.structure
    return html`
      <structure-editor
        .runs=${runsFor(editing.steps, this._song?.form)}
        .sections=${structures.sections}
        @structure-editor:save=${(event: StructureEditorSaveEvent) => this._done(editedStructure(editing, event.steps))}
        @structure-editor:cancel=${() => this._modal.value?.close()}
      ></structure-editor>
      <div class="actions">
        <button class="btn again" @click=${() => {
          this._editing = null
        }}>${t('song-structure-again')}</button>
        ${
          had
            ? html`<button class="btn danger remove" @click=${() => this._done(null)}>${t('song-structure-remove')}</button>`
            : nothing
        }
      </div>
      ${had ? html`<div class="note">${t('song-structure-removed-note')}</div>` : nothing}
    `
  }

  override render() {
    const structures = this._structures
    return html`
      <app-modal
        ${ref(this._modal)}
        heading=${this._song ? t('song-structure-heading', { title: this._song.title }) : t('song-structure')}
        @app-modal:close=${(event: ModalCloseEvent) => {
          if (event.target === this._modal.value) this._closed()
        }}
      >
        ${
          structures
            ? this._editing
              ? this._renderEditor(this._editing, structures)
              : this._renderStarts(structures)
            : nothing
        }
      </app-modal>
    `
  }
}

customElements.define('song-structure-dialog', SongStructureDialog)

declare global {
  interface HTMLElementTagNameMap {
    'song-structure-dialog': SongStructureDialog
  }
}
