import { css, html, LitElement, nothing } from 'lit'
import { isAuthenticated } from '../js/account/google-auth.ts'
import { TeamError } from '../js/account/worker-call.ts'
import { goTo } from '../js/app/navigation.ts'
import { type ChurchInviteLookup, churchClient } from '../js/spaces/church-client.ts'
import { normalizeInviteCode, showInviteCode } from '../js/spaces/invite-code.ts'
import { type JoinDevice, joinDevice } from '../js/spaces/join-device.ts'
import { roleWithArticle } from '../js/spaces/team-spaces.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import { buttonStyles } from './shared-styles.ts'
import './sign-in-form.ts'
import { nameList } from '../js/utils/name-list.ts'

/** The teams an invite is onto, as a list in a sentence (a Worker from before several names the one) */
const teamsOf = (info: ChurchInviteLookup): string =>
  nameList((info.teams ?? [{ id: info.teamId, name: info.teamName }]).map(team => team.name))

type State = 'enter' | 'looking' | 'invalid' | 'failed' | 'choose' | 'code' | 'ready' | 'joining'

/**
 * What an invite's link opens (/join/<code>), and, with no code, where one is typed (/join): an invite to a church's
 * team (docs/CHURCHES.md, "Invites"). It asks the Worker what the code is for before anyone has signed in, welcomes
 * them ("You are invited to join Worship Team at St Mary as a team member"), and then signs them in if they are not
 * and joins them.
 *
 * On an iPhone, an iPad or a Mac's Safari a link from Mail or Messages opens in the browser, never in Chordless installed on
 * the Home Screen or in the Dock, which keeps its own storage: someone who joins in Safari has joined there, and the app knows nothing of it. So
 * there it asks where they want to join, and "in the app" shows the code to type there, as the sign-in link's page does.
 */
export class InviteJoin extends LitElement {
  static override properties = {
    code: { type: String },
    _state: { state: true },
    _info: { state: true },
    _signedIn: { state: true },
    _error: { state: true },
    _copied: { state: true },
  }

  /** The code in the link, as typed or opened; empty where one is to be typed */
  declare code: string
  declare _state: State
  declare _info: ChurchInviteLookup | null
  declare _signedIn: boolean
  declare _error: string
  declare _copied: boolean

  /** What a code is for, and joining with it (a test gives its own) */
  lookup: (code: string) => Promise<ChurchInviteLookup | null> = code =>
    churchClient.lookupInvite(code)
  /* v8 ignore next -- the call to the Worker that joins: a test gives its own */
  joinWith: (code: string) => Promise<unknown> = code => churchClient.joinWithCode(code)
  authenticated: () => Promise<boolean> = isAuthenticated
  go: (url: string) => unknown = goTo
  /* v8 ignore next -- the browser's own clipboard; a test gives its own */
  copyText: (text: string) => Promise<void> = text => navigator.clipboard.writeText(text)
  /** The device, and whether this is the installed app itself (a test gives its own) */
  device: JoinDevice = joinDevice()
  standalone: boolean = window.matchMedia('(display-mode: standalone)').matches

  constructor() {
    super()
    this.code = ''
    this._state = 'enter'
    this._info = null
    this._signedIn = false
    this._error = ''
    this._copied = false
  }

