import { css, html, LitElement, nothing } from 'lit'
import { goTo } from '../js/app/navigation.ts'
import { lineDifferences } from '../js/chart/line-diff.ts'
import { givenName } from '../js/library/variant-name.ts'
import { LibraryClashChanged } from '../js/sync/library-song-sync.ts'
import {
  type ClashListItem,
  type ClashPageData,
  chooseClash,
  listClashes,
  loadClash,
} from '../js/sync/song-clash-page.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import './chart-diff.ts'
import { buttonStyles } from './shared-styles.ts'

type Phase = 'loading' | 'ready' | 'working' | 'none' | 'failed'

/** How many of the lines that differ are shown of each side: the rest are counted, and the whole charts are one press away */
const MOST_LINES_SHOWN = 8

/** One line of the details that differ: what it is, and what each side has */
interface Difference {
  field: string
  device: string
  other: string
}

/** Where a song came from, in words: the few origins the app knows, and any other as it is */
function originLabel(origin: string | null): string {
  switch (origin) {
    case 'songselect':
      return t('song-clash-origin-songselect')
    case 'songselect-lead-sheet':
      return t('song-clash-origin-lead-sheet')
    case 'manual':
    case 'paste':
      return t('song-clash-origin-typed')
    case 'file':
      return t('song-clash-origin-file')
    default:
      return origin || t('song-clash-nothing')
  }
}

/** The details of a song that differ between this device and the library: not the chart, which is shown on its own */
function differences(data: ClashPageData): Difference[] {
  const { device, other } = data
  const yesNo = (value: boolean) => (value ? t('song-clash-yes') : t('song-clash-no'))
  const text = (value: string | null) => value || t('song-clash-nothing')
  const rows: Difference[] = []
  if (device.title !== other.title)
    rows.push({ field: t('song-clash-field-title'), device: device.title, other: other.title })
  if (device.key !== other.key)
    rows.push({
      field: t('song-clash-field-key'),
      device: text(device.key),
      other: text(other.key),
    })
  if (givenName(device) !== givenName(other))
    rows.push({ field: t('song-clash-field-variant'), device: text(givenName(device)), other: text(givenName(other)) }) // biome-ignore format: one line
  if (device.isDefault !== other.isDefault)
    rows.push({ field: t('song-clash-field-default'), device: yesNo(device.isDefault), other: yesNo(other.isDefault) }) // biome-ignore format: one line
  if (device.origin !== other.origin)
    rows.push({ field: t('song-clash-field-origin'), device: originLabel(device.origin), other: originLabel(other.origin) }) // biome-ignore format: one line
  return rows
}

/**
 * The page where the person chooses between the two versions of a song that was changed in two places, on this device and in
 * the library (docs/SONG_CLASH.md): `<song-clash uuid="…">` for one song, and with no `uuid` the list of the songs that are
 * waiting for a choice. Each side is named by where it is ("this device", "your library"), and the choice that cannot be undone,
 * discarding what was changed on this device, says so on its own button.
 *
 * What it reads and does are properties (`load`, `choose`, `list`), which are the app's by default: so that it is tested, and
 * photographed, with a song that clashes and no library.
 */
export class SongClash extends LitElement {
  static override properties = {
    uuid: { type: String },
    load: { attribute: false },
    choose: { attribute: false },
    list: { attribute: false },
    _phase: { state: true },
    _data: { state: true },
    _discard: { state: true },
    _items: { state: true },
  }

  declare uuid: string
  declare load: (uuid: string) => Promise<ClashPageData | undefined>
  declare choose: (
    data: ClashPageData,
    resolution: { choice: 'device' | 'library'; keepDevice: boolean }
  ) => Promise<void>
  declare list: () => Promise<ClashListItem[]>
  declare _phase: Phase
  declare _data: ClashPageData | null
  /** Whether what was changed on this device is to be dropped, and not kept as another version of the song */
  declare _discard: boolean
  declare _items: ClashListItem[]

  constructor() {
    super()
    this.uuid = ''
    this.load = loadClash
    this.choose = chooseClash
    this.list = listClashes
    this._phase = 'loading'
    this._data = null
    this._discard = false
    this._items = []
  }

