import { css, html, LitElement, nothing } from 'lit'
import {
  addToReport,
  canPickFolder,
  clearReport,
  describeLook,
  type Folder,
  forget,
  getKept,
  getReport,
  keep,
  listFiles,
  lookFor,
  pickDownloads,
} from '../js/downloads-test.ts'
import { t } from '../js/text.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'

const errorText = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error)

/**
 * AppDownloadsTest
 *
 * The Downloads test page: a trial, by hand on a real device, of whether the app can see what was downloaded from
 * SongSelect (docs/IMPORT_WIZARD.md, "Seeing what was downloaded: a trial"). It is given the Downloads folder, and looks
 * in it when the person comes back. What it finds is a report on the page, to copy: nothing is sent or imported.
 */
export class AppDownloadsTest extends LitElement {
  static override properties = {
    _report: { state: true },
    _folder: { state: true },
    _copied: { state: true },
    pick: { attribute: false },
  }

  declare _report: string
  /** The name of the folder it was given (null: none yet) */
  declare _folder: string | null
  declare _copied: boolean
  /** Asks for the folder (the browser's picker: tests give their own) */
  declare pick: () => Promise<Folder>

  /** One look at a time: coming back can be said twice */
  /** The look at the folder that is going on, if one is */
  #looking: Promise<void> | null = null

  static override styles = [
    panelStyles,
    buttonStyles,
    css`
      :host {
        display: block;
      }

      .content {
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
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

      pre {
        margin: 0 0 1rem;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: var(--font-ui-small);
      }
    `,
  ]

  constructor() {
    super()
    this._report = getReport()
    this._folder = null
    this._copied = false
    this.pick = pickDownloads
  }

  override connectedCallback() {
    super.connectedCallback()
    document.addEventListener('visibilitychange', this.#cameBack)
    const installed = window.matchMedia('(display-mode: standalone)').matches
    this.#say(
      `--- opened in ${installed ? 'the installed app' : 'a browser tab'}, folder picker: ${canPickFolder() ? 'yes' : 'no'}, ${navigator.userAgent}`
    )
    void this.look('on opening')
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    document.removeEventListener('visibilitychange', this.#cameBack)
  }

  #cameBack = () => {
    if (document.visibilityState === 'visible') void this.look('on coming back')
  }

  #say(line: string) {
    this._report = addToReport(line)
  }

  /** `asked`: by a press, when the browser may be asked for its permission again. One at a time: another is not begun while one is going on */
  async look(when: string, asked = false): Promise<void> {
    if (this.#looking) return
    this.#looking = this.#look(when, asked)
    await this.#looking
    this.#looking = null
  }

  async #look(when: string, asked: boolean): Promise<void> {
    try {
      const kept = await getKept()
      this._folder = kept?.folder.name ?? null
      if (!kept) return
      let permission = await kept.folder.queryPermission({ mode: 'read' })
      this.#say(`${when}: permission ${permission}`)
      if (permission !== 'granted' && asked) {
        permission = await kept.folder.requestPermission({ mode: 'read' })
        this.#say(`asked again: permission ${permission}`)
      }
      if (permission !== 'granted') return
      const found = await lookFor(kept.folder, kept)
      await keep({ ...kept, seen: found.names })
      this.#say(describeLook(found))
    } catch (error) {
      this.#say(`${when}: FAILED, ${errorText(error)}`)
    }
  }

  async #choose() {
    try {
      const folder = await this.pick()
      const { files, ms } = await listFiles(folder)
      const names = [...files.keys()]
      await keep({ folder, names, seen: names, since: null })
      this._folder = folder.name
      this.#say(`given "${folder.name}": ${files.size} files, listed in ${ms} ms`)
    } catch (error) {
      this.#say(`choosing the folder: FAILED, ${errorText(error)}`)
    }
  }

  /**
   * The link opens at once, and the page may be stopped as it does. So the folder is not read now: that could end when the
   * person is back, with what they downloaded taken for what was there before
   */
  async #leaving() {
    const since = Date.now()
    this.#say('opened SongSelect')
    try {
      const kept = await getKept()
      if (!kept) return
      await keep({ ...kept, since, names: kept.seen })
    } catch (error) {
      this.#say(`noting the time: FAILED, ${errorText(error)}`)
    }
  }

  async #copy() {
    try {
      await navigator.clipboard.writeText(this._report)
      this._copied = true
    } catch (error) {
      this.#say(`copying: FAILED, ${errorText(error)}`)
    }
  }

  async #startAgain() {
    // (a look that ended after this would put back what it found, and the folder)
    await this.#looking
    await forget()
    clearReport()
    this._report = ''
    this._folder = null
    this._copied = false
  }

  override render() {
    return html`<div class="content">
      <p>${t('downloads-test-intro')}</p>
      <div class="panel">
        <h3>${t('downloads-test-folder-heading')}</h3>
        ${this._folder === null ? nothing : html`<p id="downloads-test-folder">${t('downloads-test-folder', { folder: this._folder })}</p>`}
        <button type="button" class="btn primary" id="downloads-test-choose" @click=${this.#choose}>
          ${t('downloads-test-choose')}
        </button>
      </div>
      <div class="panel">
        <h3>${t('downloads-test-get-heading')}</h3>
        <p>${t('downloads-test-get-text')}</p>
        <a
          class="btn primary"
          id="downloads-test-open"
          href="https://songselect.ccli.com/"
          target="_blank"
          rel="noopener"
          @click=${this.#leaving}
          >${t('downloads-test-open')}</a
        >
      </div>
      <div class="panel">
        <h3>${t('downloads-test-results-heading')}</h3>
        <pre id="downloads-test-report" role="status">${this._report}</pre>
        <div class="actions">
          <button type="button" class="btn" id="downloads-test-look" @click=${() => this.look('pressed Look now', true)}>
            ${t('downloads-test-look')}
          </button>
          <button type="button" class="btn" id="downloads-test-copy" @click=${this.#copy}>
            ${this._copied ? t('storage-copied') : t('downloads-test-copy')}
          </button>
          <button type="button" class="btn" id="downloads-test-clear" @click=${this.#startAgain}>
            ${t('downloads-test-clear')}
          </button>
        </div>
      </div>
    </div>`
  }
}
customElements.define('app-downloads-test', AppDownloadsTest)

declare global {
  interface HTMLElementTagNameMap {
    'app-downloads-test': AppDownloadsTest
  }
}
