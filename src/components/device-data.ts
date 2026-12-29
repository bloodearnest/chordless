import { css, html, LitElement, nothing } from 'lit'
import {
  type DeviceStorage,
  deviceStorage,
  type LibraryContents,
  libraryContents,
} from '../js/app/device-data.ts'
import { churchClient } from '../js/spaces/church-client.ts'
import { downloadLibraryExport } from '../js/spaces/library-export.ts'
import {
  type ImportInvite,
  type ImportPlan,
  importIntoLibrary,
  importPlanOf,
} from '../js/spaces/library-import.ts'
import { readExport, type SpaceExport } from '../js/spaces/space-export.ts'
import { inviteCodeLink } from '../js/spaces/team-spaces.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { formatBytes } from '../js/utils/bytes.ts'
import { errorMessage, whatToSay } from '../js/utils/errors.ts'
import { nameList } from '../js/utils/name-list.ts'
import { roleText } from './church-people.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'

/**
 * What this device keeps (docs/CHURCHES.md, "Data on the This device page"): the browser's total, the app's own files and the pads and media
 * (counted apart, as they are the bulky part), and for Personal and each church how many songs it holds, how many setlists (all
 * its teams') and about how big that is. The sizes take a moment, so the page is there first.
 */
export class DeviceData extends LitElement {
  static override properties = {
    _storage: { state: true },
    _libraries: { state: true },
    _working: { state: true },
    _said: { state: true },
    _pending: { state: true },
    _people: { state: true },
    _inviting: { state: true },
  }
  /** What the browser says, once asked; null until then */
  declare _storage: DeviceStorage | null
  /** What each library holds, once counted; null until then */
  declare _libraries: LibraryContents[] | null
  /** The library being exported, while it is */
  declare _working: string | null
  /** What was said of the last export or import of each library (its file and size, or what was added), by the library's id */
  declare _said: Record<string, string>
  /** An import the person has chosen a file for and not yet confirmed */
  declare _pending: {
    library: LibraryContents
    exported: SpaceExport
    plan: ImportPlan
  } | null
  /** The people of a church's file that it lacks, by library, once it was imported: who to invite, and what has been done for each */
  declare _people: Record<
    string,
    {
      people: ImportInvite[]
      checked: boolean
      done: Record<string, { text: string; link?: string }>
    }
  >
  /** The invitation being made, by its address, while it is */
  declare _inviting: string | null
  /** Where the figures come from (a test gives its own) */
  storage = deviceStorage
  libraries = libraryContents
  /** Make a library's export and hand it to the browser (a test gives its own) */
  exportLibrary = downloadLibraryExport
  /** Read an export file, say where an import would put setlists, and make the import (a test gives its own) */
  readFile = readExport
  importPlan = importPlanOf
  importLibrary = importIntoLibrary
  /** Invite a person to the church onto the teams, which emails them if it can (a test gives its own) */
  inviteMember = (churchId: string, person: ImportInvite) =>
    churchClient.invite(churchId, person.teamIds, person.email, person.role)
  /** Put a link on the clipboard (a test gives its own) */
  copyText = (text: string) => navigator.clipboard.writeText(text)

  static override styles = [
    panelStyles,
    buttonStyles,
    css`
      :host { display: block; }
      .panel { padding: 1rem; }
      .panel h3 { margin-bottom: 0.5rem; }
      .panel p { margin-bottom: 0.5rem; }
      ul { list-style: none; margin: 0 0 1rem; padding: 0; display: flex; flex-direction: column; }
      li { font-size: var(--font-ui-small); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.25rem 1rem; padding: 0.4rem 0; border-top: 1px solid var(--panel-border, rgb(128 128 128 / 0.25)); }
      li:first-child { border-top: none; }
      .name { font-weight: 600; overflow-wrap: anywhere; }
      .figure { opacity: 0.85; }
      h4 { margin: 1rem 0 0.25rem; font-size: var(--font-ui-small); text-transform: none; }
      .total { font-weight: 600; }
      .actions { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; }
      .actions .btn { min-height: 2.75rem; padding: 0.5rem 1rem; font-size: var(--font-ui-small); }
      .pending { flex-basis: 100%; box-sizing: border-box; min-width: 0; max-width: 100%; border: 1px solid var(--panel-border, rgb(128 128 128 / 0.35)); border-radius: 6px; padding: 0.75rem; }
      .pending p { margin: 0 0 0.5rem; font-size: var(--font-ui-small); }
      .row { display: flex; flex-wrap: wrap; gap: 0.5rem; }
      .people ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
      .people li { gap: 0.25rem 1rem; min-width: 0; }
      .people li > * { min-width: 0; }
      .people .actions { min-width: 0; }
      .people .name, .people .figure { overflow-wrap: anywhere; }
      .people .link { flex: 1 1 12rem; min-width: 0; box-sizing: border-box; min-height: 2.75rem; padding: 0 0.5rem; border: 1px solid var(--border-color, #d5dbdb); border-radius: 4px; background: var(--bg-color, white); color: var(--text-color, #1a1a1a); font: inherit; }
      .status, .hint { font-size: var(--font-ui-small); opacity: 0.8; }
    `,
  ]

