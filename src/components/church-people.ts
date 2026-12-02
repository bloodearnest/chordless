import { css, html, LitElement, nothing } from 'lit'
import type { ChurchMember, ChurchTeam } from '../js/church-client.ts'
import type { MemberRole } from '../js/team-roles.ts'
import { t } from '../js/text.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'

export const roleText: Record<MemberRole, string> = {
  reader: 'church-console-reader',
  writer: 'church-console-writer',
  admin: 'church-console-admin',
}

/** A member shown by name, else by address, else by id */
export const memberLabel = (member: ChurchMember): string =>
  member.name ?? member.email ?? member.id

/** An admin asked to change a person (`edit`), or to invite someone (`invite`, no member) */
export class ChurchPeopleEvent extends Event {
  static readonly type = 'church-people:request'
  readonly action: 'edit' | 'invite'
  readonly member: ChurchMember | null
  constructor(action: 'edit' | 'invite', member: ChurchMember | null) {
    super(ChurchPeopleEvent.type, { bubbles: true, composed: true })
    this.action = action
    this.member = member
  }
}

/**
 * The people of a church in one table: name, role and the teams each is on. A wide place has the columns; a narrow one (a phone,
 * or a tablet's half) has a card for each person, by the width of this element and not of the window (a container query).
 * Presentational: Edit and Invite go up as a `ChurchPeopleEvent`.
 */
export class ChurchPeople extends LitElement {
  static override properties = {
    members: { attribute: false },
    teams: { attribute: false },
    admin: { type: Boolean },
    locked: { type: Boolean },
  }
  declare members: ChurchMember[]
  declare teams: ChurchTeam[]
  /** The person is an admin: they see who is on which team, and change people */
  declare admin: boolean
  /** Changes wait: offline, or another is under way */
  declare locked: boolean

  static override styles = [
    panelStyles,
    buttonStyles,
    css`
      :host { display: block; container-type: inline-size; }
      .panel { padding: 1rem; }
      .top { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
      h2 { margin: 0; font-size: var(--font-ui); }
      .btn { min-height: 2.75rem; padding: 0.5rem 1rem; }
      .head, .person {
        display: grid;
        gap: 0.25rem 1rem;
        align-items: center;
        grid-template-columns: minmax(8rem, 1.6fr) minmax(11rem, 1fr);
      }
      .admin .head, .admin .person { grid-template-columns: minmax(8rem, 1.6fr) minmax(11rem, 1fr) minmax(8rem, 2fr) 4.5rem; }
      .head { font-size: var(--font-ui-small); opacity: 0.7; padding: 0 0 0.25rem; font-weight: 600; }
      .person { padding: 0.5rem 0; border-top: 1px solid var(--panel-border, rgb(128 128 128 / 0.25)); }
      .name { font-weight: 600; overflow-wrap: anywhere; }
      .you { font-weight: 400; opacity: 0.7; }
      .chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
      .chip { padding: 0.15rem 0.6rem; border-radius: 999px; background: var(--tint, rgb(128 128 128 / 0.15)); font-size: var(--font-ui-small); }
      .none { opacity: 0.6; font-size: var(--font-ui-small); }
      .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      /* Narrow: a card for each person, the teams on a line of their own, Edit at the corner */
      @container (max-width: 39.99rem) {
        .head { display: none; }
        .person, .admin .person {
          grid-template-columns: 1fr auto;
          grid-template-areas: 'name actions' 'role actions' 'teams teams';
        }
        .person .name { grid-area: name; }
        .person .role { grid-area: role; opacity: 0.75; font-size: var(--font-ui-small); }
        .person .teams { grid-area: teams; }
        .person .actions { grid-area: actions; }
        .person:not(.with-actions) { grid-template-columns: 1fr auto; grid-template-areas: 'name role'; }
        .person:not(.with-actions) .role { grid-area: role; }
      }
    `,
  ]

  constructor() {
    super()
    this.members = []
    this.teams = []
    this.admin = false
    this.locked = false
  }

  _ask(action: ChurchPeopleEvent['action'], member: ChurchMember | null) {
    this.dispatchEvent(new ChurchPeopleEvent(action, member))
  }

  /** The live teams a person is on (only an admin is told) */
  _on(member: ChurchMember): ChurchTeam[] {
    return this.teams.filter(team => !team.archivedAt && team.people?.includes(member.id))
  }

  _person(member: ChurchMember) {
    return html`<div class="person ${this.admin ? 'with-actions' : ''}" role="row" data-member=${member.id}>
      <span class="name" role="cell">${memberLabel(member)}${member.me ? html` <span class="you">${t('church-people-you')}</span>` : nothing}</span>
      <span class="role" role="cell">${t(roleText[member.role])}</span>
      ${
        this.admin
          ? html`<span class="teams chips" role="cell">${
              this._on(member).length
                ? this._on(member).map(team => html`<span class="chip">${team.name}</span>`)
                : html`<span class="none">${t('church-people-no-team')}</span>`
            }</span>
            <span class="actions" role="cell"><button class="btn edit" ?disabled=${this.locked} aria-label=${t('church-people-edit-named', { name: memberLabel(member) })} @click=${() => this._ask('edit', member)}>${t('church-people-edit')}</button></span>`
          : nothing
      }
    </div>`
  }

  override render() {
    const canInvite = this.admin && this.teams.some(team => !team.archivedAt)
    return html`<section class="panel ${this.admin ? 'admin' : ''}">
      <div class="top"><h2>${t('church-people-heading')}</h2>${canInvite ? html`<button class="btn primary invite" ?disabled=${this.locked} @click=${() => this._ask('invite', null)}>${t('church-people-invite')}</button>` : nothing}</div>
      <div role="table" aria-label=${t('church-people-heading')}>
        <div class="head" role="row">
          <span role="columnheader">${t('church-people-name')}</span>
          <span role="columnheader">${t('church-console-role')}</span>
          ${this.admin ? html`<span role="columnheader">${t('church-console-teams')}</span><span role="columnheader"><span class="vh">${t('church-people-actions')}</span></span>` : nothing}
        </div>
        ${this.members.map(member => this._person(member))}
      </div>
    </section>`
  }
}
customElements.define('church-people', ChurchPeople)

declare global {
  interface HTMLElementTagNameMap {
    'church-people': ChurchPeople
  }
}
