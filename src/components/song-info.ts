import { ContextConsumer } from '@lit/context'
import { css, html, LitElement } from 'lit'
import { rangeOfMetadata, rangeSpan } from '../js/chart/chart-range.ts'
import { displayPreferencesContext } from '../js/chart/display-preferences.ts'
import { noteName } from '../js/chart/pitch.ts'
import type { NoteNames } from '../js/chart/transpose.ts'
import {
  describeRange,
  type NoteRange,
  octaveNearGreen,
  rangeStatus,
} from '../js/chart/voice-range.ts'
import type { Badge, SongWithContent } from '../js/data-types.ts'
import { churchChangeWords } from '../js/library/library-change.ts'
import { formatBeats, type SongMelody } from '../js/score/melody-analysis.ts'
import { t } from '../js/text.ts'
import { formatSetlistDate, getWeeksAgo } from '../js/utils/date-utils.ts'
import { rangeBadge, rangeBadgeStyles } from './range-badge.ts'
import { rangePickers } from './range-pickers.ts'
import { buttonStyles } from './shared-styles.ts'
import { renderSourceTags, tagStyles } from './version-name.ts'

/**
 * The person set the song's melody range, or took it away (null). `key` is the key the range is
 * in: the chart's own. The dialog saves it.
 */
export class SongRangeChangeEvent extends Event {
  static readonly type = 'song-info:range-change'
  readonly songUuid: string
  readonly range: NoteRange | null
  readonly key: string
  constructor(songUuid: string, range: NoteRange | null, key: string) {
    super(SongRangeChangeEvent.type, { bubbles: true, composed: true })
    this.songUuid = songUuid
    this.range = range
    this.key = key
  }
}

/**
 * SongInfo Component
 *
 * Displays detailed information about a song including metadata and usage history.
 * It doesn't show the title: song-info-dialog shows that as its heading.
 *
 * Properties:
 * @property {Object} song - Song data object
 * @property {Array} appearances - The times this version of the song was played
 * @property {Number} songPlays - How many times the song was, whichever version of it
 *
 * Events:
 */
/** A time the song was played in a setlist */
export interface Appearance {
  setlistId: string
  date: string
  playedInKey: string | null
  leader: string
  setlistName: string
}

export class SongInfo extends LitElement {
  static override properties = {
    song: { type: Object, attribute: false },
    badge: { attribute: false },
    appearances: { type: Array, attribute: false },
    songPlays: { attribute: false },
    loading: { type: Boolean },
    melody: { attribute: false },
    church: { type: String },
    _editingRange: { state: true },
    _low: { state: true },
    _high: { state: true },
  }

  declare song: SongWithContent | null
  /** Whether the version is SongSelect's, or made from what is (version-views.ts) */
  declare badge: Badge | null
  declare appearances: Appearance[]
  declare songPlays: number
  declare loading: boolean
  /** The range, and the beats on its ends, from the song's melody (the chart's own range wins) */
  declare melody: SongMelody | null
  /** The church whose song a new range changes, '' for none (library-change.ts): said while it is being set */
  declare church: string
  /** The melody range's pickers are open, with these notes (MIDI numbers) */
  declare _editingRange: boolean
  declare _low: number
  declare _high: number

  static override styles = [
    buttonStyles,
    rangeBadgeStyles,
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
    }

    .song-info-container {
      display: flex;
      flex-direction: column;
      gap: 2rem;
    }

    .modal-columns-container {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 3rem;
    }

    @media (max-width: 768px) {
      .modal-columns-container {
        grid-template-columns: 1fr;
      }
    }

