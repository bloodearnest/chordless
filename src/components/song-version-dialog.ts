import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { buildUrl } from '../js/app/router.ts'
import type { SongWithContent } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { describeOrigin } from '../js/library/song-source.ts'
import { describeUse, viewsOf } from '../js/library/version-views.ts'
import { t } from '../js/text.ts'
import type { AppModal, ModalCloseEvent } from './app-modal.ts'
import './app-modal.ts'
import './icon.ts'
import { buttonStyles, forEveryoneStyles } from './shared-styles.ts'
import { renderVersionName, versionNameStyles } from './version-name.ts'

/** The song itself is to be changed (its words and chords), not which version is played */
export class SongVersionEditEvent extends Event {
  static readonly type = 'song-version-dialog:edit'
  constructor() {
    super(SongVersionEditEvent.type, { bubbles: true, composed: true })
  }
}

/**
 * Which version of a song to open, to add to a setlist, or to have a setlist play instead of another (docs/SONG_VERSIONS.md, "Finding a song"): asked after the song is chosen, and
 * only where it has several. The default is first, then the most recently used, and each says what it offers, who added it and when, and when
 * it was last used, with a link to manage them in the library. A chart whose lead sheet says the same is not shown, unless it is the one playing.
 *
 * Usage:
 *   <song-version-dialog></song-version-dialog>
 *   const version = await dialog.choose(song, db) // a song of findSongs(); undefined where none was chosen
 *   await dialog.choose(song, db, { playing: uuid }) // shows which one the setlist has now as chosen
 *   await dialog.choose(song, db, { playing: uuid, edit: 'everyone' }) // offers to change the song itself too, which others then have
 *
 * @fires SongVersionEditEvent - The song itself is to be changed: the dialog has closed
 */
export class SongVersionDialog extends LitElement {
  static override properties = {
    _song: { state: true },
    _withSheet: { state: true },
    _playing: { state: true },
    _edit: { state: true },
  }

  /** The song, as song-choice.ts gives it: with its versions */
  declare _song: SongWithContent | null
  /** The uuids of the versions that have a lead sheet on this device */
  declare _withSheet: Set<string>
  /** The version the setlist plays now, where it is asked which it is to play instead */
  declare _playing: string | undefined
  /** Changing the song itself is offered, and who then has the change */
  declare _edit: 'me' | 'everyone' | undefined

  _modal: Ref<AppModal> = createRef()
  /** Settles the open choose() */
  #settle: ((chosen: SongWithContent | undefined) => void) | null = null
  #chosen: SongWithContent | undefined = undefined

  constructor() {
    super()
    this._song = null
    this._withSheet = new Set()
    this._playing = undefined
    this._edit = undefined
  }

  static override styles = [
    buttonStyles,
    forEveryoneStyles,
    versionNameStyles,
    css`
      /* A phone's room goes to the versions, not to the space round them: narrower text takes more lines, and the dialog has to fit */
      app-modal::part(body) {
        padding: min(2rem, 4vw);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 0.5rem;
      }
      .version {
        display: block;
        width: 100%;
        padding: 0.7rem 0.9rem;
        text-align: left;
        overflow-wrap: anywhere;
      }
      .version:disabled {
        cursor: default;
      }
      /* The one the setlist plays: the chosen one of a list. (Its edge is a shadow too, so that the text is where it is in the others) */
      .version[aria-current] {
        border-color: var(--color-info);
        box-shadow: inset 0 0 0 2px var(--color-info);
        background: color-mix(in srgb, var(--color-info) 12%, transparent);
      }
      .found {
        padding: 0.05rem 0.5rem;
        border-radius: 1em;
        border: 1px dashed var(--color-info);
        font-size: var(--font-ui-small);
        font-weight: 400;
      }
      .edit {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        max-width: 100%;
        margin: 1rem auto 0;
      }
      .manage {
        margin: 0.25rem 0 0;
        text-align: center;
      }
      .manage a {
        display: inline-block;
        padding: 0.5rem;
        color: var(--color-info);
      }
      .about {
        margin-top: 0.2rem;
        font-size: var(--font-ui-small);
        font-weight: 400;
        color: var(--text-secondary);
      }
    `,
  ]

  /** Open the dialog for a song; settles when it closes */
  async choose(
    song: SongWithContent,
    db: ChordlessDB,
    { playing, edit }: { playing?: string; edit?: 'me' | 'everyone' } = {}
  ): Promise<SongWithContent | undefined> {
    this.#settle?.(undefined)
    this.#chosen = undefined
    const chosen = new Promise<SongWithContent | undefined>(resolve => {
      this.#settle = resolve
    })
    this._song = song
    this._withSheet = new Set()
    this._playing = playing
    this._edit = edit
    void this._findSheets(song, db)
    await this.updateComplete
    this._modal.value?.show()
    return chosen
  }

