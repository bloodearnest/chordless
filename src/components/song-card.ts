import { css, html, LitElement, nothing } from 'lit'
import { rangeOfMetadata } from '../js/chart/chart-range.ts'
import { formatArtistNames } from '../js/chart/credits.ts'
import { changesKey, keysOf } from '../js/chart/key-changes.ts'
import type { Badge, ParsedChart } from '../js/data-types.ts'
import { songSelectLink } from '../js/library/songselect-link.ts'
import { givenName } from '../js/library/version-name.ts'
import { type SongMelody, songMelody } from '../js/score/melody-analysis.ts'
import { t } from '../js/text.ts'
import { getWeeksAgo } from '../js/utils/date-utils.ts'
import { lyricSnippet, matchedFields, normalizeTerm } from '../js/utils/song-filter.ts'
import { type WordRange, wordRanges } from '../js/utils/song-search.ts'
import './icon.ts'
import type { KeyChangeEvent } from './key-selector.ts'
import './key-selector.ts'
import { renderSourceTags, tagStyles } from './version-name.ts'

/** A song as the card shows it: from the library (with its last use) or a setlist (with its key) */
export interface SongCardSong {
  missing?: boolean
  /** Changed here and in the library, and waiting for a choice (docs/SONG_CLASH.md) */
  libraryClash?: unknown
  ccliNumber?: string | null
  title: string
  artist?: string | null
  /** What is stored as the version's name: shown where a person gave it (version-name.ts) */
  versionLabel?: string | null
  /** Where the version is from, and whether that is SongSelect, or something made from what is (version-views.ts): said in the library, not in a setlist */
  importSource?: string
  badge?: Badge | null
  /** The chart, to show where a search matched its lyrics */
  parsed?: ParsedChart | null
  metadata?: {
    key?: string | null
    tempo?: string | number | null
    timeSignature?: string | null
  } | null
  /** In a setlist: the entry it is, which names the song (its melody is looked up by that) */
  _setlistEntry?: { songUuid: string }
  /** In a setlist: the key it is in, and the key the chart was written in */
  currentKey?: string
  originalKey?: string | null
  /** In a setlist: the tempo it is played at, where it has been changed from the chart's */
  currentBPM?: number | null
  lastUsageInfo?: { date: string; leader: string; key: string | null }
  /** Set for a song from another database than the space's: where it is from */
  source?: { label: string }
  /** The space the song is in, to say so where the library holds more than one space's songs */
  spaceName?: string
  /** Where the card is of a song and not of one version of it (song-choice.ts): the versions it lists, and those behind them */
  versions?: { listed: unknown[]; behind: unknown[] }
  /** For such a card, in a search: the version that matched best */
  foundIn?: Pick<SongCardSong, 'title' | 'artist' | 'versionLabel' | 'parsed'>
  /** The older record of when it was last played */
  lastUsedAt?: string
}

/** The card was clicked (not in edit mode) */
export class SongCardClickEvent extends Event {
  static readonly type = 'song-card:click'
  readonly song: SongCardSong
  constructor(song: SongCardSong) {
    super(SongCardClickEvent.type, { bubbles: true, composed: true })
    this.song = song
  }
}

/** The delete button was pressed */
export class SongCardDeleteEvent extends Event {
  static readonly type = 'song-card:delete'
  readonly song: SongCardSong
  constructor(song: SongCardSong) {
    super(SongCardDeleteEvent.type, { bubbles: true, composed: true })
    this.song = song
  }
}

/** A new key was chosen */
export class SongCardKeyChangeEvent extends Event {
  static readonly type = 'song-card:key-change'
  readonly key: string
  constructor(key: string) {
    super(SongCardKeyChangeEvent.type, { bubbles: true, composed: true })
    this.key = key
  }
}

const MAJOR_KEYS = ['Ab', 'A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G']
const MINOR_KEYS = ['Abm', 'Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm']

/**
 * SongCard Component
 *
 * A reusable card component for displaying song information in different contexts.
 *
 * Variants:
 * - 'setlist': Compact view for live performance (title, key, BPM only)
 * - 'library': Full view with artist, last played, and appearance count
 *
 * Properties:
 * @property {Object} song - Song data object containing title, artist, metadata, etc.
 * @property {String} variant - Display variant: 'setlist' | 'library'
 *
 * Events:
 * @fires SongCardClickEvent - When the card is clicked, outside edit mode (song)
 * @fires SongCardDeleteEvent - When the delete button is pressed in edit mode (song)
 * @fires SongCardKeyChangeEvent - When a new key is chosen in edit mode (key)
 *
 * CSS Parts:
 * @csspart card - The main card container
 * @csspart title - The song title element
 * @csspart artist - The artist element
 * @csspart meta - The metadata container
 * @csspart info - The additional info container
 */
