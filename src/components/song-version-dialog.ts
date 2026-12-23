import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { SongWithContent } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import { describeOrigin } from '../js/song-source.ts'
import { t } from '../js/text.ts'
import { describeUse, nameOf, viewsOf } from '../js/version-views.ts'
import type { AppModal, ModalCloseEvent } from './app-modal.ts'
import './app-modal.ts'
import { buttonStyles } from './shared-styles.ts'

/**
 * Which version of a song to open, to add to a setlist, or to have a setlist play instead of another (docs/SONG_VERSIONS.md, "Finding a song"): asked after the song is chosen, and
 * only where it has several. The default is first, then the most recently used, and each says what it offers, who added it and when, and when
 * it was last used. A version that says the same as one listed is behind a button, unless it is what the search found, or the one playing.
 *
 * Usage:
 *   <song-version-dialog></song-version-dialog>
 *   const version = await dialog.choose(song, db) // a song of findSongs(); undefined where none was chosen
 *   await dialog.choose(song, db, { playing: uuid }) // says which one the setlist has now
 */
export class SongVersionDialog extends LitElement {
  static override properties = {
    _song: { state: true },
    _withSheet: { state: true },
    _showBehind: { state: true },
    _playing: { state: true },
  }

  /** The song, as song-choice.ts gives it: with its versions */
  declare _song: SongWithContent | null
  /** The uuids of the versions that have a lead sheet on this device */
  declare _withSheet: Set<string>
  /** The versions that are not listed are shown too */
  declare _showBehind: boolean
  /** The version the setlist plays now, where it is asked which it is to play instead */
  declare _playing: string | undefined

  _modal: Ref<AppModal> = createRef()
  /** Settles the open choose() */
  #settle: ((chosen: SongWithContent | undefined) => void) | null = null
  #chosen: SongWithContent | undefined = undefined

  constructor() {
    super()
    this._song = null
    this._withSheet = new Set()
    this._showBehind = false
    this._playing = undefined
  }

  static override styles = [
    buttonStyles,
    css`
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
      .name {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.25rem 0.5rem;
      }
      .default,
      .playing,
      .found {
        padding: 0.05rem 0.5rem;
        border-radius: 1em;
        border: 1px solid var(--color-info);
        font-size: var(--font-ui-small);
        font-weight: 400;
      }
      .found {
        border-style: dashed;
      }
      .playing {
        background: var(--color-info);
        color: var(--button-text, #fff);
      }
      .about {
        margin-top: 0.2rem;
        font-size: var(--font-ui-small);
        font-weight: 400;
        color: var(--text-secondary);
      }
      .show-behind {
        margin-top: 0.75rem;
        padding: 0.4rem 0.9rem;
        font-size: var(--font-ui-small);
      }
    `,
  ]

  /** Open the dialog for a song; settles when it closes */
  async choose(
    song: SongWithContent,
    db: ChordlessDB,
    { playing }: { playing?: string } = {}
  ): Promise<SongWithContent | undefined> {
    this.#settle?.(undefined)
    this.#chosen = undefined
    const chosen = new Promise<SongWithContent | undefined>(resolve => {
      this.#settle = resolve
    })
    const { behind = [], found = [] } = song.versions ?? {}
    this._song = song
    this._withSheet = new Set()
    this._playing = playing
    this._showBehind = behind.some(({ uuid }) => uuid === playing || found.includes(uuid))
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
      t('versions-view-chordpro'),
      ...(viewsOf(this._withSheet.has(version.uuid)).sheet
        ? [t('versions-view-bars'), t('versions-view-notation')]
        : []),
    ].join(' • ')
  }

  _renderVersion(version: SongWithContent, song: SongWithContent) {
    return html`<li>
      <button class="btn version" data-uuid=${version.uuid} ?disabled=${version.missing} @click=${() => this._choose(version)}>
        <span class="name">
          ${nameOf(version, this._versions(song))}
          ${version.isDefault ? html`<span class="default">${t('versions-default')}</span>` : nothing}
          ${version.uuid === this._playing ? html`<span class="playing">${t('version-choose-playing')}</span>` : nothing}
          ${song.versions?.found.includes(version.uuid) ? html`<span class="found">${t('version-choose-found')}</span>` : nothing}
        </span>
        <div class="about">${this._about(version)}</div>
        ${
          version.missing
            ? nothing
            : html`<div class="about">${describeOrigin(version)}</div>
              <div class="about">${describeUse(version.lastUsed)}</div>`
        }
      </button>
    </li>`
  }

  _renderVersions(song: SongWithContent) {
    const { listed, behind } = song.versions ?? { listed: [song], behind: [] }
    const shown = this._showBehind ? [...listed, ...behind] : listed
    return html`
      <ul>${shown.map(version => this._renderVersion(version, song))}</ul>
      ${
        this._showBehind
          ? nothing
          : behind.map(
              version =>
                html`<button class="btn show-behind" @click=${() => {
                  this._showBehind = true
                }}>${t('versions-show', { name: nameOf(version, this._versions(song)) })}</button>`
            )
      }
    `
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
        ${song ? this._renderVersions(song) : nothing}
      </app-modal>
    `
  }
}

customElements.define('song-version-dialog', SongVersionDialog)

declare global {
  interface HTMLElementTagNameMap {
    'song-version-dialog': SongVersionDialog
  }
}
