import { css, html, LitElement, nothing } from 'lit'
import { appUpdate } from '../js/app/app-update.ts'
import { currentSupportInfo, emailBody, emailLink, type SupportInfo } from '../js/app/contact.ts'
import type { Setlist, Space } from '../js/data-types.ts'
import { rich } from '../js/rich-text.ts'
import { getTelemetryPreference } from '../js/settings/preferences.ts'
import { withSpace } from '../js/spaces/all-spaces.ts'
import { bySpaceAge, defaultSpaceOf } from '../js/spaces/default-space.ts'
import { listSpaces } from '../js/spaces/space.ts'
import type { LowPower } from '../js/speed-test/report.ts'
import {
  type FinishedTest,
  runSpeedTest,
  type SpeedTestRequest,
  takeFinishedTest,
} from '../js/speed-test/setlist-run-app.ts'
import { t } from '../js/text.ts'
import { setlistTitle } from '../js/utils/date-utils.ts'
import { buttonStyles, fieldStyles, panelStyles } from './shared-styles.ts'

const SUBJECT = 'Chordless speed test'

/**
 * AppSpeedTest (docs/SPEED_TEST.md)
 *
 * The speed test's page: the person chooses one of their setlists, and the test runs through it on the setlist's own
 * page (js/speed-test/setlist-run-app.ts), then brings them back here to what it found: sent as anonymous usage reports
 * to Honeycomb, with the app's other reports and by the same switch (js/speed-test/telemetry.ts), and as a report to copy
 * or send. It aims to tell us where the time goes on a device that feels slow, which only the device can say.
 */
export class AppSpeedTest extends LitElement {
  static override properties = {
    _spaces: { state: true },
    _spaceId: { state: true },
    _setlists: { state: true },
    _finished: { state: true },
    _note: { state: true },
    _lowPower: { state: true },
    _version: { state: true },
    _copied: { state: true },
    _starting: { state: true },
    /** How many times through, and how long a song is scrolled at most (the usual ones; tests make them small) */
    passes: { attribute: false },
    maxScrollMs: { attribute: false },
    runTest: { attribute: false },
  }

  /** The device's spaces (its Teams and Personal space), the default first (null while they are read) */
  declare _spaces: Space[] | null
  /** The space whose setlists are offered: a slow setlist could be in any of them */
  declare _spaceId: string
  /** The chosen space's setlists, newest first (null while they are read) */
  declare _setlists: Setlist[] | null
  /** The test that has ended, which this page shows */
  declare _finished: FinishedTest | null
  declare _note: string
  declare _lowPower: LowPower
  declare _version: string
  declare _copied: boolean
  /** A test has been asked for: the setlist is being opened */
  declare _starting: boolean
  declare passes: number | undefined
  declare maxScrollMs: number | undefined
  /** What runs the test (the app's: tests give their own, to stay on this page) */
  declare runTest: (request: SpeedTestRequest) => Promise<FinishedTest>

  /** How long "Copied" stays on the button */
  static copiedMs = 2000

  static override styles = [
    panelStyles,
    buttonStyles,
    fieldStyles,
    css`
      :host {
        display: block;
      }

      .speed-test-content {
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
      }

      label {
        display: block;
        font-size: var(--font-ui-small);
        margin-bottom: 0.5rem;
      }

      textarea.field {
        min-height: 4em;
        resize: vertical;
        margin-bottom: 1rem;
      }

      pre {
        margin: 0 0 1rem;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: var(--font-ui-small);
        font-family: inherit;
        opacity: 0.85;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }

      a.btn {
        text-decoration: none;
        display: inline-block;
      }

      .setlists {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
      }

      .setlists .btn {
        width: 100%;
        text-align: left;
      }
    `,
  ]

  constructor() {
    super()
    this._spaces = null
    this._spaceId = ''
    this._setlists = null
    this._finished = null
    this._note = ''
    this._lowPower = 'unknown'
    this._version = ''
    this._copied = false
    this._starting = false
    this.passes = undefined
    this.maxScrollMs = undefined
    this.runTest = runSpeedTest
  }

  override connectedCallback() {
    super.connectedCallback()
    // (a test that has just ended came back here: what it found is shown)
    this._finished = takeFinishedTest()
    void appUpdate
      .runningVersion()
      .then(running => {
        this._version = running?.version ?? ''
      })
      .catch(() => {
        // (no version to give: the report says it is unknown)
      })
    void this._loadSpaces()
  }

  /** The spaces as the home page has its tabs: the default first, then the others as they were made (they may be given, for a test) */
  async _loadSpaces(known?: Space[]): Promise<void> {
    const spaces = known ?? (await listSpaces())
    const first = defaultSpaceOf(spaces)
    this._spaces = [
      ...(first ? [first] : []),
      ...spaces.filter(space => space !== first).sort(bySpaceAge),
    ]
    if (first) await this._choose(first.id)
    else this._setlists = []
  }

  /** Offer the setlists of a space, newest first */
  async _choose(spaceId: string): Promise<void> {
    this._spaceId = spaceId
    this._setlists = null
    let setlists: Setlist[]
    try {
      setlists = await withSpace(spaceId, db => db.getAllSetlists())
    } catch (error) {
      // (none to offer, as in a space with none)
      console.warn('[Speed test] Could not read the setlists:', error)
      setlists = []
    }
    // (another space was chosen while these were read: its are the ones shown)
    if (this._spaceId !== spaceId) return
    this._setlists = setlists.toSorted((a, b) => b.date.localeCompare(a.date))
  }