  constructor() {
    super()
    this._storage = null
    this._libraries = null
    this._working = null
    this._said = {}
    this._pending = null
    this._people = {}
    this._inviting = null
  }

  override connectedCallback() {
    super.connectedCallback()
    void this.load()
  }

  /** Ask for both: neither waits on the other, and one that cannot be told leaves the other */
  async load() {
    await Promise.all([
      this.storage().then(
        storage => {
          this._storage = storage
        },
        error => console.warn('[DeviceData] Could not read the storage:', error)
      ),
      this.libraries().then(
        libraries => {
          this._libraries = libraries
        },
        error => {
          console.warn('[DeviceData] Could not read the libraries:', error)
          this._libraries = []
        }
      ),
    ])
  }

  _storageFigures(storage: DeviceStorage) {
    return html`<p class="total" id="data-total">${
      storage.usage === null
        ? t('about-data-total-unknown')
        : t('about-data-total', { size: formatBytes(storage.usage) })
    }</p>
      <ul id="data-storage">
        <li><span>${t('about-data-app-files')}</span><span class="figure">${formatBytes(storage.appFiles)}</span></li>
        <li><span>${t('about-data-pads')}</span><span class="figure">${formatBytes(storage.pads)}</span></li>
        ${storage.databases === null ? nothing : html`<li><span>${t('about-data-databases')}</span><span class="figure">${formatBytes(storage.databases)}</span></li>`}
      </ul>`
  }

  /** Export a library, and say what was made, or that it could not be */
  async _export(library: LibraryContents) {
    if (this._working) return
    this._working = library.id
    try {
      const file = await this.exportLibrary(library.id, this._label(library))
      this._said = {
        ...this._said,
        [library.id]: t('about-data-exported', {
          file: file.fileName,
          size: formatBytes(file.bytes),
        }),
      }
    } catch (error) {
      toast(t('about-data-export-failed'), { kind: 'error', details: errorMessage(error) })
    } finally {
      this._working = null
    }
  }

  /** The Import button asks for a file: the input beside it is what the browser opens (it is not shown) */
  _pick = (event: Event): void => {
    const input = (event.currentTarget as HTMLElement).parentElement?.querySelector(
      'input[type="file"]'
    )
    ;(input as HTMLInputElement).click()
  }

  /** A file was chosen for an import: read it, and say what it would do before anything is added */
  async _chosen(library: LibraryContents, event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    this._pending = null
    try {
      const exported = await this.readFile(file)
      this._pending = { library, exported, plan: await this.importPlan(library.id, exported) }
    } catch (error) {
      toast(whatToSay(error, t('export-read-failed')), {
        kind: 'error',
        details: errorMessage(error),
      })
    }
  }

  /** Add what the chosen file holds to the library, and look at what it holds again */
  async _import() {
    const pending = this._pending
    if (!pending || this._working) return
    const { library, exported } = pending
    this._working = library.id
    try {
      const report = await this.importLibrary(library.id, exported)
      this._pending = null
      this._people = {
        ...this._people,
        [library.id]: { people: report.toInvite, checked: report.peopleChecked, done: {} },
      }
      this._said = {
        ...this._said,
        [library.id]: `${t('export-imported', {
          where: this._label(library),
          songsAdded: report.songsAdded,
          setlistsAdded: report.setlistsAdded,
          songsSkipped: report.songsSkipped,
          setlistsSkipped: report.setlistsSkipped,
        })}.${report.teamsAdded.length > 0 ? ` ${t('about-data-imported-teams', { teams: nameList(report.teamsAdded) })}` : ''}`,
      }
      this._libraries = await this.libraries().catch(() => this._libraries)
    } catch (error) {
      toast(t('about-data-import-failed'), { kind: 'error', details: errorMessage(error) })
    } finally {
      this._working = null
    }
  }

  _pendingImport(library: LibraryContents) {
    const pending = this._pending
    if (!pending || pending.library.id !== library.id) return nothing
    const { manifest } = pending.exported
    return html`<div class="pending" role="group" aria-label=${t('about-data-import-named', { name: this._label(library) })}>
      <p>${t('export-from', { space: manifest.space, when: new Date(manifest.created).toLocaleString(), songs: manifest.counts.songs, setlists: manifest.counts.setlists })}</p>
      <p>${t('about-data-import-confirm', { name: this._label(library) })}</p>
      ${pending.exported.church ? html`<p>${t('about-data-import-teams-matched', { count: pending.exported.church.teams.length })}</p>` : nothing}
      ${pending.plan.teamsToAdd.length > 0 ? html`<p>${t('about-data-import-teams-add', { teams: nameList(pending.plan.teamsToAdd) })}</p>` : nothing}
      ${pending.plan.team ? html`<p>${t(pending.exported.church ? 'about-data-import-team-else' : 'about-data-import-team', { team: pending.plan.team.name })}</p>` : nothing}
      <div class="row">
        <button class="btn primary import-go" ?disabled=${this._working !== null} @click=${() => this._import()}>${this._working === library.id ? t('export-importing') : t('import-button')}</button>
        <button class="btn import-cancel" ?disabled=${this._working !== null} @click=${() => {
          this._pending = null
        }}>${t('action-cancel')}</button>
      </div>
    </div>`
  }

