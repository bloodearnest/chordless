import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { goTo } from '../js/app/navigation.ts'
import { buildUrl } from '../js/app/router.ts'
import type { Space } from '../js/data-types.ts'
import { type ChordlessDB, openSpace } from '../js/db.ts'
import {
  addTried,
  askAbout,
  type Places,
  placesFor,
  type TriedSong,
} from '../js/library/add-library-song.ts'
import { songAlreadyIn } from '../js/setlist/setlist-entry.ts'
import type { SpaceSetlist } from '../js/spaces/all-spaces.ts'
import { spaceTitle } from '../js/spaces/space-label.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { setlistTitle, toLocalDateString } from '../js/utils/date-utils.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import type { EditScopeDialog } from './edit-scope-dialog.ts'
import './edit-scope-dialog.ts'
import type { NewSetlistDialog, NewSetlistEvent } from './new-setlist-dialog.ts'
import './new-setlist-dialog.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** In place of a setlist's id: one that is made for the song, in the space named after it */
const NEW = 'new:'

/**
 * Which setlist a song that is open in the library goes in (docs/PERSONAL_LAYER.md, "Looking through the library"). It goes as the person has
 * it then: its key for everyone, and its sections for themselves. The next setlist to come is chosen to begin with. Of one that another
 * person leads they are asked who it is for, as they are when they add a song in the setlist. The library stays as it is behind it.
 *
 * Usage:
 *   <add-to-setlist-dialog></add-to-setlist-dialog>
 *   void dialog.open({ song, spaceId, key: 'A', tempo: 72, sections: {} })
 */
export class AddToSetlistDialog extends LitElement {
  static override properties = {
    _tried: { state: true },
    _places: { state: true },
    _chosen: { state: true },
    _newDb: { state: true },
  }

  declare _tried: TriedSong | null
  declare _places: Places
  /** The id of the setlist chosen, or NEW and a space's */
  declare _chosen: string
  /** The database of the space a new one is made in */
  declare _newDb: ChordlessDB | null

  #modal: Ref<AppModal> = createRef()
  #scope: Ref<EditScopeDialog> = createRef()
  #new: Ref<NewSetlistDialog> = createRef()

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      p {
        margin: 0.75rem 0 0;
        overflow-wrap: anywhere;
      }

      label {
        display: block;
        font-size: var(--font-ui-small);
      }

      select {
        display: block;
        margin-top: 0.25rem;
      }

      .quiet {
        font-size: var(--font-ui-small);
        color: var(--text-secondary);
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        margin-top: 1.25rem;
      }

