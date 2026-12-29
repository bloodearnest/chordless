import { Task } from '@lit/task'
import { css, html, LitElement, nothing } from 'lit'
import { workerConnection } from '../js/account/worker-connection.ts'
import { buildUrl } from '../js/app/router.ts'
import { keyOfChart } from '../js/chart/chart-details.ts'
import type { SongRecord, Space } from '../js/data-types.ts'
import { type ChordlessDB, openSpace } from '../js/db.ts'
import type { ChartInfo } from '../js/import/email-setlist.ts'
import { catchUpSource, keepImport } from '../js/import/keep-import.ts'
import { readOfMelody } from '../js/import/lead-sheet.ts'
import { type ImportedSheet, importLeadSheet } from '../js/import/lead-sheet-import.ts'
import { importRoot, keepOnServer, type StagedPdf, stagePdf } from '../js/import/stage-pdf.ts'
import { isLeadSheetVersion } from '../js/library/derived-rows.ts'
import { saveTogether } from '../js/library/library-draft.ts'
import { originOfChart } from '../js/library/library-repair.ts'
import { SONGSELECT } from '../js/library/song-source.ts'
import { normalizeTitle } from '../js/library/song-title.ts'
import { makeDefault } from '../js/library/song-versions.ts'
import { isCcliNumber, songSelectLink } from '../js/library/songselect-link.ts'
import { rich } from '../js/rich-text.ts'
import type { Score } from '../js/score/score.ts'
import { findSong } from '../js/spaces/all-spaces.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage, failedWith } from '../js/utils/errors.ts'
import { buttonStyles, spinnerStyles } from './shared-styles.ts'
import './setlists-on-another.ts'
import './status-message.ts'

/** A song of the library, and its version that has the ChordPro chart a lead sheet goes beside */
interface Found {
  db: ChordlessDB
  space: Space
  chart: SongRecord
  /** It has a lead sheet already */
  has: boolean
}

interface Keys {
  sheet: string
  chart: string
}

/** Thrown to give up what was being saved: nothing of it is then written (`saveTogether`) */
class OtherKeyError extends Error {
  /** The lead sheet's */
  readonly key: string
  constructor(key: string) {
    super('The lead sheet is in another key')
    this.key = key
  }
}

/** Whether a PDF is of this song: by CCLI number where both have one, and else by title */
function isOfSong(pdf: ChartInfo, song: SongRecord): boolean {
  if (isCcliNumber(pdf.ccli) && isCcliNumber(song.ccliNumber)) return pdf.ccli === song.ccliNumber
  return [pdf.title, pdf.textTitle].some(
    title => title && normalizeTitle(title) === normalizeTitle(song.title)
  )
}

/**
 * Add a lead sheet to a song the library has, from its PDF (docs/SONG_VERSIONS.md, "Songs with no lead sheet"): the Worker reads it, and
 * it is put beside the song's own chart, as an import does with one that comes with its chart. A PDF that says it is of another song is
 * asked about first.
 *
 * Usage:
 *   <add-lead-sheet song-uuid="..."></add-lead-sheet>
 */
export class AddLeadSheet extends LitElement {
  static override properties = {
    songUuid: { attribute: 'song-uuid' },
    _online: { state: true },
    _reading: { state: true },
    _error: { state: true },
    _doubt: { state: true },
    _keys: { state: true },
    _added: { state: true },
  }

  /** The uuid of a version of the song */
  declare songUuid: string
  declare _online: boolean
  declare _reading: boolean
  declare _error: string
  /** A PDF that was read, and says it is of another song: held while the person is asked */
  declare _doubt: StagedPdf | null
  /** The last lead sheet is in another key than the song's ChordPro, so it was not added */
  declare _keys: Keys | null
  declare _added: ImportedSheet | null

  /** Stages a PDF with the Worker, which reads it, and makes what was added reach the server (a test gives its own) */
  stage: typeof stagePdf = stagePdf
  keep = keepOnServer

  static override styles = [
    buttonStyles,
    spinnerStyles,
    css`
      :host {
        display: block;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        color: var(--text-color);
      }

      .page {
        max-width: 600px;
        margin: 0 auto;
        padding: 2rem 1rem;
        overflow-wrap: anywhere;
      }

      h2 {
        margin: 0 0 1rem;
        font-size: var(--font-ui);
      }

      p {
        margin: 0 0 1rem;
      }

      a:not(.btn) {
        color: var(--color-primary, #2477ad);
      }

      a.btn {
        text-decoration: none;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        margin-top: 1.5rem;
      }

      .error {
        color: var(--color-danger, #e74c3c);
      }

      .keys {
        margin-bottom: 1rem;
        padding: 0.75rem 1rem;
        border-left: 4px solid var(--color-warning, #f39c12);
        border-radius: 4px;
        background: color-mix(in srgb, var(--color-warning, #f39c12) 12%, transparent);
      }

      .keys p:last-child {
        margin: 0;
      }

      .working {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }

      label:focus-within {
        outline: 2px solid var(--focus-ring, #3498db);
        outline-offset: 2px;
      }

      /* (hidden from sight and not from the keyboard, which the label's button then has) */
      input {
        position: absolute;
        width: 1px;
        height: 1px;
        opacity: 0;
      }
    `,
  ]

