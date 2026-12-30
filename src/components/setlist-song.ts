import { html, LitElement, nothing } from 'lit'
import type { ChordlessDB } from '../js/db.ts'
import { songSelectLink } from '../js/library/songselect-link.ts'
import { t } from '../js/text.ts'
import type { DeletedSong, DeletedSongNote } from './deleted-song-note.ts'
import './deleted-song-note.ts'
import type { SongContent } from './song-content.ts'
import './song-content.ts'

/** What a song is shown with in its `<song-content>` */
export type ContentShown = Pick<
  SongContent,
  | 'songIndex'
  | 'parsed'
  | 'order'
  | 'states'
  | 'editMode'
  | 'annotations'
  | 'capo'
  | 'tuning'
  | 'pitch'
  | 'entries'
  | 'score'
  | 'sheetKey'
  | 'asSheet'
>

/** Its lead sheet, whether it is shown as it, and the order beside it, which is another then */
export type SheetShown = Pick<ContentShown, 'score' | 'sheetKey' | 'asSheet' | 'entries'>

/** A song of a setlist, with everything it is shown with, as the page works it out */
export interface SongInPlace {
  content: ContentShown
  /** It was deleted from the library: what can be played instead is offered over it */
  deleted: {
    song: DeletedSong
    db: ChordlessDB
    editable: boolean
    playsIn: DeletedSongNote['playsIn']
  } | null
  /** The library has not got it: where to get it is under it */
  missing: { title: string; ccli: string | null } | null
}

/**
 * A song's place in the row of a setlist (docs/LAZY_SONGS.md): as wide as the row whether the song is drawn or not, with the song's chart in it
 * while it is near the one in view. It is told by itself when to draw (`DrawingController`), so that one song drawn a frame has no other looked at.
 *
 * It is the `.section` that is swiped to and scrolled, in the page and not in a shadow root: its styles are `style.css`'s.
 *
 * Usage:
 *   <setlist-song id="song-2" class="section"></setlist-song>
 *   place.show(song) // and place.takeAway()
 */
export class SetlistSongPlace extends LitElement {
  static override properties = {
    _shown: { state: true },
  }

  declare _shown: SongInPlace | null

  constructor() {
    super()
    this._shown = null
  }

  override createRenderRoot() {
    return this
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // (there to be scrolled to, and drawn in, as soon as it is in the row)
    if (!this.hasUpdated) this.performUpdate()
  }

  /**
   * It is the song in view or next to it: the others are not painted, where the browser cannot tell by itself (`data-hide-far`, style.css). Said at
   * once and not with the next draw, as the row is scrolled to it straight after
   */
  set near(near: boolean) {
    this.toggleAttribute('data-near', near)
  }

  /** Its chart, while it is drawn */
  get content(): SongContent | null {
    return this.querySelector('song-content')
  }

  get isDrawn(): boolean {
    return this._shown !== null
  }

  /** Draw the song, or show it with what has changed: its chart is in the page at once, and drawn when this resolves */
  async show(song: SongInPlace): Promise<void> {
    this._shown = song
    this.performUpdate()
    await this.content?.updateComplete
  }

  /** The same, where only its lead sheet was looked at: nothing else of the song is given again */
  async showSheet(sheet: SheetShown): Promise<void> {
    if (this._shown)
      await this.show({ ...this._shown, content: { ...this._shown.content, ...sheet } })
  }

  /** Take its chart out of the page, and keep its place */
  takeAway(): void {
    this._shown = null
    this.performUpdate()
  }

  override render() {
    const shown = this._shown
    return html`${shown?.deleted ? this.#renderDeleted(shown.deleted, shown.content.songIndex) : nothing}<div class="song-place">${shown ? this.#renderSong(shown) : nothing}</div>`
  }

  #renderDeleted(deleted: NonNullable<SongInPlace['deleted']>, songIndex: number) {
    return html`<deleted-song-note
      .song=${deleted.song}
      .db=${deleted.db}
      .songIndex=${songIndex}
      .editable=${deleted.editable}
      .playsIn=${deleted.playsIn}
    ></deleted-song-note>`
  }

  #renderSong({ content, missing }: SongInPlace) {
    return html`<song-content
        .songIndex=${content.songIndex}
        .parsed=${content.parsed}
        .order=${content.order}
        .states=${content.states}
        .editMode=${content.editMode}
        .annotatable=${true}
        .annotations=${content.annotations}
        .capo=${content.capo}
        .tuning=${content.tuning}
        .pitch=${content.pitch}
        .score=${content.score}
        .asSheet=${content.asSheet}
        .sheetKey=${content.sheetKey}
        .entries=${content.entries}
      ></song-content>${
        missing
          ? html`<p>${t('space-data-missing-song')}</p>
              <a href=${songSelectLink(missing)} target="_blank" rel="noopener">${t('space-data-get-song')}</a>`
          : nothing
      }`
  }
}

customElements.define('setlist-song', SetlistSongPlace)

declare global {
  interface HTMLElementTagNameMap {
    'setlist-song': SetlistSongPlace
  }
}