  /** Invite one of the people of the file, and say what was done: emailed, or the link to pass on */
  async _invite(library: LibraryContents, person: ImportInvite) {
    const entry = this._people[library.id]
    if (!entry || this._inviting || !library.churchId) return
    this._inviting = person.email
    try {
      const made = await this.inviteMember(library.churchId, person)
      const done = made.emailed
        ? { text: t('invite-emailed', { email: person.email }) }
        : {
            text: t('invite-not-emailed', { email: person.email }),
            link: inviteCodeLink(location.origin, made.code),
          }
      this._people = {
        ...this._people,
        [library.id]: { ...entry, done: { ...entry.done, [person.email]: done } },
      }
    } catch (error) {
      toast(t('about-data-invite-failed'), { kind: 'error', details: errorMessage(error) })
    } finally {
      this._inviting = null
    }
  }

  async _copy(link: string) {
    try {
      await this.copyText(link)
      toast(t('church-console-invite-copied'))
    } catch (error) {
      toast(t('church-console-failed'), { kind: 'error', details: errorMessage(error) })
    }
  }

  /** The people of the file that the church lacks, each with an Invite: nothing is sent until it is pressed */
  _invitePeople(library: LibraryContents) {
    const entry = this._people[library.id]
    if (!entry) return nothing
    if (!entry.checked)
      return html`<p class="hint people-unchecked">${t('about-data-people-unchecked')}</p>`
    if (entry.people.length === 0) return nothing
    return html`<div class="pending people" role="group" aria-label=${t('about-data-invite-heading')}>
      <p><strong>${t('about-data-invite-heading')}</strong></p>
      <p>${t('about-data-invite-intro')}</p>
      <ul>${entry.people.map(person => {
        const done = entry.done[person.email]
        return html`<li data-invite-email=${person.email}>
          <span class="name">${person.name ?? person.email}${person.name ? html` <span class="hint">${person.email}</span>` : nothing}</span>
          <span class="figure">${t(roleText[person.role])} · ${nameList(person.teamNames)}</span>
          ${
            done
              ? html`<span class="actions"><span class="status" role="status">${done.text}</span>${done.link ? html`<input class="link" readonly .value=${done.link} aria-label=${t('church-console-invite-copy')}><button class="btn copy" @click=${() => this._copy(done.link as string)}>${t('church-console-invite-copy')}</button>` : nothing}</span>`
              : html`<span class="actions"><button class="btn invite" ?disabled=${this._inviting !== null} aria-label=${t('about-data-invite-named', { email: person.email })} @click=${() => this._invite(library, person)}>${t('about-data-invite-button')}</button></span>`
          }
        </li>`
      })}</ul>
    </div>`
  }

  _label(library: LibraryContents): string {
    return library.kind === 'personal' ? t('about-data-personal') : library.name
  }

  _libraryFigures(libraries: LibraryContents[]) {
    if (libraries.length === 0) return html`<p id="data-none">${t('about-data-none')}</p>`
    return html`<ul id="data-libraries">${libraries.map(
      library => html`<li data-library=${library.id}>
        <span class="name">${this._label(library)}</span>
        <span class="figure">${t('space-summary', { songs: library.songs, setlists: library.setlists, size: formatBytes(library.bytes) })}</span>
        <span class="actions">${
          library.canTransfer
            ? html`<button class="btn export" ?disabled=${this._working !== null} aria-label=${t('about-data-export-named', { name: this._label(library) })} @click=${() => this._export(library)}>${t('about-data-export')}</button>
              <button class="btn import" ?disabled=${this._working !== null} aria-label=${t('about-data-import-named', { name: this._label(library) })} @click=${this._pick}>${t('import-button')}</button>
              <input type="file" accept=".zip,application/zip" hidden aria-hidden="true" tabindex="-1" @change=${(event: Event) => this._chosen(library, event)}>`
            : html`<span class="hint">${t('about-data-export-admin')}</span>`
        }${this._said[library.id] ? html`<span class="status" role="status">${this._said[library.id]}</span>` : nothing}</span>
        ${library.kind === 'church' && library.canTransfer ? html`<span class="hint note">${t('about-data-export-church-note')}</span>` : nothing}
        ${this._pendingImport(library)}
        ${this._invitePeople(library)}
      </li>`
    )}</ul>
      <p class="hint">${t('about-data-estimate')}</p>`
  }

  override render() {
    return html`<div class="panel">
      <h3>${t('about-data-heading')}</h3>
      <p>${t('about-data-intro')}</p>
      ${this._storage ? this._storageFigures(this._storage) : html`<p>${t('about-data-counting')}</p>`}
      <h4>${t('about-data-libraries')}</h4>
      ${this._libraries ? this._libraryFigures(this._libraries) : html`<p>${t('about-data-counting')}</p>`}
    </div>`
  }
}
customElements.define('device-data', DeviceData)

declare global {
  interface HTMLElementTagNameMap {
    'device-data': DeviceData
  }
}
