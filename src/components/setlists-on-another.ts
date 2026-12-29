import { css, html, LitElement, nothing } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import type { SongRecord } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import {
  type OnAnother,
  type PlaysAnother,
  playInstead,
  playingAnother,
  setlistsOnAnother,
} from '../js/library/setlist-versions.ts'
import { givenName } from '../js/library/variant-name.ts'
import { openDefaultSpace } from '../js/spaces/all-spaces.ts'
import { getSpaceById } from '../js/spaces/space.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { formatSetlistDate } from '../js/utils/date-utils.ts'
import { errorMessage } from '../js/utils/errors.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/**
 * The setlists to come that play another version of a song than its default (one that was deleted, or was the default before), to be moved to
 * it, or to any other the person chooses: those that are ticked, all at once, with an undo beside what was done. Nothing where there are none.
 *
 * Usage:
 *   <setlists-on-another .songId=${song.id} .db=${db} .versions=${versions}></setlists-on-another>
 */
export class SetlistsOnAnother extends LitElement {
  static override properties = {
    songId: { attribute: false },
    db: { attribute: false },
    versions: { attribute: false },
    _found: { state: true },
    _to: { state: true },
    _ticks: { state: true },
    _moved: { state: true },
  }

  declare songId: string
  /** The library: the default space's where none is given */
  declare db: ChordlessDB | null
  /** The song's versions, as the page has them: the setlists are looked for again when they change */
  declare versions: SongRecord[]
  declare _found: OnAnother | null
  /** The uuid of the version the person chose for them: null for the one suggested */
  declare _to: string | null
  /** The setlists the person ticked or unticked, by id. The others are ticked, but for those that play the song's default */
  declare _ticks: ReadonlyMap<string, boolean>
  /**
   * What was just done, and what undoes it. It is said here and not in a toast: the list is mostly in a dialog, and a toast behind one cannot be
   * pressed
   */
  declare _moved: { count: number; version: string; undo: () => Promise<void> } | null

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }

      .found,
      .moved {
        --edge: var(--color-warning, #f39c12);
        margin: 1rem 0;
        padding: 0.75rem 1rem;
        border-left: 4px solid var(--edge);
        border-radius: 4px;
        background: color-mix(in srgb, var(--edge) 12%, transparent);
        font-size: var(--font-ui-small);
        overflow-wrap: anywhere;
      }

      .moved {
        --edge: var(--color-success, #27ae60);
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem 1rem;
        align-items: center;
        justify-content: space-between;
      }

      h4 {
        margin: 0 0 0.25rem;
        font-size: inherit;
      }

      ul {
        margin: 0 0 0.5rem;
        padding: 0;
        list-style: none;
      }

      li label {
        display: flex;
        gap: 0.5rem;
        align-items: baseline;
        padding: 0.35rem 0;
      }

      li label span {
        min-width: 0;
      }

      .which {
        display: block;
        margin: 0.5rem 0 0.25rem;
      }

      .quiet {
        display: block;
        margin: 0 0 0.5rem;
        color: var(--text-secondary);
      }

      .btn {
        padding: 0.5rem 1rem;
        font-size: inherit;
      }
    `,
  ]

  constructor() {
    super()
    this.songId = ''
    this.db = null
    this.versions = []
    this._found = null
    this._to = null
    this._ticks = new Map()
    this._moved = null
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('songId')) {
      this._moved = null
      this._to = null
      this._ticks = new Map()
    }
    if (changed.has('songId') || changed.has('db') || changed.has('versions')) void this._load()
  }

  async _database(): Promise<ChordlessDB> {
    return this.db ?? (await openDefaultSpace())
  }

  async _load(): Promise<void> {
    const { songId } = this
    try {
      const found = await setlistsOnAnother(await this._database(), songId)
      if (songId === this.songId) this._found = found
    } catch (error) {
      // (an offer beside what the page shows: without it, it makes none)
      console.error('[SetlistsOnAnother] Could not look at the setlists:', error)
      this._found = null
    }
  }

  async _move(to: SongRecord, version: string, ids: string[]): Promise<void> {
    try {
      const db = await this._database()
      // (a version made here has not entered the shared church library: nobody else could open it)
      if (!to.version && (await getSpaceById(db.spaceId))?.team?.churchId) {
        toast(t('toast-setlist-version-not-in-library', { version }))
        return
      }
      this._moved = { count: ids.length, version, undo: await playInstead(db, to, ids) }
    } catch (error) {
      this._failed(error)
    }
    await this._load()
  }

  async _undo(undo: () => Promise<void>): Promise<void> {
    try {
      await undo()
      this._moved = null
    } catch (error) {
      this._failed(error)
    }
    await this._load()
  }

  _failed(error: unknown): void {
    console.error('[SetlistsOnAnother] Could not change the setlists:', error)
    toast(t('toast-setlists-move-failed'), { kind: 'error', details: errorMessage(error) })
  }

  override render() {
    return html`${this._renderMoved()} ${this._found ? this._renderFound(this._found) : nothing}`
  }

  _renderMoved() {
    if (!this._moved) return nothing
    const { count, version, undo } = this._moved
    return html`<div class="moved" role="status">
      <span>${t('versions-moved', { count, version })}</span>
      <button class="btn undo" @click=${() => this._undo(undo)}>${t('action-undo')}</button>
    </div>`
  }

  _renderFound(found: OnAnother) {
    const { choices, suggested, names } = found
    const said = (version: SongRecord) => names(version).said
    const to = choices.find(({ uuid }) => uuid === this._to) ?? suggested
    const setlists = playingAnother(found, to)
    // (all of them were moved to the one chosen: what was done is said above)
    if (!setlists.length && this._moved) return nothing
    // (one that plays the default is there to be ticked, and is not moved off it unasked)
    const isTicked = ({ setlist, version }: PlaysAnother) =>
      this._ticks.get(setlist.id) ?? version.uuid !== choices[0]?.uuid
    const ids = setlists.filter(isTicked).map(({ setlist }) => setlist.id)
    return html`<section class="found" aria-labelledby="another">
      <h4 id="another">${t('versions-on-another')}</h4>
      ${choices.length > 1 ? this._renderChoices(found, to) : nothing}
      <ul>
        ${repeat(
          setlists,
          ({ setlist }) => setlist.id,
          each => this._renderSetlist(each, said(each.version), isTicked(each))
        )}
      </ul>
      <p class="quiet">${setlists.length ? t('versions-move-help') : t('versions-move-none')}</p>
      <button class="btn primary move" ?disabled=${!ids.length} @click=${() => this._move(to, said(to), ids)}>
        ${t('versions-move', { count: ids.length, version: said(to) })}
      </button>
    </section>`
  }

  /** Which version they are to play */
  _renderChoices({ choices, names }: OnAnother, to: SongRecord) {
    const named = (version: SongRecord) => {
      const { name } = names(version)
      return version.isDefault && givenName(version)
        ? t('versions-move-to-default', { version: name })
        : name
    }
    return html`<label class="which">
      ${t('versions-move-to')}
      <select
        class="field to"
        @change=${(event: Event) => (this._to = (event.target as HTMLSelectElement).value)}
      >
        ${choices.map(
          version => html`<option value=${version.uuid} .selected=${version.uuid === to.uuid}>
            ${named(version)}
          </option>`
        )}
      </select>
    </label>`
  }

  _renderSetlist({ setlist, version }: PlaysAnother, said: string, isTicked: boolean) {
    const day = formatSetlistDate(setlist.date, 'short')
    return html`<li>
      <label>
        <input
          type="checkbox"
          .checked=${isTicked}
          @change=${(event: Event) => {
            const { checked } = event.target as HTMLInputElement
            this._ticks = new Map(this._ticks).set(setlist.id, checked)
          }}
        />
        <span>
          ${setlist.name ? `${day} - ${setlist.name}` : day}
          <span class="quiet">
            ${version.deletedAt ? t('versions-plays-deleted', { version: said }) : t('versions-plays', { version: said })}
          </span>
        </span>
      </label>
    </li>`
  }
}
customElements.define('setlists-on-another', SetlistsOnAnother)

declare global {
  interface HTMLElementTagNameMap {
    'setlists-on-another': SetlistsOnAnother
  }
}
