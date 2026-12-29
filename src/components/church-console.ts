import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { isAuthenticated } from '../js/account/google-auth.ts'
import { goTo } from '../js/app/navigation.ts'
import {
  type ChurchInfo,
  ChurchTeamsChangedEvent,
  churchClient,
} from '../js/spaces/church-client.ts'
import { countryName } from '../js/spaces/countries.ts'
import { checkTeamMemberships } from '../js/spaces/team-memberships.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { churchFieldStyles, churchFields, readChurchDetails } from './church-fields.ts'
import { roleText } from './church-people.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'

/**
 * The person's churches, and where to make one or join one (/account/churches, docs/CHURCHES.md). A church's own page is
 * `church-page.ts`. Changes need the server: they are refused, not queued, when offline.
 */
export class ChurchConsole extends LitElement {
  static override properties = {
    _online: { state: true },
    _churches: { state: true },
    _loading: { state: true },
    _signedIn: { state: true },
    _busy: { state: true },
    _joined: { state: true },
  }
  /** The network is there: changes to a church are made only then */
  declare _online: boolean
  declare _churches: ChurchInfo[]
  declare _loading: boolean
  declare _signedIn: boolean
  declare _busy: boolean
  declare _joined: boolean
  _confirm: Ref<AppModal> = createRef()
  api = churchClient
  /** Go to a page (a test gives its own) */
  /* v8 ignore next -- a page change: the tests give their own */
  go: (url: string) => void = url => void goTo(url)
  authenticated = isAuthenticated
  /** Set this device up for the teams the person is in (a test gives its own) */
  checkTeams: typeof checkTeamMemberships = checkTeamMemberships
  static override styles = [
    panelStyles,
    buttonStyles,
    churchFieldStyles,
    css`
    :host { display: block; padding: 0.75rem; box-sizing: border-box; }
    @media (min-width: 40rem) { :host { padding: 1rem; } }
    .stack { display: flex; flex-direction: column; gap: 1rem; max-width: 800px; margin: 0 auto; }
    .row { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem 1rem; justify-content: space-between; padding: 0.5rem 0; min-height: 2.75rem; }
    .btn { min-height: 2.75rem; }
    summary { cursor: pointer; min-height: 2.75rem; display: flex; align-items: center; }
    a { color: var(--link-color, #2477ad); }
    p { line-height: 1.5; }
  `,
  ]
  constructor() {
    super()
    this._online = navigator.onLine
    this._churches = []
    this._loading = true
    this._signedIn = false
    this._busy = false
    this._joined = false
  }
  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener('online', this._network)
    window.addEventListener('offline', this._network)
    void this.load()
  }
  override disconnectedCallback() {
    window.removeEventListener('online', this._network)
    window.removeEventListener('offline', this._network)
    super.disconnectedCallback()
  }
  _network = () => {
    this._online = navigator.onLine
  }
  /** Changes wait on the network, and on a change being made already */
  get _locked(): boolean {
    return this._busy || !this._online
  }
  async load() {
    this._loading = true
    try {
      this._signedIn = await this.authenticated()
      if (this._signedIn) this._churches = await this.api.list()
    } catch (error) {
      this.fail(error)
    } finally {
      this._loading = false
    }
  }
  fail(error: unknown) {
    toast(t('church-console-failed'), { kind: 'error', details: errorMessage(error) })
  }
  async run(work: () => Promise<void>) {
    if (this._busy) return
    if (!navigator.onLine) {
      // (a change is not queued: it is not made, and the person is told)
      toast(t('church-console-offline'), { kind: 'error' })
      return
    }
    this._busy = true
    try {
      await work()
      this._churches = await this.api.list()
      window.dispatchEvent(new ChurchTeamsChangedEvent())
      // what was just made reaches this device now, as part of the action, not at some later background check
      await this.checkTeams({ force: true })
    } catch (error) {
      this.fail(error)
    } finally {
      this._busy = false
    }
  }
  async confirm(message: string): Promise<boolean> {
    const modal = this._confirm.value as AppModal
    modal.heading = t('church-console-confirm-heading')
    modal.message = message
    modal.confirmLabel = t('church-console-confirm')
    await modal.updateComplete
    return modal.ask()
  }
  create(event: Event) {
    event.preventDefault()
    const form = event.currentTarget as HTMLFormElement
    const details = readChurchDetails(form)
    void this.run(async () => {
      if (details.ccliLicence) {
        const matches = await this.api.matches(details.ccliLicence)
        if (
          matches.length &&
          !(await this.confirm(
            t('church-console-matches', {
              names: matches
                .map(
                  match =>
                    `${match.name} (${match.city}, ${countryName(match.country, navigator.language)})`
                )
                .join(', '),
            })
          ))
        )
          return
      }
      const made = await this.api.create(details)
      form.reset()
      this.go(`/account/church/${encodeURIComponent(made.id)}`)
    })
  }
  join() {
    const query = new URLSearchParams(new URL(location.href).hash.slice(1))
    const team = query.get('team')
    const code = query.get('code')
    if (!team || !code) return
    void this.run(async () => {
      const joined = await this.api.join(team, code)
      this._joined = true
      history.replaceState(history.state, '', `${location.pathname}${location.search}`)
      this.go(`/account/church/${encodeURIComponent(joined.churchId)}`)
    })
  }
  override render() {
    if (this._loading) return html`<p>${t('church-console-loading')}</p>`
    if (!this._signedIn)
      return html`<p>${t('church-console-signin')}</p><a href="/account">${t('menu-account')}</a> <a href="/join">${t('invite-join-link')}</a>`
    const query = new URLSearchParams(new URL(location.href).hash.slice(1))
    return html`<div class="stack">
      ${this._online ? nothing : html`<p role="status" id="offline-note">${t('church-console-offline')}</p>`}
      <p><a href="/join">${t('invite-join-link')}</a></p>
      ${query.has('team') && query.has('code') && !this._joined ? html`<section class="panel"><h2>${t('church-console-join')}</h2><button class="btn" ?disabled=${this._locked} @click=${this.join}>${t('church-console-join-button')}</button></section>` : nothing}
      ${this._joined ? html`<p role="status">${t('church-console-joined')}</p>` : nothing}
      <p>${t('church-console-setup')}</p>
      ${
        this._churches.length
          ? html`<section class="panel" id="churches"><h2>${t('church-console-churches')}</h2>${this._churches.map(church => html`<div class="row"><a href="/account/church/${encodeURIComponent(church.id)}">${church.name}</a><span>${t(roleText[church.role])}</span></div>`)}</section>`
          : nothing
      }
      <details class="panel"><summary>${t('church-console-new')}</summary><form class="church-form" @submit=${this.create}>${churchFields()}<button class="btn" ?disabled=${this._locked}>${t('church-console-create')}</button></form></details>
      </div><app-modal ${ref(this._confirm)} type="confirm" size="small"></app-modal>`
  }
}
customElements.define('church-console', ChurchConsole)
declare global {
  interface HTMLElementTagNameMap {
    'church-console': ChurchConsole
  }
}