  _info(): SupportInfo {
    return currentSupportInfo(this._version)
  }

  /** Run the test on a setlist: this page is left for the setlist's, and the test comes back to it */
  _start(setlist: Setlist): Promise<FinishedTest> {
    this._starting = true
    const request: SpeedTestRequest = {
      setlistId: setlist.id,
      lowPower: this._lowPower,
      note: this._note,
      info: this._info(),
      passes: this.passes,
      maxScrollMs: this.maxScrollMs,
    }
    return this.runTest(request)
  }

  async _copy(report: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(report)
      this._copied = true
      setTimeout(() => {
        this._copied = false
      }, AppSpeedTest.copiedMs)
    } catch {
      // (the report is on screen to select)
    }
  }

  _onNote(event: Event): void {
    this._note = (event.target as HTMLTextAreaElement).value
  }

  _onLowPower(event: Event): void {
    this._lowPower = (event.target as HTMLSelectElement).value as LowPower
  }

  _renderIntro() {
    return html`
      <div class="panel">
        <h3>${t('speed-test-heading')}</h3>
        <p>${t('speed-test-intro')}</p>
        <p id="speed-test-private">
          ${rich(
            getTelemetryPreference() ? 'speed-test-private-on' : 'speed-test-private-off',
            undefined,
            {
              privacy: words => html`<a href="/privacy.html" rel="external">${words}</a>`,
            }
          )}
        </p>
        <label for="speed-test-low-power">${t('speed-test-low-power-label')}</label>
        <select id="speed-test-low-power" class="field" @change=${this._onLowPower}>
          <option value="unknown" ?selected=${this._lowPower === 'unknown'}>
            ${t('speed-test-low-power-unknown')}
          </option>
          <option value="on" ?selected=${this._lowPower === 'on'}>${t('speed-test-low-power-on')}</option>
          <option value="off" ?selected=${this._lowPower === 'off'}>${t('speed-test-low-power-off')}</option>
        </select>
        <label for="speed-test-note">${t('speed-test-note-label')}</label>
        <textarea
          id="speed-test-note"
          class="field"
          .value=${this._note}
          @input=${this._onNote}
        ></textarea>
      </div>
    `
  }

  _renderSetlists() {
    const setlists = this._setlists
    return html`
      <div class="panel">
        <h3>${t('speed-test-setlists-heading')}</h3>
        ${this._renderSpaces()}
        ${
          setlists === null
            ? html`<p>${t('speed-test-setlists-loading')}</p>`
            : setlists.length === 0
              ? html`<p id="speed-test-no-setlists">${t('speed-test-setlists-none')}</p>`
              : html`<ul class="setlists" id="speed-test-setlists">
                ${setlists.map(
                  setlist => html`<li>
                    <button
                      type="button"
                      class="btn"
                      ?disabled=${this._starting}
                      @click=${() => this._start(setlist)}
                    >
                      ${setlistTitle(setlist)}
                    </button>
                  </li>`
                )}
              </ul>`
        }
      </div>
    `
  }

  /** Which space's setlists: shown when there is more than one */
  _renderSpaces() {
    const spaces = this._spaces ?? []
    if (spaces.length < 2) return nothing
    return html`
      <label for="speed-test-space">${t('speed-test-space-label')}</label>
      <select
        id="speed-test-space"
        class="field"
        .value=${this._spaceId}
        ?disabled=${this._starting}
        @change=${(event: Event) => this._choose((event.target as HTMLSelectElement).value)}
      >
        ${spaces.map(
          space => html`<option value=${space.id} ?selected=${space.id === this._spaceId}>
            ${space.team ? t('import-space-team', { space: space.name }) : space.name}
          </option>`
        )}
      </select>
    `
  }

  _renderReport(finished: FinishedTest) {
    if (finished.failure) {
      return html`<div class="panel">
        <p id="speed-test-failed">${t('speed-test-failed', { reason: finished.failure })}</p>
      </div>`
    }
    const link = emailLink(
      SUBJECT,
      emailBody('', finished.report),
      typeof navigator.share === 'function'
    )
    return html`
      <div class="panel">
        <h3>${t('speed-test-done-heading')}</h3>
        <p id="speed-test-sent">
          ${finished.sent ? t('speed-test-sent') : t('speed-test-not-sent')}
        </p>
        <p>${t('speed-test-done-text')}</p>
        <pre id="speed-test-report">${finished.report}</pre>
        <div class="actions">
          <a id="speed-test-send" class="btn primary" href=${link} target="_blank" rel="noopener">
            ${t('speed-test-write')}
          </a>
          <button type="button" id="speed-test-copy" class="btn" @click=${() => this._copy(finished.report)}>
            ${this._copied ? t('storage-copied') : t('speed-test-copy')}
          </button>
        </div>
      </div>
    `
  }

  override render() {
    return html`
      <div class="speed-test-content">
        ${this._finished ? this._renderReport(this._finished) : nothing}
        ${this._renderIntro()} ${this._renderSetlists()}
        <div class="panel">
          <h3>${t('downloads-test-page')}</h3>
          <p>${t('downloads-test-link-text')}</p>
          <a class="btn" href="/downloads-test">${t('downloads-test-link')}</a>
        </div>
      </div>
    `
  }
}
customElements.define('app-speed-test', AppSpeedTest)

declare global {
  interface HTMLElementTagNameMap {
    'app-speed-test': AppSpeedTest
  }
}