    .modal-left-column,
    .modal-right-column {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .modal-info-item {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .modal-info-label {
      font-size: var(--font-ui);
      color: var(--text-secondary, #5f6b6d);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-weight: 600;
    }

    .modal-info-value {
      font-size: var(--font-ui-small);
      color: var(--text-color, #2c3e50);
      font-weight: 500;
    }

    .all-plays,
    .never {
      margin: 0.2rem 0 0;
      font-size: var(--font-ui-small);
      color: var(--text-secondary, #5f6b6d);
    }

    .modal-appearances-title {
      font-size: var(--font-ui);
      color: var(--text-secondary, #5f6b6d);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-weight: 600;
      margin-bottom: 0.5rem;
    }

    .modal-appearances-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .modal-appearance-item {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      padding: 0.75rem;
      background-color: var(--bg-secondary, #f8f9fa);
      border-radius: 6px;
      border-left: 3px solid var(--color-primary, #2477ad);
    }

    .appearance-date {
      font-size: var(--font-ui);
      color: var(--text-color, #2c3e50);
      font-weight: 500;
    }

    .appearance-relative {
      font-size: var(--font-ui-small);
      color: var(--text-secondary, #5f6b6d);
    }

    .appearance-meta {
      font-size: var(--font-ui);
      color: var(--text-secondary, #5f6b6d);
      margin-top: 0.3rem;
    }

    .modal-ccli {
      margin-top: 2rem;
      padding-top: 2rem;
      border-top: 1px solid var(--border-color, #ecf0f1);
    }

    .source {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 0.5rem;
    }

    .ccli-link {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      color: var(--button-bg, #2477ad);
      text-decoration: none;
      font-size: var(--font-ui-small);
      transition: color 0.2s;
    }

    .ccli-link:hover {
      color: var(--color-info, #2980b9);
      text-decoration: underline;
    }

    .songselect-logo {
      height: 16px;
      width: auto;
      vertical-align: middle;
    }

    .ccli-trailer {
      margin-top: 1.5rem;
      padding: 1rem;
      background-color: var(--bg-secondary, #f8f9fa);
      border-radius: 6px;
      font-size: var(--font-ui);
      color: var(--text-secondary, #5f6b6d);
      white-space: pre-line;
      line-height: 1.6;
    }

    .loading {
      text-align: center;
      padding: 2rem;
      color: var(--text-secondary, #5f6b6d);
    }

    .empty {
      text-align: center;
      padding: 2rem;
      color: var(--text-secondary, #5f6b6d);
      font-style: italic;
    }

    .range-editor {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;
    }

    .range-picker {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      font-size: var(--font-ui-small);
    }

    .range-picker select {
      min-height: 2.5rem;
      padding: 0 0.5rem;
      font: inherit;
      font-size: var(--font-ui);
    }

    /* (the danger colour, mixed toward the text colour: it reads on the light page and on the dark) */
    .range-error {
      color: color-mix(in srgb, var(--color-danger, #e74c3c) 65%, var(--text-color, #1a1a1a));
    }

    /* the range's lines: a badge and its words sit level with the text */
    .range-line {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .range-line .range-badge {
      width: 1.5rem;
      height: 1.5rem;
    }

  `,
  ]

  /** How notes are named (docs/TRANSPOSING.md), as the page's display preferences have it, kept current */
  #display = new ContextConsumer(this, { context: displayPreferencesContext, subscribe: true })
  get #names(): NoteNames {
    /* v8 ignore next -- the page provides it as soon as display-preferences loads, which this imports */
    return this.#display.value?.noteNames ?? 'scale'
  }

  constructor() {
    super()
    this.song = null
    this.melody = null
    this.church = ''
    this.badge = null
    this.appearances = []
    this.songPlays = 0
    this.loading = false
    this._editingRange = false
    this._low = 62
    this._high = 74
  }

  override willUpdate(changed: Map<string, unknown>): void {
    // (another song, or the song saved: the pickers shut)
    if (changed.has('song')) this._editingRange = false
  }

  override render() {
    if (this.loading) {
      return html`<div class="loading">${t('status-song-info-loading')}</div>`
    }

    if (!this.song) {
      return html`<div class="empty">${t('status-song-info-none')}</div>`
    }

    const stats = this.calculateAppearanceStats()
    const recentAppearances = this.getRecentAppearances()
    const hasOthers = this.songPlays > stats.totalAppearances

    return html`
      <div class="song-info-container">
        <div class="modal-columns-container">
          <!-- Left column: Metadata -->
          <div class="modal-left-column">
            <div class="modal-info-item">
              <div class="modal-info-label">${t('song-info-source')}</div>
              <div class="modal-info-value source">${renderSourceTags(this.badge, this.song)}</div>
            </div>
            ${
              this.song.artist
                ? html`
                  <div class="modal-info-item">
                    <div class="modal-info-label">${t('song-info-artist')}</div>
                    <div class="modal-info-value">${this.song.artist}</div>
                  </div>
                `
                : ''
            }
            ${
              this.song.arranger
                ? html`
                  <div class="modal-info-item">
                    <div class="modal-info-label">${t('song-info-arranger')}</div>
                    <div class="modal-info-value">${this.song.arranger}</div>
                  </div>
                `
                : ''
            }
            ${
              this.song.metadata?.key
                ? html`
                  <div class="modal-info-item">
                    <div class="modal-info-label">${t('song-info-key-tempo')}</div>
                    <div class="modal-info-value">
                      ${
                        this.song.metadata.tempo
                          ? t('song-info-key-and-tempo', {
                              key: this.song.metadata.key,
                              tempo: this.song.metadata.tempo,
                            })
                          : t('song-info-key', { key: this.song.metadata.key })
                      }
                    </div>
                  </div>
                `
                : ''
            }
            ${this._renderRange()}
            ${
              this.song.metadata?.timeSignature
                ? html`
                  <div class="modal-info-item">
                    <div class="modal-info-label">${t('song-info-time-signature')}</div>
                    <div class="modal-info-value">${this.song.metadata.timeSignature}</div>
                  </div>
                `
                : ''
            }
            ${
              this.song.metadata?.copyright && !this._copyrightIsInTrailer()
                ? html`
                  <div class="modal-info-item">
                    <div class="modal-info-label">${t('song-info-copyright')}</div>
                    <div class="modal-info-value">${this.song.metadata.copyright}</div>
                  </div>
                `
                : ''
            }
            ${
              stats.totalAppearances > 0 || hasOthers
                ? html`
                  <div class="modal-info-item">
                    <div class="modal-info-label">${t('song-info-played')}</div>
                    <div class="modal-info-value">${stats.totalAppearances}</div>
                    ${hasOthers ? html`<div class="all-plays">${t('song-info-played-song', { count: this.songPlays })}</div>` : ''}
                  </div>
                `
                : ''
            }
          </div>

          <!-- Right column: Recent appearances -->
          <div class="modal-right-column">
            ${
              recentAppearances.length > 0
                ? html`
                  <div class="modal-appearances-title">${t('song-info-recent')}</div>
                  <div class="modal-appearances-list">
                    ${recentAppearances.map(
                      appearance => html`
                        <div class="modal-appearance-item">
                          <span class="appearance-date">${appearance.formattedDate}</span>
                          <span class="appearance-relative">${appearance.weeksAgo}</span>
                          ${this._renderAppearanceMeta(appearance)}
                        </div>
                      `
                    )}
                  </div>
                `
                : hasOthers
                  ? html`
                    <div class="modal-appearances-title">${t('song-info-recent')}</div>
                    <p class="never">${t('song-info-never-played')}</p>
                  `
                  : ''
            }
          </div>
        </div>

        <!-- CCLI section -->
        ${this._renderCCLI()}
      </div>
    `
  }

  /**
   * The melody's range (docs/RANGE.md): the lowest and highest note in the chart's key, how it
   * fits voices as written, and how wide it is. It is the song's, so it is the same whatever key
   * it is played in: the key picker is where a key's fit is looked at. Written pitch: men sing it
   * an octave down.
   *
   * It can be set here, for a song with no lead sheet or to correct what one gave. It is not
   * behind edit mode: it changes the song's chart, not the setlist, and a person is able to.
   */
  _renderRange() {
    const range = this.melody?.range ?? rangeOfMetadata(this.song?.parsed?.metadata)
    const chartKey = this.song?.parsed?.metadata?.key
    // the key the notes are in: the chart's, or for a chart with no key the record's (which it is given)
    const key = chartKey || this.song?.key || this.song?.originalKey || ''
    if (this._editingRange && key) return this._renderRangeEditor(range, key)
    if (!range) {
      return key
        ? html`
          <div class="modal-info-item">
            <div class="modal-info-label">${t('song-info-range')}</div>
            <div class="modal-info-value range-line">
              <span>${t('song-info-range-none')}</span>
              <button class="btn" type="button" @click=${() => this._editRange(range)}>${t('song-info-range-add')}</button>
            </div>
          </div>
        `
        : ''
    }
    const span = rangeSpan(range, key)
    // (the range is kept as it was read, and used in the octave nearest the green, as the key picker does)
    const used = octaveNearGreen(range)
    const note = describeRange(rangeStatus(used))
    const octaves = (used.low - range.low) / 12
    return html`
      <div class="modal-info-item">
        <div class="modal-info-label">${t('song-info-range')}</div>
        <div class="modal-info-value range-line">
          <span>${noteName(range.low, key, this.#names)}–${noteName(range.high, key, this.#names)}${chartKey ? ` ${t('song-info-range-in-key', { key: chartKey })}` : ''}</span>
          ${chartKey ? html`${rangeBadge(note)}<span>${note.words || t('range-in-range')}${octaves ? `, ${t(octaves < 0 ? 'song-info-octaves-lower' : 'song-info-octaves-higher', { count: Math.abs(octaves) })}` : ''}</span>` : ''}
          ${key ? html`<button class="btn" type="button" @click=${() => this._editRange(range)}>${t('song-info-range-edit')}</button>` : ''}
        </div>
        <div class="modal-info-value">
          ${t('song-info-range-width', { notes: span.notes, semitones: span.semitones })}
        </div>
        ${this._renderExtremes(key)}
      </div>
    `
  }

  /** How long the song sits on its highest and lowest notes, in beats (quarter notes) over the whole song as played */
  _renderExtremes(key: string) {
    const extremes = this.melody?.extremes
    if (!extremes || !key) return ''
    const line = (messageId: string, midi: number, beats: number) =>
      t(messageId, {
        note: noteName(midi, this.melody?.rangeKey || key, this.#names),
        shown: formatBeats(beats),
        beats,
      })
    return html`
      <div class="modal-info-value">
        ${line('song-info-highest', extremes.high, extremes.highBeats)}; ${line('song-info-lowest', extremes.low, extremes.lowBeats)}
      </div>
    `
  }

  _editRange(range: NoteRange | null): void {
    // (a song with none starts at a comfortable octave: D4 to D5)
    this._low = range?.low ?? 62
    this._high = range?.high ?? 74
    this._editingRange = true
  }

  /** Two pickers of notes (named as the key names them), to set the range, change it or take it away */
  _renderRangeEditor(range: NoteRange | null, key: string) {
    const wrong = this._low > this._high
    return html`
      <div class="modal-info-item">
        <div class="modal-info-label">${t('song-info-range')}</div>
        <div class="range-editor">
          ${rangePickers(
            key,
            this._low,
            this._high,
            midi => (this._low = midi),
            midi => (this._high = midi),
            this.#names
          )}
        </div>
        <div class="modal-info-value">${t('import-range-note', { key })}</div>
        ${this.church ? html`<div class="modal-info-value library">${churchChangeWords(this.church)}</div>` : ''}
        ${wrong ? html`<div class="range-error" role="alert">${t('import-range-wrong')}</div>` : ''}
        <div class="range-line">
          <button
            class="btn primary"
            type="button"
            ?disabled=${wrong}
            @click=${() => this._saveRange({ low: this._low, high: this._high }, key)}
          >
            ${t('action-save')}
          </button>
          <button class="btn" type="button" @click=${() => (this._editingRange = false)}>${t('action-cancel')}</button>
          ${
            range
              ? html`<button class="btn" type="button" @click=${() => this._saveRange(null, key)}>${t('action-remove')}</button>`
              : ''
          }
        </div>
      </div>
    `
  }

  _saveRange(range: NoteRange | null, key: string): void {
    this._editingRange = false
    if (this.song) this.dispatchEvent(new SongRangeChangeEvent(this.song.uuid, range, key))
  }

  _renderAppearanceMeta(appearance: { leader?: string; playedInKey?: string | null }) {
    const metaParts: string[] = []
    if (appearance.leader) {
      metaParts.push(appearance.leader)
    }
    const keyPlayed = appearance.playedInKey || this.song?.metadata?.key
    if (keyPlayed) {
      metaParts.push(t('song-info-key', { key: keyPlayed }))
    }

    if (metaParts.length > 0) {
      return html`<span class="appearance-meta">${metaParts.join(' • ')}</span>`
    }
    return ''
  }

  /** Whether the CCLI trailer already says the copyright, so the Copyright line would repeat it */
  _copyrightIsInTrailer(): boolean {
    const plain = (text: string) =>
      text
        .replace(/©|\(c\)/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    const copyright = plain(this.song?.metadata?.copyright ?? '')
    return Boolean(copyright) && plain(this.song?.metadata?.ccliTrailer ?? '').includes(copyright)
  }

  _renderCCLI() {
    const metadata = this.song?.metadata
    const ccliNumber = metadata?.ccli || metadata?.ccliSongNumber || this.song?.ccliNumber
    const ccliTrailer = metadata?.ccliTrailer

    if (!ccliNumber && !ccliTrailer) {
      return ''
    }

    return html`
      <div class="modal-ccli">
        ${
          ccliNumber
            ? html`
              <div class="modal-info-item">
                <div class="modal-info-label">${t('song-info-ccli')}</div>
                <div class="modal-info-value">
                  ${ccliNumber}
                  <a
                    href="https://songselect.ccli.com/songs/${ccliNumber}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="ccli-link"
                  >
                    <img
                      src="https://songselect.ccli.com/favicon.ico"
                      alt=${t('song-info-songselect')}
                      class="songselect-logo"
                    />
                    ${t('song-info-view')}
                  </a>
                </div>
              </div>
            `
            : ''
        }
        ${ccliTrailer ? html` <div class="ccli-trailer">${ccliTrailer}</div> ` : ''}
      </div>
    `
  }

  calculateAppearanceStats() {
    if (!this.appearances || this.appearances.length === 0) {
      return {
        totalAppearances: 0,
        last12MonthsAppearances: 0,
        lastPlayedDate: null,
      }
    }

    const totalAppearances = this.appearances.length

    // Calculate date 12 months ago
    const twelveMonthsAgo = new Date()
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12)

    // Filter appearances in last 12 months
    const last12MonthsAppearances = this.appearances.filter(appearance => {
      const appearanceDate = new Date(appearance.date)
      return appearanceDate >= twelveMonthsAgo
    }).length

    // Find most recent appearance date
    const sortedAppearances = [...this.appearances].sort((a, b) => b.date.localeCompare(a.date))
    const lastPlayedDate = sortedAppearances[0].date

    return {
      totalAppearances,
      last12MonthsAppearances,
      lastPlayedDate,
    }
  }

  getRecentAppearances() {
    if (!this.appearances || this.appearances.length === 0) {
      return []
    }

    // Sort by date (most recent first) and take the last 3 appearances
    return this.appearances
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 3)
      .map(appearance => ({
        date: appearance.date,
        formattedDate: this._formatDate(appearance.date),
        weeksAgo: getWeeksAgo(appearance.date),
        playedInKey: appearance.playedInKey,
        leader: appearance.leader,
      }))
  }

  _formatDate(dateStr: string): string {
    return formatSetlistDate(dateStr, 'long')
  }
}

// Define the custom element
customElements.define('song-info', SongInfo)

declare global {
  interface HTMLElementTagNameMap {
    'song-info': SongInfo
  }
}

declare global {
  interface GlobalEventHandlersEventMap {
    [SongRangeChangeEvent.type]: SongRangeChangeEvent
  }
}