  static override styles = [
    buttonStyles,
    css`
      :host {
        display: block;
        max-width: 46rem;
        margin: 0 auto;
        padding: 1rem;
        box-sizing: border-box;
      }
      h2 {
        margin: 0 0 0.5rem;
        font-size: var(--font-ui-large, 1.25rem);
        line-height: 1.25;
      }
      p {
        margin: 0 0 1rem;
        line-height: 1.4;
      }
      .intro,
      .text,
      .none,
      .failed {
        color: var(--text-secondary);
      }
      details {
        margin-bottom: 1.25rem;
      }
      summary {
        display: list-item;
        list-style-position: inside;
        padding: 0.7rem 0;
        min-height: 44px;
        box-sizing: border-box;
        cursor: pointer;
        color: var(--link-color, #2477ad);
      }
      details chart-diff {
        margin-top: 0.5rem;
      }
      .lines {
        margin-bottom: 0.9rem;
        padding: 0.5rem 0.75rem;
        border-left: 4px solid var(--border-color);
        border-radius: 4px;
        background: var(--tint, rgba(0, 0, 0, 0.04));
      }
      .lines.device {
        border-left-color: var(--color-info, #2477ad);
      }
      .lines.library {
        border-left-color: var(--color-warning, #b24a00);
      }
      .lines h3 {
        margin: 0 0 0.35rem;
        font-size: var(--font-ui-small, 0.9rem);
        color: var(--text-secondary);
      }
      .lines pre {
        margin: 0;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: var(--font-ui-small, 0.9rem);
        line-height: 1.4;
      }
      .lines .more {
        margin: 0.35rem 0 0;
        font-size: var(--font-ui-small, 0.9rem);
        color: var(--text-secondary);
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 1.25rem;
        font-size: var(--font-ui-small, 0.9rem);
      }
      th,
      td {
        text-align: left;
        padding: 0.45rem 0.5rem;
        border-bottom: 1px solid var(--border-color);
        vertical-align: top;
        overflow-wrap: anywhere;
      }
      thead th {
        color: var(--text-secondary);
        font-weight: 600;
      }
      tbody th {
        font-weight: 600;
        width: 28%;
      }
      .choice {
        margin-bottom: 1.5rem;
        padding: 0.9rem;
        border: 1px solid var(--border-color);
        border-radius: 8px;
      }
      .choice .btn {
        width: 100%;
        margin-bottom: 0.6rem;
        text-align: center;
      }
      .choice p {
        margin-bottom: 0.6rem;
      }
      fieldset {
        margin: 0;
        padding: 0;
        border: 0;
      }
      legend {
        padding: 0;
        margin-bottom: 0.4rem;
        color: var(--text-secondary);
      }
      .radio {
        display: flex;
        gap: 0.6rem;
        align-items: flex-start;
        padding: 0.4rem 0;
        min-height: 44px;
        line-height: 1.35;
        cursor: pointer;
      }
      .radio input {
        margin-top: 0.2rem;
        width: 1.1rem;
        height: 1.1rem;
        flex: none;
      }
      .warning {
        margin: 0.5rem 0 0;
        padding: 0.6rem 0.75rem;
        border-left: 4px solid var(--color-danger, #e74c3c);
        background: color-mix(in srgb, var(--color-danger, #e74c3c) 10%, transparent);
        border-radius: 4px;
      }
      .later {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        color: var(--link-color, #2477ad);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      li {
        border-bottom: 1px solid var(--border-color);
      }
      li a {
        display: block;
        padding: 0.8rem 0.25rem;
        color: var(--link-color, #2477ad);
      }
      li .where {
        display: block;
        color: var(--text-secondary);
        font-size: var(--font-ui-small, 0.9rem);
      }
    `,
  ]

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('uuid')) void this._start()
  }

  async _start(): Promise<void> {
    this._phase = 'loading'
    this._discard = false
    try {
      if (!this.uuid) {
        this._items = await this.list()
        this._phase = 'ready'
        return
      }
      this._data = (await this.load(this.uuid)) ?? null
      this._phase = this._data ? 'ready' : 'none'
    } catch {
      this._phase = 'failed'
    }
  }

  /** The person's choice: made over the version they were shown, and then they are taken to the song */
  async _choose(data: ClashPageData, choice: 'device' | 'library'): Promise<void> {
    const keepDevice = !this._discard
    const keepsChart = choice === 'library' && keepDevice && data.device.chart !== data.other.chart
    this._phase = 'working'
    try {
      await this.choose(data, { choice, keepDevice })
    } catch (error) {
      if (error instanceof LibraryClashChanged) {
        // (the library has changed since it was read: what there is now is shown, to choose over)
        toast(error.message)
        await this._start()
        return
      }
      this._phase = 'ready'
      toast(t('song-clash-choice-failed'), {
        kind: 'error',
        details: errorMessage(error),
        action: { label: t('action-try-again'), run: () => void this._choose(data, choice) },
      })
      return
    }
    const done =
      choice === 'device'
        ? 'song-clash-done-device'
        : keepsChart
          ? 'song-clash-done-library-kept'
          : 'song-clash-done-library'
    toast(t(done, { title: data.title, library: data.library }))
    void goTo(`/songs/${encodeURIComponent(data.uuid)}`)
  }

  override render() {
    if (!this.uuid) return this._renderList()
    switch (this._phase) {
      case 'loading':
        return html`<p class="intro" role="status">${t('song-clash-loading')}</p>`
      case 'failed':
        return html`<p class="failed" role="alert">${t('song-clash-failed')}</p>${this._back()}`
      case 'none':
        return html`<p class="none">${t('song-clash-none')}</p>${this._back()}`
      default:
        return this._renderChoice(this._data as ClashPageData)
    }
  }

  _back() {
    return html`<a class="later" href="/songs/${encodeURIComponent(this.uuid)}">${t('song-clash-back')}</a>`
  }

  _renderList() {
    if (this._phase === 'loading')
      return html`<p class="intro" role="status">${t('song-clash-loading')}</p>`
    if (this._phase === 'failed')
      return html`<p class="failed" role="alert">${t('song-clash-failed')}</p>`
    return html`
      <h2>${t('song-clash-list-heading')}</h2>
      ${
        this._items.length
          ? html`<ul>${this._items.map(
              item =>
                html`<li><a href="/songs/${encodeURIComponent(item.uuid)}?clash">${t('song-clash-list-item', { title: item.title })}<span class="where">${item.library}</span></a></li>`
            )}</ul>`
          : html`<p class="none">${t('song-clash-list-empty')}</p>`
      }
    `
  }

  /** What is different in the chart, and the two whole charts behind a button: the choice is not a scroll through a song away */
  _renderChartDifferences(data: ClashPageData) {
    const library = data.library
    const { onlyInFirst, onlyInSecond } = lineDifferences(data.device.chart, data.other.chart)
    const group = (heading: string, lines: string[], side: string) =>
      lines.length
        ? html`<section class="lines ${side}">
            <h3>${heading}</h3>
            <pre>${lines.slice(0, MOST_LINES_SHOWN).join('\n')}</pre>
            ${
              lines.length > MOST_LINES_SHOWN
                ? html`<p class="more">${t('song-clash-lines-more', { count: lines.length - MOST_LINES_SHOWN })}</p>`
                : nothing
            }
          </section>`
        : nothing
    return html`
      ${group(t('song-clash-lines-device'), onlyInFirst, 'device')}
      ${group(t('song-clash-lines-library', { library }), onlyInSecond, 'library')}
      <details>
        <summary>${t('song-clash-show-charts')}</summary>
        <chart-diff
          .charts=${[data.device.chart, data.other.chart]}
          .keys=${[data.device.key, data.other.key]}
          .labels=${[
            { heading: t('song-clash-on-device'), detail: '' },
            { heading: t('song-clash-in-library', { library }), detail: '' },
          ]}
        ></chart-diff>
      </details>
    `
  }

  _renderChoice(data: ClashPageData) {
    const working = this._phase === 'working'
    const chartDiffers = data.device.chart !== data.other.chart
    const rows = differences(data)
    const library = data.library
    return html`
      <h2>${t('song-clash-heading', { title: data.title })}</h2>
      <p class="intro">${t('song-clash-intro', { library })}</p>
      ${chartDiffers ? this._renderChartDifferences(data) : nothing}
      ${
        rows.length
          ? html`<table>
              <thead>
                <tr>
                  <td></td>
                  <th scope="col">${t('song-clash-on-device')}</th>
                  <th scope="col">${t('song-clash-in-library', { library })}</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map(
                  row =>
                    html`<tr><th scope="row">${row.field}</th><td>${row.device}</td><td>${row.other}</td></tr>`
                )}
              </tbody>
            </table>`
          : nothing
      }
      ${
        data.canSend
          ? html`<section class="choice">
              <button class="btn primary" ?disabled=${working} @click=${() => this._choose(data, 'device')}>
                ${t('song-clash-use-device')}
              </button>
              <p class="text">${t('song-clash-use-device-text', { library })}</p>
            </section>`
          : nothing
      }
      <section class="choice">
        <button
          class="btn ${this._discard && chartDiffers ? 'danger' : 'primary'}"
          ?disabled=${working}
          @click=${() => this._choose(data, 'library')}
        >
          ${
            this._discard && chartDiffers
              ? t('song-clash-discard-and-use-library', { library })
              : t('song-clash-use-library', { library })
          }
        </button>
        ${
          chartDiffers
            ? html`<fieldset>
                <legend>${t('song-clash-use-library-text')}</legend>
                <label class="radio">
                  <input type="radio" name="keep" .checked=${!this._discard} ?disabled=${working}
                    @change=${() => {
                      this._discard = false
                    }} />
                  <span>${t('song-clash-keep')}</span>
                </label>
                <label class="radio">
                  <input type="radio" name="keep" .checked=${this._discard} ?disabled=${working}
                    @change=${() => {
                      this._discard = true
                    }} />
                  <span>${t('song-clash-discard')}</span>
                </label>
                ${
                  this._discard
                    ? html`<p class="warning" role="alert">${t('song-clash-discard-warning', { title: data.title })}</p>`
                    : nothing
                }
              </fieldset>`
            : html`<p class="text">${t('song-clash-use-library-text-details')}</p>`
        }
      </section>
      <a class="later" href="/songs/${encodeURIComponent(data.uuid)}">${t('song-clash-later')}</a>
    `
  }
}
customElements.define('song-clash', SongClash)

declare global {
  interface HTMLElementTagNameMap {
    'song-clash': SongClash
  }
}