  static override styles = [
    buttonStyles,
    css`
    :host { display: block; flex: 1; min-height: 0; overflow-y: auto; color: var(--text-color); }
    .page { max-width: 600px; margin: 0 auto; padding: 2rem 1rem; }
    h2 { margin: 0 0 1rem; font-size: var(--font-ui); }
    .error { color: var(--color-danger, #e74c3c); }
    .code { font-size: 2rem; letter-spacing: 0.2em; font-variant-numeric: tabular-nums; margin: 0.5rem 0; user-select: all; }
    form { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: end; }
    label { display: grid; gap: 0.25rem; }
    input { font: inherit; text-transform: uppercase; letter-spacing: 0.1em; }
    .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; margin: 1rem 0; }
    `,
  ]

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.code) void this._look(this.code)
  }

  /** Whether the link opened in a browser whose installed app has data of its own, which this page would not reach */
  get _mayHaveApp(): boolean {
    return this.device.separateApp && !this.standalone
  }

  async _look(typed: string): Promise<void> {
    const code = normalizeInviteCode(typed)
    if (!code) {
      this._state = 'invalid'
      return
    }
    this.code = code
    this._state = 'looking'
    try {
      this._info = await this.lookup(code)
      if (!this._info) {
        this._state = 'invalid'
        return
      }
      this._signedIn = await this.authenticated()
      this._state = this._mayHaveApp ? 'choose' : 'ready'
    } catch (error) {
      this._error = errorMessage(error)
      this._state = 'failed'
    }
  }

  _enter(event: Event): void {
    event.preventDefault()
    const typed = String(new FormData(event.currentTarget as HTMLFormElement).get('code') ?? '')
    if (!normalizeInviteCode(typed)) {
      this._error = t('invite-join-bad-code')
      return
    }
    this._error = ''
    void this._look(typed)
  }

  /** Copy the code, and say whether it was (the browser may refuse: the code is on the page, to copy by hand) */
  async _copyCode(): Promise<void> {
    try {
      await this.copyText(showInviteCode(this.code))
      this._copied = true
    } catch {
      this._copied = false
    }
  }

  async _showCode(): Promise<void> {
    this._state = 'code'
    await this._copyCode()
  }

  _signedInNow = (): void => {
    this._signedIn = true
  }

  async _join(): Promise<void> {
    const info = this._info as ChurchInviteLookup
    this._error = ''
    this._state = 'joining'
    try {
      await this.joinWith(this.code)
    } catch (error) {
      // (an admin invite is for one address; a member's is for whoever has it)
      this._error =
        error instanceof TeamError && error.status === 403
          ? t('invite-join-other-address', { email: info.email })
          : errorMessage(error)
      this._state = error instanceof TeamError && error.status === 404 ? 'invalid' : 'ready'
      return
    }
    toast(t('invite-join-joined', { team: teamsOf(info) }), { kind: 'info' })
    await this.go('/account/churches')
  }

  _welcome(info: ChurchInviteLookup) {
    return html`<p>${t('invite-join-welcome', { team: teamsOf(info), church: info.churchName, role: roleWithArticle(info.role) })}</p>
      ${info.role === 'admin' ? html`<p>${t('invite-join-admin', { email: info.email })}</p>` : nothing}`
  }

  _entry() {
    return html`
      <p>${t('invite-join-enter')}</p>
      <form @submit=${this._enter}>
        <label>${t('invite-join-code-label')}
          <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required .value=${showInviteCode(this.code)}>
        </label>
        <button class="btn primary">${t('invite-join-continue')}</button>
      </form>
      ${this._error ? html`<p class="error" role="alert">${this._error}</p>` : nothing}
    `
  }

  _renderState() {
    const info = this._info as ChurchInviteLookup
    switch (this._state) {
      case 'looking':
        return html`<p role="status">${t('invite-join-looking')}</p>`
      case 'invalid':
        return html`<p class="error" role="alert">${t('invite-join-invalid')}</p>${this._entry()}`
      case 'failed':
        return html`<p class="error" role="alert">${t('invite-join-failed', { reason: this._error })}</p>`
      case 'choose':
        return html`
          ${this._welcome(info)}
          <p>${t('invite-join-choose')}</p>
          <div class="actions">
            <button class="btn primary" @click=${() => {
              this._state = 'ready'
            }}>${t('invite-join-here')}</button>
            <button class="btn" @click=${this._showCode}>${t('invite-join-app')}</button>
          </div>
        `
      case 'code':
        return html`
          <p>${t('invite-join-code-intro', { team: teamsOf(info) })}</p>
          <p class="code" aria-label=${t('invite-join-code-label')}>${showInviteCode(this.code)}</p>
          <p role="status">${this._copied ? t('invite-join-copied') : t('invite-join-copy-by-hand')}</p>
          <p>${t('invite-join-code-steps')}</p>
          <div class="actions">
            <button class="btn primary" @click=${this._copyCode}>${t('invite-join-copy-button')}</button>
            <button class="btn" @click=${() => {
              this._state = 'ready'
            }}>${t('invite-join-instead')}</button>
          </div>
        `
      case 'ready':
      case 'joining':
        return html`
          ${this._welcome(info)}
          ${this._error ? html`<p class="error" role="alert">${this._error}</p>` : nothing}
          ${
            this._signedIn
              ? html`<div class="actions"><button class="btn primary" ?disabled=${this._state === 'joining'} @click=${this._join}>${this._state === 'joining' ? t('invite-join-joining') : t('invite-join-button', { team: teamsOf(info) })}</button></div>`
              : html`<p>${t('invite-join-signin')}</p><sign-in-form .address=${info.email} @email-code:signed-in=${this._signedInNow}></sign-in-form>`
          }
        `
      default:
        return this._entry()
    }
  }

  override render() {
    return html`<div class="page"><h2>${t('invite-join-heading')}</h2>${this._renderState()}</div>`
  }
}
customElements.define('invite-join', InviteJoin)

declare global {
  interface HTMLElementTagNameMap {
    'invite-join': InviteJoin
  }
}