export class SongCard extends LitElement {
  static override properties = {
    song: { type: Object, attribute: false },
    variant: { type: String, reflect: true },
    editMode: { type: Boolean, reflect: true, attribute: 'edit-mode' },
    local: { type: Boolean },
    spaceId: { type: String, attribute: 'space-id' },
    search: { type: String },
    _melody: { state: true },
  }

  declare song: SongCardSong | null
  declare variant: string
  declare editMode: boolean
  /** A song this device added to the setlist for itself alone: marked as such */
  declare local: boolean
  /** The space the song is in, where the card is of a setlist's song: its melody is read there */
  declare spaceId: string
  /** The library search the song matched: its matches are marked, and a lyrics match is quoted */
  declare search: string
  /** The range of the song's melody, worked out when the key picker is shown (edit mode in a setlist) */
  declare _melody: SongMelody | null

  contextMenuHandler?: (e: Event) => void

  static override styles = [
    tagStyles,
    css`
    :host {
      display: block;
      font-family: var(
        --font-family,
        -apple-system,
        BlinkMacSystemFont,
        'Segoe UI',
        Roboto,
        sans-serif
      );
      touch-action: manipulation;
      -webkit-user-select: none;
      user-select: none;
      position: relative;
    }

    .card-wrapper {
      position: relative;
    }

    .card {
      background: var(--bg-secondary, #ecf0f1);
      border: 2px solid var(--border-light, #ecf0f1);
      border-radius: 8px;
      cursor: pointer;
      transition: all 0.2s ease;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
      user-select: none;
      -webkit-user-select: none;
      -webkit-touch-callout: none;
      position: relative;
      overflow: hidden;
    }

    .card:hover {
      transform: translateY(-2px);
      box-shadow: 0 4px 8px rgba(0, 0, 0, 0.15);
      border-color: var(--color-primary, #2477ad);
    }

    .card:active {
      transform: translateY(0);
    }

    /* Card content area */
    .card-content {
      padding: var(--card-padding, 1.5rem);
    }

    /* Two-line layout */
    .line1 {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 1rem;
      margin-bottom: 0.5rem;
    }

    .line2 {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 0.25rem 1rem;
    }

    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 0.4rem;
    }

    .title {
      font-size: var(--font-ui);
      font-weight: 600;
      color: var(--text-color, #2c3e50);
      line-height: 1.3;
      flex: 1;
      min-width: 0;
    }

    .version-label,
    .local-mark,
    .clash-mark {
      align-self: center;
      max-width: 50%;
      padding: 0.05rem 0.5rem;
      border-radius: 1em;
      border: 1px solid var(--border-light, #ccc);
      font-size: var(--font-ui-small);
      color: var(--text-secondary, #5f6b6d);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .clash-mark {
      color: var(--color-warning, #b24a00);
      border-color: currentColor;
      font-weight: 600;
    }

    .artist {
      font-size: var(--font-ui);
      color: var(--text-secondary, #5f6b6d);
      font-style: italic;
      text-align: right;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    mark {
      background: var(--search-match-bg, rgba(255, 200, 0, 0.4));
      color: inherit;
      border-radius: 2px;
    }

    .match {
      font-size: var(--font-ui-small);
      color: var(--text-secondary, #5f6b6d);
      margin-top: 0.5rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .match-label {
      font-weight: 600;
      margin-inline-end: 0.5em;
    }

    .meta {
      font-size: var(--font-ui);
      color: var(--text-secondary, #5f6b6d);
      /* (as wide as it is: the tags go under it where there is no room beside) */
      flex: 1 1 auto;
    }

    .last-played {
      font-size: var(--font-ui-small);
      color: var(--text-secondary, #5f6b6d);
      text-align: right;
      white-space: nowrap;
    }

    /* Version-specific styles */
    :host([variant='setlist']) .card-content {
      padding: 1.2rem 1.5rem;
    }

    :host([variant='setlist']) .title {
      font-size: var(--font-ui);
    }

    /* Empty state */
    .empty {
      color: var(--text-secondary, #5f6b6d);
      font-style: italic;
    }

    /* Edit mode controls container */
    .edit-controls {
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      display: flex;
      flex-direction: row;
      align-items: center;
      background: var(--bg-tertiary, #f8f9fa);
      box-shadow: -8px 0 16px rgba(0, 0, 0, 0.08);
      animation: show-controls 0.5s ease;
    }

    @keyframes show-controls {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    .delete-button {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0.8rem;
      margin: 0 1rem;
      height: auto;
      background: var(--color-danger, #e74c3c);
      border: 2px solid var(--color-danger, #e74c3c);
      border-radius: 6px;
      color: white;
      font-size: var(--font-ui);
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition:
        background 0.2s ease,
        border-color 0.2s ease;
    }

    .delete-button:hover {
      filter: brightness(0.9);
    }

    .delete-button:active {
      filter: brightness(0.8);
    }

    .delete-icon {
      flex-shrink: 0;
    }

    .drag-handle {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 50px;
      background: var(--bg-tertiary, #f8f9fa);
      cursor: grab;
      color: var(--text-secondary, #5f6b6d);
      font-size: 24px;
      user-select: none;
      touch-action: none;
      transition:
        background 0.2s ease,
        color 0.2s ease;
    }

    .drag-handle:hover {
      background: var(--bg-secondary, #ecf0f1);
      color: var(--color-primary, #2477ad);
    }

    .drag-handle:active {
      cursor: grabbing;
      background: var(--hover-bg, rgba(0, 0, 0, 0.1));
    }

    /* Hide drag handle in library version */
    :host([variant='library']) .drag-handle {
      display: none;
    }

    .key-edit-wrapper {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 0.5rem;
      align-self: stretch;
      /* Override key-selector colors to use theme text instead of header-text */
      --header-text: var(--text-color, #1a1a1a);
      --header-bg: var(--bg-tertiary, #ecf0f1);
    }

    :host([variant='library']) .key-edit-wrapper {
      display: none;
    }



    :host([variant='setlist']) .card-content {
      padding: 1.2rem 1.5rem;
    }

    /* A setlist's card is as wide as its column: the edit controls are measured against that */
    :host([variant='setlist']) {
      container-type: inline-size;
    }

    /* On a narrow card (a phone) the controls would cover the title, so they go in a row under it */
    @container (max-width: 40rem) {
      :host([variant='setlist'][edit-mode]) .edit-controls {
        position: static;
        justify-content: space-between;
        border-top: 1px solid var(--border-light, #ecf0f1);
        box-shadow: none;
      }

      :host([variant='setlist'][edit-mode]) .delete-button {
        margin: 0.5rem;
      }

      :host([variant='setlist'][edit-mode]) .drag-handle {
        align-self: stretch;
      }
    }
  `,
  ]

