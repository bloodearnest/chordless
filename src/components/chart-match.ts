import { css, html, LitElement, nothing, type PropertyValues } from 'lit'
import { goTo } from '../js/app/navigation.ts'
import type { Setlist, SongRecord } from '../js/data-types.ts'
import type { ChordlessDB } from '../js/db.ts'
import type { ImportedSong } from '../js/import/email-setlist.ts'
import type { SongMatch } from '../js/import/import-plan.ts'
import { addToSetlist } from '../js/import/save-waiting.ts'
import { startingKey } from '../js/import/starting-key.ts'
import { songSelectLink } from '../js/library/songselect-link.ts'
import { rich } from '../js/rich-text.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { formatSetlistDate, toLocalDateString } from '../js/utils/date-utils.ts'
import { errorMessage } from '../js/utils/errors.ts'
import { buttonStyles, fieldStyles } from './shared-styles.ts'

/** A PDF chart that somebody sent (a leader's, from a chat), and the song of the library it is */
export interface MatchedChart {
  song: ImportedSong
  match: SongMatch
}

/**
 * What a PDF chart is of, for one that is no lead sheet (docs/EMAIL_IMPORT.md, "A PDF shared to the app"): the library's song, to open or to
 * add to a setlist in the chart's key; the songs it may be, for the person to say; or where to find it on SongSelect. The PDF is not kept.
 *
 * Usage:
 *   <chart-match .chart=${matched} .db=${db}></chart-match>
 */
export class ChartMatch extends LitElement {
  static override properties = {
    chart: { attribute: false },
    db: { attribute: false },
    _found: { state: true },
    _setlists: { state: true },
    _setlistId: { state: true },
  }

  declare chart: MatchedChart | null
  declare db: ChordlessDB | null
  declare _found: SongRecord | null
  declare _setlists: Setlist[]
  declare _setlistId: string

  static override styles = [
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
        margin-bottom: 1rem;
        padding: 0.75rem 1rem;
        border-left: 4px solid var(--color-info, #2980b9);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-info, #2980b9) 10%, transparent);
        overflow-wrap: anywhere;
      }

      p {
        margin: 0 0 0.5rem;
      }

      a:not(.btn) {
        color: var(--color-primary, #2477ad);
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
      }

      .actions .field {
        flex: 1 1 8rem;
        width: auto;
        min-width: 0;
      }

      .btn {
        padding: 0.5rem 1rem;
        font-size: var(--font-ui-small);
      }
    `,
  ]

  constructor() {
    super()
    this.chart = null
    this.db = null
    this._found = null
    this._setlists = []
    this._setlistId = ''
  }

  override willUpdate(changed: PropertyValues<this>): void {
    const match = this.chart?.match
    if (changed.has('chart') && (match?.kind === 'ccli' || match?.kind === 'title'))
      void this.#use(match.song.uuid)
  }

  async #use(uuid: string): Promise<void> {
    const db = this.db as ChordlessDB
    const today = toLocalDateString(new Date())
    const setlists = (await db.getAllSetlists()).sort((a, b) => b.date.localeCompare(a.date))
    const next = setlists.findLast(({ date }) => date >= today) ?? setlists[0]
    this._setlists = setlists
    this._setlistId = next?.id ?? ''
    this._found = (await db.getSong(uuid)) as SongRecord
  }

  async #add(): Promise<void> {
    const found = this._found as SongRecord
    try {
      const key = startingKey(found.key, this.chart?.song.key)
      await addToSetlist(this.db as ChordlessDB, this._setlistId, [{ song: found, key }])
      void goTo(`/setlist/${this._setlistId}`)
    } catch (error) {
      console.error('[Import] Could not add a chart’s song to a setlist:', error)
      toast(t('toast-import-save-failed', { title: found.title }), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this.#add() },
      })
    }
  }

  override render() {
    if (!this.chart) return nothing
    return this._found ? this.#renderFound(this._found) : this.#renderUnsure(this.chart)
  }

  #renderFound({ title, uuid }: SongRecord) {
    return html`
      <p>${t('chart-match-found', { title })}</p>
      <div class="actions">
        <a class="btn open" href="/songs/${uuid}">${t('add-sheet-open')}</a>
        ${
          this._setlists.length
            ? html`<select
                  class="field"
                  aria-label=${t('import-add-to-setlist')}
                  @change=${(event: Event) => (this._setlistId = (event.target as HTMLSelectElement).value)}
                >
                  ${this._setlists.map(({ id, date, name }) => {
                    const day = formatSetlistDate(date, 'short')
                    return html`<option value=${id} ?selected=${id === this._setlistId}>${name ? `${day} - ${name}` : day}</option>`
                  })}
                </select>
                <button class="btn primary add" @click=${this.#add}>${t('import-add')}</button>`
            : nothing
        }
      </div>
    `
  }

  #renderUnsure({ song, match }: MatchedChart) {
    const candidates = match.kind === 'possible' ? match.candidates : []
    return html`
      <p>${rich('import-unmatched', { title: song.title }, { strong: words => html`<strong>${words}</strong>` })}</p>
      <div class="actions">
        ${candidates.map(({ uuid, title }) => html`<button class="btn use" @click=${() => this.#use(uuid)}>${t('import-use', { title })}</button>`)}
        <a href=${songSelectLink(song)} target="_blank" rel="noopener">${t('import-find')}</a>
      </div>
    `
  }
}
customElements.define('chart-match', ChartMatch)

declare global {
  interface HTMLElementTagNameMap {
    'chart-match': ChartMatch
  }
}