  /** Which versions have a lead sheet: only to say so, and the versions can be chosen before it is known */
  async _findSheets(song: SongWithContent, db: ChordlessDB): Promise<void> {
    try {
      const withSheet = new Set<string>()
      for (const { uuid } of this._versions(song)) if (await db.getScore(uuid)) withSheet.add(uuid)
      if (this._song === song) this._withSheet = withSheet
    } catch (error) {
      console.error('[SongVersionDialog] Could not look for lead sheets:', error)
    }
  }

  _versions(song: SongWithContent): SongWithContent[] {
    return song.versions ? [...song.versions.listed, ...song.versions.behind] : [song]
  }

  /** The dialog closed, however it was closed */
  _closed(): void {
    const settle = this.#settle
    this.#settle = null
    settle?.(this.#chosen)
  }

  _choose(version: SongWithContent): void {
    this.#chosen = version
    this._modal.value?.close()
  }

  /** Its key, and what it can be shown as */
  _about(version: SongWithContent): string {
    if (version.missing) return t('space-data-missing-song')
    const { key } = version
    return [
      ...(key ? [t('version-choose-key', { key })] : []),
      ...(viewsOf(this._withSheet.has(version.uuid)).sheet
        ? [t('versions-view-bars'), t('versions-view-notation')]
        : []),
    ].join(' • ')
  }

  _renderVersion(version: SongWithContent, song: SongWithContent) {
    const about = this._about(version)
    return html`<li>
      <button class="btn version" data-uuid=${version.uuid} aria-current=${version.uuid === this._playing ? 'true' : nothing} ?disabled=${version.missing} @click=${() => this._choose(version)}>
        ${renderVersionName(version, this._versions(song), {
          hasSheet: this._withSheet.has(version.uuid),
          more: song.versions?.found.includes(version.uuid)
            ? html`<span class="found">${t('version-choose-found')}</span>`
            : nothing,
        })}
        ${about ? html`<div class="about">${about}</div>` : nothing}
        ${version.arranger ? html`<div class="about">${t('versions-arranger', { name: version.arranger })}</div>` : nothing}
        ${
          version.missing
            ? nothing
            : html`<div class="about">${describeOrigin(version, { tagged: true })}</div>
              <div class="about">${describeUse(version.lastUsed)}</div>`
        }
      </button>
    </li>`
  }

  _renderVersions(song: SongWithContent) {
    const { listed, behind } = song.versions ?? { listed: [song], behind: [] }
    const shown = [...listed, ...behind.filter(({ uuid }) => uuid === this._playing)]
    return html`<ul>${shown.map(version => this._renderVersion(version, song))}</ul>`
  }

  /** The song itself, changed in the library: seldom wanted, so it is here and not on the page's bar */
  _renderEdit() {
    if (!this._edit) return nothing
    const everyone = this._edit === 'everyone'
    const label = t('version-choose-edit')
    return html`<button
      class="btn edit ${everyone ? 'for-everyone' : ''}"
      aria-label=${everyone ? t('label-for-everyone', { label }) : label}
      @click=${() => {
        this._modal.value?.close()
        this.dispatchEvent(new SongVersionEditEvent())
      }}
    ><app-icon name="edit" size="20"></app-icon>${label}</button>`
  }

  /** The way to rename, delete or merge them: the library, at the version playing. Not for a song of another space's, which is not in it */
  _renderManage(song: SongWithContent) {
    const versions = this._versions(song).filter(({ missing }) => !missing)
    const shown = versions.find(({ uuid }) => uuid === this._playing) ?? versions[0]
    if (!shown || song.source) return nothing
    const url = buildUrl({ name: 'songs', songUuid: shown.uuid, versions: true })
    return html`<p class="manage">
      <a href=${url} @click=${() => this._modal.value?.close()}>${t('version-choose-manage')}</a>
    </p>`
  }

  override render() {
    const song = this._song
    return html`
      <app-modal
        ${ref(this._modal)}
        heading=${song ? t('version-choose-heading', { title: song.title }) : t('versions-heading')}
        @app-modal:close=${(event: ModalCloseEvent) => {
          if (event.target === this._modal.value) this._closed()
        }}
      >
        ${song ? [this._renderVersions(song), this._renderEdit(), this._renderManage(song)] : nothing}
      </app-modal>
    `
  }
}

customElements.define('song-version-dialog', SongVersionDialog)

declare global {
  interface HTMLElementTagNameMap {
    'song-version-dialog': SongVersionDialog
  }
  interface GlobalEventHandlersEventMap {
    [SongVersionEditEvent.type]: SongVersionEditEvent
  }
}
