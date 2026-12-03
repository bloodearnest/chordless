import { css, html, LitElement, nothing } from 'lit'
import type { ChurchTeam } from '../js/church-client.ts'
import { t } from '../js/text.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'
import type { TeamColourChangeEvent } from './team-colour-picker.ts'
import './team-colour-picker.ts'

/**
 * An admin asked for a team to be added (`name`), archived, brought back or deleted for good (`team`), changed (`edit`, in a
 * dialog), or for its colour to be set (`colour`, a `#rrggbb`) or cleared (null)
 */
export class ChurchTeamEvent extends Event {
  static readonly type = 'church-teams:request'
  readonly action: 'add' | 'archive' | 'restore' | 'delete' | 'colour' | 'edit'
  readonly team: ChurchTeam | null
  readonly name: string
  readonly colour: string | null
  constructor(
    action: 'add' | 'archive' | 'restore' | 'delete' | 'colour' | 'edit',
    team: ChurchTeam | null,
    name = '',
    colour: string | null = null
  ) {
    super(ChurchTeamEvent.type, { bubbles: true, composed: true })
    this.action = action
    this.team = team
    this.name = name
    this.colour = colour
  }
}

/**
 * A church's teams, a row each with who is on it, and the archived ones in a group of their own. Presentational: what an admin
 * asks for goes up as a `ChurchTeamEvent`, and the page makes the change (docs/CHURCH_UI.md).
 */
export class ChurchTeams extends LitElement {
  static override properties = {
    teams: { attribute: false },
    admin: { type: Boolean },
    locked: { type: Boolean },
  }
  declare teams: ChurchTeam[]
  /** The person is an admin of the church: they change its teams */
  declare admin: boolean
  /** Changes wait: offline, or another is under way */
  declare locked: boolean

  static override styles = [
    panelStyles,
    buttonStyles,
    css`
      :host { display: block; container-type: inline-size; }
      .panel { padding: 1rem; }
      h2 { margin: 0 0 0.75rem; font-size: var(--font-ui); }
      ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
      li {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 0.25rem 0.75rem;
        align-items: center;
        padding: 0.5rem 0;
        border-top: 1px solid var(--panel-border, rgb(128 128 128 / 0.25));
      }
      li:first-child { border-top: none; }
      .name { font-weight: 600; overflow-wrap: anywhere; }
      .count { grid-column: 1; opacity: 0.7; font-size: var(--font-ui-small); }
      team-colour-picker { grid-column: 1 / -1; }
      .actions { grid-column: 2; grid-row: 1 / span 2; display: flex; gap: 0.5rem; flex-wrap: wrap; justify-content: flex-end; }
      .btn { min-height: 2.75rem; padding: 0.5rem 1rem; }
      details { margin-top: 0.75rem; }
      summary { cursor: pointer; padding: 0.5rem 0; min-height: 2.75rem; box-sizing: border-box; display: flex; align-items: center; gap: 0.5rem; }
      summary::before { content: '▸'; display: inline-block; transition: rotate 0.15s; }
      details[open] > summary::before { rotate: 90deg; }
      form { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.75rem; }
      form input {
        flex: 1 1 12rem;
        box-sizing: border-box;
        min-height: 2.75rem;
        padding: 0.5rem 0.75rem;
        border: 1px solid var(--border-color, #d5dbdb);
        border-radius: 4px;
        background: var(--bg-color, white);
        color: var(--text-color, #1a1a1a);
        font: inherit;
      }
      form .btn { flex: 0 0 auto; }
      @container (max-width: 24rem) { form .btn { flex: 1 1 100%; } }
    `,
  ]

  constructor() {
    super()
    this.teams = []
    this.admin = false
    this.locked = false
  }

  _ask(
    action: ChurchTeamEvent['action'],
    team: ChurchTeam | null,
    name = '',
    colour: string | null = null
  ) {
    this.dispatchEvent(new ChurchTeamEvent(action, team, name, colour))
  }

  _add(event: Event) {
    event.preventDefault()
    const form = event.currentTarget as HTMLFormElement
    const name = String(new FormData(form).get('team') ?? '')
    this._ask('add', null, name)
    form.reset()
  }

  _row(team: ChurchTeam) {
    const archived = Boolean(team.archivedAt)
    return html`<li data-team=${team.id}>
      <span class="name">${team.name}</span>
      ${
        this.admin && !archived
          ? html`<team-colour-picker team-name=${team.name} .colour=${team.colour ?? ''} ?disabled=${this.locked} @team-colour:change=${(event: TeamColourChangeEvent) => this._ask('colour', team, '', event.colour)}></team-colour-picker>`
          : nothing
      }
      ${team.people ? html`<span class="count">${t('church-teams-count', { count: team.people.length })}</span>` : nothing}
      ${
        this.admin
          ? html`<span class="actions">
            ${archived ? nothing : html`<button class="btn edit" ?disabled=${this.locked} aria-label=${t('church-teams-edit-named', { name: team.name })} @click=${() => this._ask('edit', team)}>${t('church-people-edit')}</button>`}
            <button class="btn" ?disabled=${this.locked} @click=${() => this._ask(archived ? 'restore' : 'archive', team)}>${t(archived ? 'church-console-restore' : 'church-console-archive')}</button>
            ${archived ? html`<button class="btn danger" ?disabled=${this.locked} @click=${() => this._ask('delete', team)}>${t('church-console-delete')}</button>` : nothing}
          </span>`
          : nothing
      }
    </li>`
  }

  override render() {
    const live = this.teams.filter(team => !team.archivedAt)
    const archived = this.teams.filter(team => team.archivedAt)
    return html`<section class="panel"><h2>${t('church-console-teams')}</h2>
      <ul>${live.map(team => this._row(team))}</ul>
      ${
        archived.length
          ? html`<details><summary>${t('church-teams-archived', { count: archived.length })}</summary><ul>${archived.map(team => this._row(team))}</ul></details>`
          : nothing
      }
      ${
        this.admin
          ? html`<form @submit=${this._add}><input name="team" required aria-label=${t('church-console-team-name')} placeholder=${t('church-console-team-name')}><button class="btn" ?disabled=${this.locked}>${t('church-console-team-add')}</button></form>`
          : nothing
      }
    </section>`
  }
}
customElements.define('church-teams', ChurchTeams)

declare global {
  interface HTMLElementTagNameMap {
    'church-teams': ChurchTeams
  }
}