      .actions .btn {
        flex: 1 1 auto;
        min-width: 0;
      }
    `,
  ]

  constructor() {
    super()
    this._tried = null
    this._places = { setlists: [], makeIn: [] }
    this._chosen = ''
    this._newDb = null
  }

  async open(tried: TriedSong): Promise<void> {
    const places = await placesFor(tried.spaceId)
    const today = toLocalDateString(new Date())
    this._tried = tried
    this._places = places
    const next = places.setlists.findLast(({ setlist }) => setlist.date >= today)
    const [first] = places.makeIn
    this._chosen =
      next?.setlist.id ?? (first ? NEW + first.id : (places.setlists[0]?.setlist.id ?? ''))
    await this.updateComplete
    this.#modal.value?.show()
  }

  /** The setlist chosen, if it is one there is */
  get #place(): SpaceSetlist | undefined {
    return this._places.setlists.find(({ setlist }) => setlist.id === this._chosen)
  }

  async #press(): Promise<void> {
    const tried = this._tried as TriedSong
    const place = this.#place
    this.#modal.value?.close()
    if (!place) return this.#makeNew()
    const { isFor, leader } = await askAbout(place)
    const scope = isFor === 'ask' ? await this.#scope.value?.choose({ leader }) : isFor
    if (scope) await this.#add(tried, place, { forMe: scope === 'me' })
  }

  /** Leave the library for a song of a setlist */
  #goTo(setlistId: string, songIndex: number): void {
    this.#modal.value?.close()
    void goTo(buildUrl({ name: 'setlist', setlistId, songIndex }))
  }

  async #makeNew(): Promise<void> {
    this._newDb = await openSpace(this._chosen.slice(NEW.length))
    await this.updateComplete
    await this.#new.value?.open()
  }

  async #add(
    tried: TriedSong,
    place: SpaceSetlist,
    options: { forMe?: boolean; isNew?: boolean }
  ): Promise<void> {
    const { setlist } = place
    try {
      const songIndex = await addTried(tried, place, options)
      const title = setlistTitle(setlist, 'short')
      toast(
        options.forMe ? t('add-setlist-added-me', { title }) : t('add-setlist-added', { title }),
        {
          action: {
            label: t('add-setlist-open'),
            run: () => this.#goTo(setlist.id, songIndex),
          },
        }
      )
    } catch (error) {
      console.error('[AddToSetlist] Could not add the song:', error)
      toast(t('toast-setlist-song-add-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: {
          label: t('action-try-again'),
          run: () => void this.#add(tried, place, options),
        },
      })
    }
  }

  override render() {
    const makeIn = this._makeIn
    return html`
      <app-modal ${ref(this.#modal)} size="small" heading=${t('import-add-to-setlist')}>
        ${this._tried ? this.#renderChoice(this._tried) : nothing}
      </app-modal>
      <edit-scope-dialog ${ref(this.#scope)}></edit-scope-dialog>
      <new-setlist-dialog
        ${ref(this.#new)}
        .db=${this._newDb}
        .allowOtherLeader=${!makeIn?.team?.churchId}
        submit-label=${t('check-create')}
        @new-setlist-dialog:create=${({ setlist }: NewSetlistEvent) =>
          this.#add(this._tried as TriedSong, { setlist, space: makeIn as Space }, { isNew: true })}
      ></new-setlist-dialog>
    `
  }

  /** The space chosen for a new one */
  get _makeIn(): Space | undefined {
    return this._places.makeIn.find(({ id }) => this._chosen === NEW + id)
  }

  #renderChoice({ song, key, sections }: TriedSong) {
    const { setlists, makeIn } = this._places
    if (!this._chosen) return html`<p>${t('add-setlist-none')}</p>`
    const today = toLocalDateString(new Date())
    const coming = setlists.filter(({ setlist }) => setlist.date >= today).reverse()
    const earlier = setlists.filter(({ setlist }) => setlist.date < today)
    // (whose each is, where there is more than one team it could be)
    const several = new Set([
      ...setlists.map(({ space }) => space.id),
      ...makeIn.map(({ id }) => id),
    ])
    const named = (words: string, space: Space) =>
      several.size > 1 ? `${words} · ${spaceTitle(space)}` : words
    const option = (value: string, words: string) =>
      html`<option value=${value} ?selected=${value === this._chosen}>${words}</option>`
    const listed = ({ setlist, space }: SpaceSetlist) =>
      option(setlist.id, named(setlistTitle(setlist, 'short'), space))
    const place = this.#place
    const has = place && songAlreadyIn(place.setlist, song)
    return html`
      <label>
        ${t('saved-setlist')}
        <select
          class="field"
          @change=${(event: Event) => (this._chosen = (event.target as HTMLSelectElement).value)}
        >
          ${coming.length ? html`<optgroup label=${t('add-setlist-coming')}>${coming.map(listed)}</optgroup>` : nothing}
          ${makeIn.map(space => option(NEW + space.id, named(t('saved-new'), space)))}
          ${earlier.length ? html`<optgroup label=${t('add-setlist-earlier')}>${earlier.map(listed)}</optgroup>` : nothing}
        </select>
      </label>
      ${has ? html`<p class="has">${has.message}</p>` : nothing}
      <p class="quiet">
        ${key ? t('add-setlist-key', { title: song.title, key }) : song.title}
        ${Object.keys(sections).length ? t('add-setlist-sections') : nothing}
      </p>
      <div class="actions">
        ${
          // (no Cancel: a third button is more than the smallest phone has room for, and the dialog has its own to close it)
          has
            ? html`
                <button class="btn add" @click=${this.#press}>${t('song-twice-add')}</button>
                <button class="btn primary go" @click=${() => this.#goTo(place.setlist.id, has.index)}>${t('song-twice-go')}</button>
              `
            : html`
                <button class="btn cancel" @click=${() => this.#modal.value?.close()}>${t('action-cancel')}</button>
                <button class="btn primary add" @click=${this.#press}>${t('import-add')}</button>
              `
        }
      </div>
    `
  }
}

customElements.define('add-to-setlist-dialog', AddToSetlistDialog)

declare global {
  interface HTMLElementTagNameMap {
    'add-to-setlist-dialog': AddToSetlistDialog
  }
}
