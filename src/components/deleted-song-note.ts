import { css, html, LitElement, nothing } from 'lit'
import type { SongRecord } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { replacementFor } from '../js/setlist-versions.ts'
import { t } from '../js/text.ts'
import { nameOf } from '../js/version-views.ts'
import { buttonStyles } from './shared-styles.ts'

/** The person wants the setlist to play what the library has now */
export class ReplaceDeletedSongEvent extends Event {
  static readonly type = 'deleted-song-note:replace'
  readonly songIndex: number
  readonly uuid: string
  constructor(songIndex: number, uuid: string) {
    super(ReplaceDeletedSongEvent.type, { bubbles: true, composed: true })
    this.songIndex = songIndex
    this.uuid = uuid
  }
}

/** A song of a setlist that was deleted from the library */
export type DeletedSong = Pick<SongRecord, 'id' | 'ccliNumber'> & { title: string }

/**
 * Over a song of a setlist that was deleted from the library: that it plays still, and, where the library has it again or another version of it,
 * a button to play that instead (for whoever may change the song).
 *
 * Usage:
 *   <deleted-song-note .song=${song} .db=${db} .songIndex=${2} .editable=${true} .playsIn=${'A'}></deleted-song-note>
 *
 * @fires ReplaceDeletedSongEvent
 */
export class DeletedSongNote extends LitElement {
  static override properties = {
    song: { attribute: false },
    db: { attribute: false },
    songIndex: { attribute: false },
    editable: { attribute: false },
    playsIn: { attribute: false },
    _with: { state: true },
  }

  declare song: DeletedSong | null
  declare db: ChordlessDB | null
  declare songIndex: number
  declare editable: boolean
  /** The key the setlist plays the song in, which it keeps */
  declare playsIn: string | undefined
  /** What to play instead, and what it is called */
  declare _with: { song: SongRecord; name: string } | null

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
      }

      /* (not of the host: the page's reset of every element's margin and padding is over that) */
      .note {
        margin: 0.75rem 1rem;
        padding: 0.6rem 0.8rem;
        border-left: 4px solid var(--color-warning, #f39c12);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-warning, #f39c12) 12%, transparent);
        color: var(--text-color);
        font-size: var(--font-ui-small);
        overflow-wrap: anywhere;
      }

      .btn {
        margin-top: 0.5rem;
        padding: 0.5rem 1rem;
        font-size: inherit;
      }

      @media print {
        :host {
          display: none;
        }
      }
    `,
  ]

  constructor() {
    super()
    this.song = null
    this.db = null
    this.songIndex = 0
    this.editable = false
    this.playsIn = undefined
    this._with = null
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('song') || changed.has('db')) void this._look()
  }

  async _look(): Promise<void> {
    const { song, db } = this
    this._with = null
    if (!song || !db) return
    const found = await replacementFor(db, song)
    const offered = found && {
      song: found,
      name: nameOf(found, await db.getSongVariants(found.id)),
    }
    if (song === this.song) this._with = offered
  }

  override render() {
    if (!this.song) return nothing
    const found = this._with
    return html`
      <div class="note">
      <div>${found ? t('deleted-song-replaced') : t('deleted-song')}</div>
      ${
        found && this.editable
          ? html`<button
              class="btn primary use"
              @click=${() => this.dispatchEvent(new ReplaceDeletedSongEvent(this.songIndex, found.song.uuid))}
            >
              ${this.playsIn ? t('deleted-song-use-key', { version: found.name, key: this.playsIn }) : t('deleted-song-use', { version: found.name })}
            </button>`
          : nothing
      }
      </div>
    `
  }
}
customElements.define('deleted-song-note', DeletedSongNote)

declare global {
  interface HTMLElementTagNameMap {
    'deleted-song-note': DeletedSongNote
  }
  interface HTMLElementEventMap {
    [ReplaceDeletedSongEvent.type]: ReplaceDeletedSongEvent
  }
}
