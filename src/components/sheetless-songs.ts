import { css, html, LitElement, nothing } from 'lit'
import { buildUrl } from '../js/app/router.ts'
import type { SongWithContent } from '../js/data-types.ts'
import { songSelectLink } from '../js/library/songselect-link.ts'
import { t } from '../js/text.ts'
import { buttonStyles } from './shared-styles.ts'
import './song-card.ts'
import { SongSelectEvent } from './song-list.ts'
import './status-message.ts'

/**
 * The songs of the library that have no lead sheet, each with what gives it one: its page on SongSelect (or SongSelect's search for it,
 * where its CCLI number is not known), and the way to add the PDF downloaded there.
 *
 * @fires SongSelectEvent - a song was chosen, to open it
 */
export class SheetlessSongs extends LitElement {
  static override properties = {
    songs: { attribute: false },
    search: { type: String },
    takesSheets: { attribute: false },
  }

  declare songs: SongWithContent[]
  /** The search the songs were filtered by: each card marks where it matched */
  declare search: string
  /** The ids of the spaces a lead sheet can be added in (one that is read only, or not on the server, has nowhere for it) */
  declare takesSheets: ReadonlySet<string | undefined>

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
      }

      ul {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      song-card {
        margin: 0;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem 1rem;
        padding-top: 0.5rem;
        font-size: var(--font-ui-small, 0.85rem);
      }

      .actions .btn {
        padding: 0.5rem 1rem;
        font-size: inherit;
        text-decoration: none;
      }

      .actions a:not(.btn) {
        color: var(--color-primary, #2477ad);
      }
    `,
  ]

  constructor() {
    super()
    this.songs = []
    this.search = ''
    this.takesSheets = new Set()
  }

  override render() {
    if (!this.songs.length) {
      const message = t(this.search.trim() ? 'status-songs-no-match' : 'status-songs-all-sheets')
      return html`<status-message state="empty" .message=${message}></status-message>`
    }
    return html`<ul>
      ${this.songs.map((song, index) => this._renderSong(song, index))}
    </ul>`
  }

  private _renderSong(song: SongWithContent, index: number) {
    const find = songSelectLink({ ccli: song.ccliNumber, title: song.title })
    const add = buildUrl({ name: 'import-song', songUuid: song.uuid })
    return html`
      <li>
        <song-card
          .song=${song}
          variant="library"
          .search=${this.search}
          @song-card:click=${(event: Event) => this.dispatchEvent(new SongSelectEvent(song, index, event))}
        ></song-card>
        <div class="actions">
          ${this.takesSheets.has(song.spaceId) ? html`<a class="btn add" href=${add}>${t('add-sheet-heading')}</a>` : nothing}
          <a class="find" href=${find} target="_blank" rel="noopener">${t('import-find')}</a>
        </div>
      </li>
    `
  }
}
customElements.define('sheetless-songs', SheetlessSongs)

declare global {
  interface HTMLElementTagNameMap {
    'sheetless-songs': SheetlessSongs
  }
}