  constructor() {
    super()
    this.songUuid = ''
    this._online = navigator.onLine
    this._reading = false
    this._error = ''
    this._doubt = null
    this._keys = null
    this._added = null
  }

  override connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener('online', this.#onNetwork)
    window.addEventListener('offline', this.#onNetwork)
    this.#onNetwork()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    window.removeEventListener('online', this.#onNetwork)
    window.removeEventListener('offline', this.#onNetwork)
  }

  #onNetwork = (): void => {
    this._online = navigator.onLine
  }

  #song = new Task(this, {
    args: () => [this.songUuid],
    task: async ([uuid]): Promise<Found | null> => {
      this._error = ''
      this._doubt = null
      this._keys = null
      this._added = null
      const found = await findSong(uuid)
      if (!found) return null
      const db = await openSpace(found.space.id)
      const versions = await db.getSongVariants(found.song.id)
      const charts = versions.filter(version => !isLeadSheetVersion(version))
      // (the chart a lead sheet is compared with is SongSelect's, where the song has that among its versions)
      const chart =
        charts.find(version => version.importSource === SONGSELECT) ??
        charts.find(version => version.uuid === uuid) ??
        charts[0] ??
        found.song
      const scored = new Set(await db.getScoreUuids())
      const has =
        versions.length > charts.length || versions.some(version => scored.has(version.uuid))
      return { db, space: found.space, chart, has }
    },
  })

  async #chosen(event: Event, found: Found): Promise<void> {
    const input = event.target as HTMLInputElement
    const pdf = input.files?.[0]
    input.value = '' // so choosing the same file again still reads it
    if (!pdf) return
    this._doubt = null
    await this.#working(async () => {
      const staged = await this.stage(
        found.space,
        await pdf.arrayBuffer(),
        pdf.name,
        workerConnection()
      )
      // (a score with nothing sung in it is no lead sheet of a song)
      if (!staged.score || !readOfMelody(staged.score)) this._error = t('add-sheet-unreadable')
      else if (!isOfSong(staged.chart, found.chart)) this._doubt = staged
      else await this.#add(found, staged)
    })
  }

  async #working(run: () => Promise<void>): Promise<void> {
    this._error = ''
    this._keys = null
    this._reading = true
    try {
      await run()
    } catch (error) {
      console.error('[Import] Could not add a lead sheet:', error)
      this._error = failedWith(
        error,
        t('add-sheet-failed', { reason: errorMessage(error) }),
        t('add-sheet-failed-plain')
      )
    } finally {
      this._reading = false
    }
  }

  /**
   * Put the lead sheet beside the song's chart, and have both reach the server. One in another key is not taken, as in an import: the song
   * would be two variants of itself, and its setlists would go on playing the one with no lead sheet (docs/IMPORT_WIZARD.md, "What was decided", 2)
   */
  async #add({ db, space, chart }: Found, staged: StagedPdf): Promise<void> {
    /* v8 ignore next -- a chart that is listed has its text: a song that lost it is compared with nothing, and gets its lead sheet */
    const text = (await db.getChordPro(chart.chordproFileId))?.content ?? ''
    const origin = originOfChart(chart.importSource, text)
    this._doubt = null
    let added: ImportedSheet
    try {
      added = await saveTogether(db, async draft => {
        const song = (await catchUpSource(draft, chart, origin)) ?? chart
        const added = await importLeadSheet(draft, song, text, staged.score as Score)
        if (added.otherKey) throw new OtherKeyError(added.version.key as string)
        return added
      })
    } catch (error) {
      if (!(error instanceof OtherKeyError)) throw error
      this._keys = { sheet: error.key, chart: keyOfChart(text) as string }
      return
    }
    this._added = added
    await keepImport(space.id, new Map([[added.version.uuid, staged.stageId]]), this.keep)
  }

  /** Make the lead sheet the song's default, where another version (a chart of somebody's own) is still that */
  async #makeDefault(found: Found, added: ImportedSheet, uuid: string): Promise<void> {
    try {
      await makeDefault(found.db, uuid)
      this._added = { ...added, version: (await found.db.getSong(uuid)) as SongRecord }
    } catch (error) {
      console.error('[Import] Could not make the lead sheet the default:', error)
      toast(t('toast-version-default-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: {
          label: t('action-try-again'),
          run: () => this.#makeDefault(found, added, uuid),
        },
      })
      return
    }
    await keepImport(found.space.id, new Map(), this.keep)
  }

  override render() {
    return html`<div class="page">
      ${this.#song.render({
        pending: () =>
          html`<status-message state="loading" message=${t('status-songs-loading')}></status-message>`,
        complete: found => (found ? this._renderFound(found) : this._renderNone()),
        error: () => this._renderNone(),
      })}
    </div>`
  }

  private _renderNone() {
    return html`<p>${t('add-sheet-no-song')}</p>${this._renderOn()}`
  }

  private _renderFound(found: Found) {
    if (this._added) return this._renderAdded(this._added, found)
    const heading = html`<h2>${found.chart.title}</h2>`
    if (found.has) {
      return html`${heading}<p>${t('add-sheet-has')}</p>${this._renderOn(found.chart.uuid)}`
    }
    if (!importRoot(found.space)) {
      return html`${heading}<p>${t('add-sheet-nowhere')}</p>${this._renderOn(found.chart.uuid)}`
    }
    if (!this._online) {
      return html`${heading}<p role="status">${t('import-offline')}</p>`
    }
    if (this._reading) {
      return html`${heading}
        <p class="working" role="status">
          <span class="spinner" aria-hidden="true"></span> ${t('import-reading-leadsheet')}
        </p>`
    }
    return html`${heading}
      ${this._error ? html`<p class="error" role="alert">${this._error}</p>` : nothing}
      ${this._keys ? this._renderKeys(this._keys) : nothing}
      ${this._doubt ? this._renderDoubt(found, this._doubt) : this._renderAsk(found)}`
  }

  private _renderChoose(found: Found) {
    return html`<label class="btn choose primary">
      ${t('add-sheet-choose')}
      <input
        type="file"
        accept="application/pdf,.pdf"
        @change=${(event: Event) => this.#chosen(event, found)}
      />
    </label>`
  }

  private _renderKeys({ sheet, chart }: Keys) {
    return html`<div class="keys" role="alert">
      <p>${t('add-sheet-other-key', { sheet, chart })}</p>
      <p>${rich('add-sheet-other-key-either', { sheet, chart }, { link: words => html`<a href="/import-song">${words}</a>` })}</p>
    </div>`
  }

  private _renderAsk(found: Found) {
    const { ccliNumber, title, originalKey } = found.chart
    return html`
      <p>${originalKey ? t('add-sheet-how', { key: originalKey }) : t('add-sheet-how-no-key')}</p>
      <p>
        <a class="find" href=${songSelectLink({ ccli: ccliNumber, title })} target="_blank" rel="noopener"
          >${t('import-find')}</a
        >
      </p>
      <div class="actions">${this._renderChoose(found)}</div>
    `
  }

  private _renderDoubt(found: Found, staged: StagedPdf) {
    return html`
      <p role="alert">
        ${t('add-sheet-other-song', { found: staged.chart.textTitle || staged.chart.title })}
      </p>
      <div class="actions">
        ${this._renderChoose(found)}
        <button
          class="btn anyway"
          type="button"
          @click=${() => this.#working(() => this.#add(found, staged))}
        >
          ${t('add-sheet-anyway')}
        </button>
      </div>
    `
  }

  /** What came of it: whether the two agree, and which of them the song now is */
  private _renderAdded(added: ImportedSheet, found: Found) {
    const compared = added.matches
      ? t('import-line-sheet-matches')
      : t('import-line-sheet-differs', { sections: added.differing.join(', ') })
    const version = added.version as SongRecord
    return html`
      <h2 role="status">${t('add-sheet-done', { title: found.chart.title })}</h2>
      <p>${compared}</p>
      ${added.both ? html`<p>${t(version.isDefault ? 'import-sheet-default' : 'import-sheet-not-default')}</p>` : nothing}
      ${
        added.both && !version.isDefault
          ? html`<button
              class="btn make-default"
              type="button"
              @click=${() => this.#makeDefault(found, added, version.uuid)}
            >
              ${t('import-sheet-make-default')}
            </button>`
          : nothing
      }
      <setlists-on-another .songId=${version.id} .db=${found.db} .versions=${[version, found.chart]}></setlists-on-another>
      ${this._renderOn(version.uuid)}
    `
  }

  /** The ways on: to the next song with no lead sheet, and to this one */
  private _renderOn(songUuid?: string) {
    return html`<div class="actions">
      <a class="btn primary back" href=${buildUrl({ name: 'songs', noLeadSheet: true })}>${t('add-sheet-back')}</a>
      ${songUuid ? html`<a class="btn open" href=${buildUrl({ name: 'songs', songUuid })}>${t('add-sheet-open')}</a>` : nothing}
    </div>`
  }
}
customElements.define('add-lead-sheet', AddLeadSheet)

declare global {
  interface HTMLElementTagNameMap {
    'add-lead-sheet': AddLeadSheet
  }
}
