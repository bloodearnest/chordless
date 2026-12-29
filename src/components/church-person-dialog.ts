import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import type { ChurchMember, ChurchTeam } from '../js/spaces/church-client.ts'
import type { MemberRole } from '../js/spaces/team-roles.ts'
import { t } from '../js/text.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { memberLabel, roleText } from './church-people.ts'
import { buttonStyles } from './shared-styles.ts'

/** An admin saved a person's role and teams, or asked to take them out of the church */
export class ChurchPersonEvent extends Event {
  static readonly type = 'church-person:change'
  readonly action: 'save' | 'remove'
  readonly member: ChurchMember
  readonly role: MemberRole
  /** The live teams the person is to be on */
  readonly teams: string[]
  constructor(action: 'save' | 'remove', member: ChurchMember, role: MemberRole, teams: string[]) {
    super(ChurchPersonEvent.type, { bubbles: true, composed: true })
    this.action = action
    this.member = member
    this.role = role
    this.teams = teams
  }
}

/** One person of a church: their role and the teams they are on, to change, and a way to remove them (the page asks first) */
export class ChurchPersonDialog extends LitElement {
  static override properties = {
    member: { attribute: false },
    teams: { attribute: false },
    locked: { type: Boolean },
  }
  /** The person being changed */
  declare member: ChurchMember | null
  /** The church's teams (the live ones are offered) */
  declare teams: ChurchTeam[]
  declare locked: boolean
  _modal: Ref<AppModal> = createRef()

  static override styles = [
    buttonStyles,
    css`
      form { display: flex; flex-direction: column; gap: 1rem; }
      label.role { display: flex; flex-direction: column; gap: 0.25rem; }
      select {
        box-sizing: border-box; width: 100%; min-height: 2.75rem; padding: 0.5rem 0.75rem;
        border: 1px solid var(--border-color, #d5dbdb); border-radius: 4px;
        background: var(--bg-color, white); color: var(--text-color, #1a1a1a); font: inherit;
      }
      fieldset { border: 1px solid var(--panel-border, rgb(128 128 128 / 0.35)); border-radius: 4px; margin: 0; padding: 0.5rem 0.75rem; display: flex; flex-direction: column; }
      legend { padding: 0 0.25rem; }
      fieldset label { display: flex; align-items: center; gap: 0.75rem; min-height: 2.75rem; overflow-wrap: anywhere; }
      fieldset input[type='checkbox'] { width: 1.25rem; height: 1.25rem; flex: none; }
      .none { opacity: 0.7; margin: 0.5rem 0; }
      .buttons { display: flex; flex-wrap: wrap; gap: 0.5rem; justify-content: space-between; }
      .buttons .btn { flex: 1 1 10rem; min-height: 2.75rem; }
    `,
  ]

  constructor() {
    super()
    this.member = null
    this.teams = []
    this.locked = false
  }

  /** Open it for a person */
  open(member: ChurchMember) {
    this.member = member
    void this.updateComplete.then(() => this._modal.value?.show())
  }

  close() {
    this._modal.value?.close()
  }

  _save(event: Event) {
    event.preventDefault()
    const member = this.member
    if (!member) return
    const form = event.currentTarget as HTMLFormElement
    const values = new FormData(form)
    const role = String(values.get('role') ?? member.role) as MemberRole
    this.dispatchEvent(
      new ChurchPersonEvent('save', member, role, values.getAll('team').map(String))
    )
  }

  _remove() {
    const member = this.member
    if (member) this.dispatchEvent(new ChurchPersonEvent('remove', member, member.role, []))
  }

  override render() {
    const member = this.member
    const live = this.teams.filter(team => !team.archivedAt)
    return html`<app-modal ${ref(this._modal)} size="small" heading=${member ? memberLabel(member) : ''}>${
      member
        ? html`<form @submit=${this._save}>
          <label class="role">${t('church-console-role')}<select name="role" aria-label=${t('church-console-role')}>${(['reader', 'writer', 'admin'] as const).map(role => html`<option value=${role} ?selected=${role === member.role}>${t(roleText[role])}</option>`)}</select></label>
          <fieldset><legend>${t('church-console-teams')}</legend>${
            live.length
              ? live.map(
                  team =>
                    html`<label><input type="checkbox" name="team" value=${team.id} ?checked=${team.people?.includes(member.id)}>${team.name}</label>`
                )
              : html`<p class="none">${t('church-person-no-teams')}</p>`
          }</fieldset>
          <div class="buttons">
            <button type="button" class="btn danger remove" ?disabled=${this.locked} @click=${this._remove}>${t('church-person-remove')}</button>
            <button class="btn primary" ?disabled=${this.locked}>${t('church-people-save')}</button>
          </div>
        </form>`
        : nothing
    }</app-modal>`
  }
}
customElements.define('church-person-dialog', ChurchPersonDialog)

declare global {
  interface HTMLElementTagNameMap {
    'church-person-dialog': ChurchPersonDialog
  }
}
