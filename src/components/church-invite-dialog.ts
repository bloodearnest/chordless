import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { ChurchTeam } from '../js/spaces/church-client.ts'
import type { MemberRole } from '../js/spaces/team-roles.ts'
import { t } from '../js/text.ts'
import { nameList } from '../js/utils/name-list.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { roleText } from './church-people.ts'
import './invite-send.ts'
import { buttonStyles } from './shared-styles.ts'

/** An admin asked for an invitation: to `email`, with `role`, onto the `teams` */
export class ChurchInviteEvent extends Event {
  static readonly type = 'church-invite:create'
  readonly email: string
  readonly role: MemberRole
  readonly teams: string[]
  constructor(email: string, role: MemberRole, teams: string[]) {
    super(ChurchInviteEvent.type, { bubbles: true, composed: true })
    this.email = email
    this.role = role
    this.teams = teams
  }
}

/** A link was put on the clipboard (`error` null), or could not be */
export class ChurchInviteCopiedEvent extends Event {
  static readonly type = 'church-invite:copied'
  readonly error: unknown
  constructor(error: unknown = null) {
    super(ChurchInviteCopiedEvent.type, { bubbles: true, composed: true })
    this.error = error
  }
}

/** An invitation that was made: the teams it is onto, whether Chordless emailed it, and its link */
export interface MadeInvite {
  teamNames: string[]
  email: string
  role: MemberRole
  emailed: boolean
  url: string
}

/**
 * Inviting someone to a church, onto one team or several. It asks (email, role, teams) and, once the page has made the
 * invitations, shows each one's link to copy or send. Presentational: the page makes them (docs/CHURCHES.md).
 */
export class ChurchInviteDialog extends LitElement {
  static override properties = {
    teams: { attribute: false },
    made: { attribute: false },
    locked: { type: Boolean },
    _none: { state: true },
  }
  /** The church's teams (the live ones are offered) */
  declare teams: ChurchTeam[]
  /** The invitations just made; none while the form is being filled */
  declare made: MadeInvite[]
  declare locked: boolean
  /** The form was sent with no team ticked */
  declare _none: boolean
  _modal: Ref<AppModal> = createRef()
  _form: Ref<HTMLFormElement> = createRef()
  /** Put a link on the clipboard (a test gives its own) */
  copyText = (text: string) => navigator.clipboard.writeText(text)

  static override styles = [
    buttonStyles,
    css`
      form, .made { display: flex; flex-direction: column; gap: 1rem; }
      label.field { display: flex; flex-direction: column; gap: 0.25rem; }
      input[type='email'], select, input.link {
        box-sizing: border-box; width: 100%; min-height: 2.75rem; padding: 0.5rem 0.75rem;
        border: 1px solid var(--border-color, #d5dbdb); border-radius: 4px;
        background: var(--bg-color, white); color: var(--text-color, #1a1a1a); font: inherit;
      }
      fieldset { border: 1px solid var(--panel-border, rgb(128 128 128 / 0.35)); border-radius: 4px; margin: 0; padding: 0.5rem 0.75rem; display: flex; flex-direction: column; }
      legend { padding: 0 0.25rem; }
      fieldset label { display: flex; align-items: center; gap: 0.75rem; min-height: 2.75rem; overflow-wrap: anywhere; }
      fieldset input[type='checkbox'] { width: 1.25rem; height: 1.25rem; flex: none; }
      .all { align-self: flex-start; min-height: 2.75rem; padding: 0.5rem 1rem; }
      .warn { color: var(--color-danger, #e74c3c); margin: 0; }
      .btn { min-height: 2.75rem; }
      .invite { display: flex; flex-direction: column; gap: 0.5rem; padding-bottom: 1rem; border-bottom: 1px solid var(--panel-border, rgb(128 128 128 / 0.25)); }
      .invite:last-of-type { border-bottom: none; }
      .invite p { margin: 0; line-height: 1.4; }
      .row { display: flex; flex-wrap: wrap; gap: 0.5rem; }
      .row .btn { flex: 1 1 8rem; }
    `,
  ]

  constructor() {
    super()
    this.teams = []
    this.made = []
    this.locked = false
    this._none = false
  }

  /** Open it, on an empty form */
  open() {
    this.made = []
    this._none = false
    void this.updateComplete.then(() => {
      this._form.value?.reset()
      this._modal.value?.show()
    })
  }

  /** Tick every team (the button is in the form, so the form is there) */
  _all() {
    const boxes = (this._form.value as HTMLFormElement).querySelectorAll<HTMLInputElement>(
      'input[name="team"]'
    )
    for (const box of boxes) box.checked = true
  }

  _send(event: Event) {
    event.preventDefault()
    const values = new FormData(event.currentTarget as HTMLFormElement)
    const teams = values.getAll('team').map(String)
    this._none = teams.length === 0
    if (this._none) return
    this.dispatchEvent(
      new ChurchInviteEvent(
        String(values.get('email') ?? ''),
        String(values.get('role') ?? 'reader') as MemberRole,
        teams
      )
    )
  }

  async _copy(url: string) {
    try {
      await this.copyText(url)
      this.dispatchEvent(new ChurchInviteCopiedEvent())
    } catch (error) {
      this.dispatchEvent(new ChurchInviteCopiedEvent(error))
    }
  }

  _fill() {
    const live = this.teams.filter(team => !team.archivedAt)
    return html`<form ${ref(this._form)} @submit=${this._send}>
      <label class="field">${t('church-console-email')}<input name="email" type="email" required autocomplete="off"></label>
      <label class="field">${t('church-console-role')}<select name="role">${(['reader', 'writer', 'admin'] as const).map(role => html`<option value=${role} ?selected=${role === 'reader'}>${t(roleText[role])}</option>`)}</select></label>
      <fieldset><legend>${t('church-invite-teams')}</legend>
        ${live.map(team => html`<label><input type="checkbox" name="team" value=${team.id} ?checked=${live.length === 1}>${team.name}</label>`)}
        ${live.length > 1 ? html`<button type="button" class="btn all" @click=${this._all}>${t('church-invite-all-teams')}</button>` : nothing}
      </fieldset>
      ${this._none ? html`<p class="warn" role="alert">${t('church-invite-pick-team')}</p>` : nothing}
      <button class="btn primary" ?disabled=${this.locked}>${t('church-console-invite-create')}</button>
    </form>`
  }

  _links() {
    return html`<div class="made">${this.made.map(
      invite => html`<div class="invite">
        <p role="status">${nameList(invite.teamNames)}: ${t(invite.emailed ? 'invite-emailed' : 'invite-not-emailed', { email: invite.email })}</p>
        <input class="link" readonly .value=${invite.url} aria-label=${t('church-console-invite-copy')}>
        <div class="row"><button class="btn copy" @click=${() => this._copy(invite.url)}>${t('church-console-invite-copy')}</button>
        <invite-send .teamName=${nameList(invite.teamNames)} .role=${invite.role} .email=${invite.email} .url=${invite.url}></invite-send></div>
      </div>`
    )}
      <button class="btn another" @click=${() => this.open()}>${t('church-invite-another')}</button>
    </div>`
  }

  override render() {
    return html`<app-modal ${ref(this._modal)} size="small" heading=${t('church-console-invite')}>${this.made.length ? this._links() : this._fill()}</app-modal>`
  }
}
customElements.define('church-invite-dialog', ChurchInviteDialog)

declare global {
  interface HTMLElementTagNameMap {
    'church-invite-dialog': ChurchInviteDialog
  }
}