  constructor() {
    super()
    this.song = null
    this.variant = 'library'
    this.editMode = false
    this.local = false
    this.spaceId = ''
    this.search = ''
    this._melody = null
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('editMode') || changed.has('song')) void this._loadMelody()
  }

  /** The melody's range for the key picker, which is only on show in edit mode (and a setlist's song names its melody) */
  async _loadMelody(): Promise<void> {
    const song = this.song
    const uuid = song?._setlistEntry?.songUuid
    if (!this.editMode || !uuid) {
      this._melody = null
      return
    }
    const [{ openSpace }, { openDefaultSpace }] = await Promise.all([
      import('../js/db.ts'),
      import('../js/spaces/all-spaces.ts'),
    ])
    const db = this.spaceId ? await openSpace(this.spaceId) : await openDefaultSpace()
    try {
      const record = await db.getScore(uuid)
      // (the card may have been given another song while this was read)
      if (this.song === song) this._melody = songMelody(song?.parsed?.metadata, record)
    } finally {
      // (every card asks, and again each time a song of the setlist changes)
      db.db?.close()
    }
  }

  override render() {
    if (!this.song) {
      return html`
        <div class="card" part="card">
          <div class="title empty" part="title">${t('status-song-card-none')}</div>
        </div>
      `
    }

    return html`
      <div class="card-wrapper">
        <div class="card" part="card" @click=${this._handleClick}>
          <div class="card-content">
            <div class="line1">
              <div class="title" part="title">${this._mark(this.song.title)}</div>
              ${this._renderVersionLabel()}
              ${this.local ? html`<span class="local-mark" title=${t('card-local-title')}>${t('card-local')}</span>` : ''}
              ${this.song.libraryClash ? html`<span class="clash-mark" title=${t('card-clash-title')}>${t('card-clash')}</span>` : ''}
              ${
                this.variant !== 'setlist' && this.song.artist
                  ? html`
                    <div class="artist" part="artist">${this._formatArtist(this.song.artist)}</div>
                  `
                  : ''
              }
            </div>

            <div class="line2">
              <div class="meta" part="meta">${this._renderMeta()}</div>
              ${
                // (nothing is known of a song that is not on this device yet)
                this.song.missing
                  ? ''
                  : html`<div class="tags" part="tags">
                      ${renderSourceTags(this.variant === 'setlist' ? null : this.song.badge, { importSource: this.song.importSource ?? '' })}
                    </div>`
              }
              ${this.variant !== 'setlist' ? this._renderLastPlayed() : ''}
            </div>
            ${
              this.song.missing
                ? html`<p>${t('space-data-missing-song')} <a
              href=${songSelectLink({ title: this.song.title, ccli: this.song.ccliNumber ?? null })}
              target="_blank" rel="noopener" @click=${(event: Event) => event.stopPropagation()}
              >${t('space-data-get-song')}</a></p>`
                : this._renderMatch()
            }
          </div>

          ${this.editMode ? this._renderEditControls() : nothing}
        </div>
      </div>
    `
  }

  /**
   * The text with the search term marked wherever it occurs; where it does not, the words that
   * match it (another form of a word searched for, or one with a letter wrong)
   */
  _mark(text: string) {
    const term = normalizeTerm(this.search)
    if (!term) return text
    const lower = text.toLowerCase()
    const ranges: WordRange[] = []
    if (lower.length === text.length && lower.includes(term)) {
      for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + term.length)) {
        ranges.push({ start: at, end: at + term.length })
      }
    } else {
      ranges.push(...wordRanges(text, term))
    }
    if (ranges.length === 0) return text
    const parts: unknown[] = []
    let from = 0
    for (const { start, end } of ranges) {
      parts.push(text.slice(from, start), html`<mark>${text.slice(start, end)}</mark>`)
      from = end
    }
    parts.push(text.slice(from))
    return parts
  }

  /** For a song found by something its card does not say: the name of the version that matched, or the line of it that did */
  _renderMatch() {
    const { song, search } = this
    if (!song || !search) return ''
    const shown = matchedFields(song, search)
    if (shown.title || shown.artist) return ''
    const version = song.foundIn ?? song
    const found = matchedFields(version, search)
    const name = found.label
      ? givenName(version)
      : found.title
        ? version.title
        : found.artist && version.artist
    if (name && name !== this._label())
      return html`<div class="match" part="match">
        <span class="match-label">${t('card-version-found')}</span>${this._mark(name)}
      </div>`
    const snippet = version.parsed && lyricSnippet(version.parsed, search)
    if (!snippet) return ''
    return html`<div class="match" part="match">
      <span class="match-label">${t('card-lyrics')}</span>${snippet.before}<mark>${snippet.match}</mark>${snippet.after}
    </div>`
  }

  /** The version of the song, where it has a name; none for a song with several to choose from, which says how many */
  _label(): string {
    const { versionLabel, versions } = this.song as SongCardSong
    return versions && versions.listed.length > 1 ? '' : givenName({ versionLabel })
  }

  _renderVersionLabel() {
    const count = this.song?.versions?.listed.length ?? 1
    const label = this._label()
    if (count < 2 && !label) return ''
    return html`<div class="version-label" part="version-label">${count > 1 ? t('card-versions', { count }) : this._mark(label)}</div>`
  }

  _renderMeta(): string {
    const metadata = this.song?.metadata
    if (!metadata) return ''

    const items: string[] = []

    // (a setlist's song is shown in the key and at the tempo it is played in)
    const key = this.song?.currentKey || metadata.key
    const parsed = this.song?._setlistEntry && this.song.parsed
    if (key) {
      // (and one that changes key says so: "C → D")
      const keys = parsed && changesKey(parsed) ? keysOf(parsed).join(' → ') : key
      items.push(`Key: ${keys}`)
    }

    // (in the order of a song's header: <musical-metadata-display>)
    if (metadata.timeSignature) {
      items.push(`Time: ${metadata.timeSignature}`)
    }

    const tempo = this._tempo()
    if (tempo) {
      // (a chart may say "61 bpm": the unit is in the label)
      items.push(`BPM: ${String(tempo).replace(/\s*bpm$/i, '')}`)
    }

    return items.join('   ')
  }

  /** The tempo the song is played at: a setlist's, or the chart's */
  _tempo() {
    return this.song?.currentBPM || this.song?.metadata?.tempo
  }

  _formatArtist(artistString: string) {
    const cleanedArtists = formatArtistNames(artistString)

    if (cleanedArtists.length === 0) return ''

    if (cleanedArtists.length > 2) {
      return html`${this._mark(cleanedArtists[0])} <i>et al</i>`
    }

    return this._mark(cleanedArtists.join(', '))
  }

  _renderLastPlayed() {
    const { lastUsageInfo, lastUsedAt, source, spaceName } = this.song as SongCardSong

    if (source) {
      return html`<div class="last-played" part="last-played">${t('card-from', { source: source.label })}</div>`
    }

    // The space the song is in (where there are several), then when it was last played
    const parts: string[] = spaceName ? [spaceName] : []

    // Use new lastUsageInfo if available
    if (lastUsageInfo?.date) {
      // Add leader if available
      if (lastUsageInfo.leader) {
        parts.push(lastUsageInfo.leader)
      }

      // Add key if available
      if (lastUsageInfo.key) {
        parts.push(`in ${lastUsageInfo.key}`)
      }

      // Add time ago
      parts.push(getWeeksAgo(lastUsageInfo.date))
    } else if (lastUsedAt) {
      // Fallback to old lastUsedAt field
      parts.push(t('card-last-played', { when: getWeeksAgo(lastUsedAt) }))
    }

    return parts.length
      ? html`<div class="last-played" part="last-played">${parts.join(' • ')}</div>`
      : ''
  }

  _renderEditControls() {
    return html`
      <div class="edit-controls">
        <button
          class="delete-button"
          part="delete-button"
          @click=${this._handleDelete}
          aria-label=${t('card-remove')}
        >
          <app-icon name="delete" size="18" class="delete-icon"></app-icon>
        </button>
        ${this._renderKeyEdit()}
        <div class="drag-handle" part="drag-handle">☰</div>
      </div>
    `
  }

  _renderKeyEdit() {
    const currentKey = this.song?.currentKey
    const isMinor = currentKey?.endsWith('m')
    const keys = isMinor ? MINOR_KEYS : MAJOR_KEYS
    return html`
      <div class="key-edit-wrapper" @click=${(e: Event) => e.stopPropagation()}>
        <key-selector
          label=${t('selector-key')}
          .value=${currentKey ?? '-'}
          .keys=${keys}
          .originalKey=${this.song?.originalKey ?? ''}
          .range=${this._melody?.range ?? rangeOfMetadata(this.song?.parsed?.metadata)}
          .rangeKey=${this._melody?.rangeKey || (this.song?.originalKey ?? this.song?.parsed?.metadata?.key ?? '')}
          .editMode=${this.editMode}
          @key-selector:change=${this._handleKeyEditChange}
        ></key-selector>
      </div>
    `
  }

  _handleKeyEditChange(e: KeyChangeEvent): void {
    e.stopPropagation()
    this.dispatchEvent(new SongCardKeyChangeEvent(e.value))
  }

  // Click handler
  _handleClick() {
    // In edit mode, don't fire click (avoid accidental navigation)
    if (this.editMode || this.song?.missing) {
      return
    }

    if (this.song) this.dispatchEvent(new SongCardClickEvent(this.song))
  }

  // Delete button handler
  _handleDelete(e: Event): void {
    e.stopPropagation() // Prevent click from bubbling to card
    if (this.song) this.dispatchEvent(new SongCardDeleteEvent(this.song))
  }

  override connectedCallback() {
    super.connectedCallback()
    // Prevent context menu at host level for touch devices
    this.contextMenuHandler = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    this.addEventListener('contextmenu', this.contextMenuHandler)
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    if (this.contextMenuHandler) {
      this.removeEventListener('contextmenu', this.contextMenuHandler)
    }
  }
}

// Define the custom element
customElements.define('song-card', SongCard)

declare global {
  interface HTMLElementTagNameMap {
    'song-card': SongCard
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SongCardClickEvent.type]: SongCardClickEvent
    [SongCardDeleteEvent.type]: SongCardDeleteEvent
    [SongCardKeyChangeEvent.type]: SongCardKeyChangeEvent
  }
}
