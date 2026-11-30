import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import {
  type ChurchDetails,
  type ChurchInfo,
  type ChurchMember,
  type ChurchTeam,
  ChurchTeamsChangedEvent,
  churchClient,
} from '../js/church-client.ts'
import { countryChoices, countryName, guessCountry } from '../js/countries.ts'
import type { Space } from '../js/data-types.ts'
import { isAuthenticated } from '../js/google-auth.ts'
import { goTo } from '../js/navigation.ts'
import { isOneOfMine, listSpaces } from '../js/space.ts'
import { acceptTeam, checkTeamMemberships, TeamSpacesAddedEvent } from '../js/team-memberships.ts'
import type { MemberRole } from '../js/team-roles.ts'
import { inviteCodeLink } from '../js/team-spaces.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import './invite-send.ts'
import { SpaceGoneEvent } from './space-manager.ts'
import './space-manager.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'

const roleText: Record<MemberRole, string> = {
  reader: 'church-console-reader',
  writer: 'church-console-writer',
  admin: 'church-console-admin',
}

/**
 * Church administration, separate from the live setlist (docs/CHURCH_UI.md). With a `churchId` it is that church's page
 * (/account/church/<id>): its details, teams, people and invites. With none it is the list of the person's churches, with where
 * to make one. Changes need the server: they are refused, not queued, when offline.
 */
export class ChurchConsole extends LitElement {
  static override properties = {
    churchId: { attribute: false },
    _online: { state: true },
    _churches: { state: true },
    _selected: { state: true },
    _teams: { state: true },
    _members: { state: true },
    _device: { state: true },
    _data: { state: true },
    _loading: { state: true },
    _signedIn: { state: true },
    _busy: { state: true },
    _invite: { state: true },
    _made: { state: true },
    _joined: { state: true },
  }
  /** The church this is the page of; none is the list of churches */
  declare churchId: string
  /** The network is there: changes to a church are made only then */
  declare _online: boolean
  declare _churches: ChurchInfo[]
  declare _selected: string
  declare _teams: ChurchTeam[]
  declare _members: ChurchMember[]
  /** The teams of this church that are on this device, each kept in a space of its own */
  declare _device: Space[]
  /** The team whose data is shown, while its dialogue is open */
  declare _data: Space | null
  _dataModal: Ref<AppModal> = createRef()
  declare _loading: boolean
  declare _signedIn: boolean
  declare _busy: boolean
  declare _invite: string
  /** Who the invite just made is for, and whether Chordless emailed it */
  declare _made: { email: string; role: MemberRole; teamName: string; emailed: boolean } | null
  declare _joined: boolean
  _confirm: Ref<AppModal> = createRef()
  api = churchClient
  /** The spaces on this device (a test gives its own) */
  deviceSpaces: () => Promise<Space[]> = listSpaces
  /** Go to a page (a test gives its own) */
  /* v8 ignore next -- a page change: the tests give their own */
  go: (url: string) => void = url => void goTo(url)
  authenticated = isAuthenticated
  copyText = (text: string) => navigator.clipboard.writeText(text)
  static override styles = [
    panelStyles,
    buttonStyles,
    css`
    :host { display: block; max-width: 800px; margin: 0 auto; padding: 1rem; }
    .stack, form { display: flex; flex-direction: column; gap: .75rem; }
    .row { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
    label { display: flex; flex-direction: column; gap: .25rem; }
    input, select { font: inherit; padding: .5rem; max-width: 100%; }
    p { line-height: 1.5; }
  `,
  ]
  constructor() {
    super()
    this.churchId = ''
    this._online = navigator.onLine
    this._churches = []
    this._selected = ''
    this._teams = []
    this._members = []
    this._device = []
    this._data = null
    this._loading = true
    this._signedIn = false
    this._busy = false
    this._invite = ''
    this._made = null
    this._joined = false
  }
  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener('online', this._network)
    window.addEventListener(TeamSpacesAddedEvent.type, this._teamsAdded)
    this.addEventListener(SpaceGoneEvent.type, this._gone)
    window.addEventListener('offline', this._network)
    void this.load()
  }
  override disconnectedCallback() {
    window.removeEventListener('online', this._network)
    window.removeEventListener(TeamSpacesAddedEvent.type, this._teamsAdded)
    this.removeEventListener(SpaceGoneEvent.type, this._gone)
    window.removeEventListener('offline', this._network)
    super.disconnectedCallback()
  }
  /** Teams were put on this device: list them */
  _teamsAdded = (): void => {
    void this.loadSelected().catch(error => this.fail(error))
  }
  /** A team was removed from this device: close its dialogue, and list what is left */
  _gone = (): void => {
    this._dataModal.value?.close()
    this._data = null
    void this.loadSelected().catch(error => this.fail(error))
  }
  _network = () => {
    this._online = navigator.onLine
  }
  /** Changes wait on the network, and on a change being made already */
  get _locked(): boolean {
    return this._busy || !this._online
  }
  get selected(): ChurchInfo | undefined {
    return this._churches.find(church => church.id === this._selected)
  }
  async load() {
    this._loading = true
    try {
      this._signedIn = await this.authenticated()
      if (this._signedIn) await this.refresh()
    } catch (error) {
      this.fail(error)
    } finally {
      this._loading = false
    }
  }
  fail(error: unknown) {
    toast(t('church-console-failed'), { kind: 'error', details: errorMessage(error) })
  }
  async refresh() {
    this._churches = await this.api.list()
    // (a church's page is for that church; the list has none selected)
    this._selected =
      this.churchId && this._churches.some(church => church.id === this.churchId)
        ? this.churchId
        : ''
    await this.loadSelected()
  }
  async loadSelected() {
    if (!this._selected) {
      this._teams = []
      this._members = []
      this._device = []
      return
    }
    const id = this._selected
    const [teams, members, spaces] = await Promise.all([
      this.api.teams(id),
      this.api.members(id),
      this.deviceSpaces(),
    ])
    if (this._selected === id) {
      this._teams = teams
      this._members = members
      this._device = spaces.filter(space => space.team?.churchId === id && isOneOfMine(space))
    }
  }
  /** Set this device up for the teams the person is in (a test gives its own) */
  checkTeams: typeof checkTeamMemberships = checkTeamMemberships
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
      await this.refresh()
      window.dispatchEvent(new ChurchTeamsChangedEvent())
      // what was just made or changed reaches this device now, as part of the action, not at some later background check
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
  details(form: HTMLFormElement, old?: ChurchInfo): ChurchDetails {
    const values = new FormData(form)
    return {
      name: String(values.get('name') ?? ''),
      country: String(values.get('country') ?? ''),
      city: String(values.get('city') ?? ''),
      postcode: String(values.get('postcode') ?? '') || null,
      ccliLicence: String(values.get('ccliLicence') ?? '') || null,
      licences: old?.licences ?? {},
    }
  }
  create(event: Event) {
    event.preventDefault()
    const form = event.currentTarget as HTMLFormElement
    const details = this.details(form)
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
  save(event: Event, church: ChurchInfo) {
    event.preventDefault()
    const details = this.details(event.currentTarget as HTMLFormElement, church)
    void this.run(async () => {
      await this.api.update(church.id, details)
    })
  }
  addTeam(event: Event, church: ChurchInfo) {
    event.preventDefault()
    const form = event.currentTarget as HTMLFormElement
    const name = String(new FormData(form).get('team') ?? '')
    void this.run(async () => {
      await this.api.addTeam(church.id, name)
      form.reset()
    })
  }
  async archive(church: ChurchInfo, team: ChurchTeam) {
    if (!(await this.confirm(t('church-console-confirm-archive', { name: team.name })))) return
    await this.run(() => this.api.archiveTeam(church.id, team.id))
  }
  /** Who is on a team, for an admin to change: the people on it, each with a way off, and the others of the church to add */
  teamPeople(church: ChurchInfo, team: ChurchTeam) {
    const on = new Set(team.people ?? [])
    const label = (member: ChurchMember) => member.name ?? member.email ?? member.id
    const here = this._members.filter(member => on.has(member.id))
    const others = this._members.filter(member => !on.has(member.id))
    return html`<div class="row team-people">
      <span>${t('church-console-team-people')}</span>
      ${here.map(member => html`<span>${label(member)} <button class="btn" ?disabled=${this._locked} @click=${() => void this.run(() => this.api.removeFromTeam(church.id, team.id, member.id))}>${t('church-console-team-person-remove')}</button></span>`)}
      ${
        others.length
          ? html`<select aria-label=${t('church-console-team-person-add')} @change=${(
              event: Event
            ) => {
              const select = event.currentTarget as HTMLSelectElement
              const account = select.value
              select.value = ''
              if (account) void this.run(() => this.api.addToTeam(church.id, team.id, account))
            }}><option value="">${t('church-console-team-person-add')}</option>${others.map(member => html`<option value=${member.id}>${label(member)}</option>`)}</select>`
          : nothing
      }
    </div>`
  }
  async deleteTeam(church: ChurchInfo, team: ChurchTeam) {
    if (!(await this.confirm(t('church-console-confirm-delete', { name: team.name })))) return
    await this.run(() => this.api.deleteTeam(church.id, team.id))
  }
  /** Every country, by name in the person's language, with the chosen one (or, for a new church, the one their browser suggests) selected */
  countryOptions(chosen: string) {
    return html`<option value="" ?selected=${!chosen} disabled>${t('church-console-country-choose')}</option>${countryChoices(
      navigator.language
    ).map(
      country =>
        html`<option value=${country.code} ?selected=${country.code === chosen}>${country.name}</option>`
    )}`
  }
  async removeMember(church: ChurchInfo, member: ChurchMember) {
    if (
      !(await this.confirm(
        t('church-console-confirm-remove', { name: member.name ?? member.email ?? member.id })
      ))
    )
      return
    await this.run(() => this.api.removeMember(church.id, member.id))
  }
  /** A team's data (export, import, remove from this device) in a dialogue over the page */
  async openData(space: Space) {
    this._data = space
    await this.updateComplete
    this._dataModal.value?.show()
  }
  _dataClosed = (event: Event): void => {
    // (not if it was opened again while it was closing: that is another team's)
    if (event.target === this._dataModal.value && !this._dataModal.value.open) this._data = null
  }
  /** Put a team of the person's that is not on this device on it: it was taken off on purpose, or has not been heard of yet */
  async addToDevice(team: ChurchTeam) {
    acceptTeam(team.id)
    // (a change is made on the server's side of nothing: what `run` does after it, asking which teams there are, puts the team back)
    await this.run(async () => {})
  }
  /** The person leaves the church themselves (an admin cannot if no other is: the Worker says so) */
  async leave(church: ChurchInfo, member: ChurchMember) {
    if (!(await this.confirm(t('church-console-confirm-leave', { name: church.name })))) return
    await this.run(async () => {
      await this.api.removeMember(church.id, member.id)
      toast(t('church-console-left', { name: church.name }))
      this.go('/account')
    })
  }
  async changeRole(church: ChurchInfo, member: ChurchMember, event: Event) {
    const select = event.currentTarget as HTMLSelectElement
    const role = select.value as MemberRole
    select.value = member.role
    if (!(await this.confirm(t('church-console-confirm-role')))) return
    await this.run(() => this.api.setRole(church.id, member.id, role))
  }
  invite(event: Event, church: ChurchInfo) {
    event.preventDefault()
    const values = new FormData(event.currentTarget as HTMLFormElement)
    const team = String(values.get('team') ?? '')
    const email = String(values.get('email') ?? '')
    const role = String(values.get('role') ?? '') as MemberRole
    void this.run(async () => {
      const made = await this.api.invite(church.id, team, email, role)
      this._invite = inviteCodeLink(location.origin, made.code)
      this._made = {
        email: email.trim().toLowerCase(),
        role,
        teamName: this._teams.find(each => each.id === team)?.name ?? church.name,
        emailed: made.emailed === true,
      }
    })
  }
  async copyInvite() {
    try {
      await this.copyText(this._invite)
      toast(t('church-console-invite-copied'))
    } catch (error) {
      this.fail(error)
    }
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
  fields(church?: ChurchInfo) {
    return html`<label>${t('church-console-name')}<input name="name" required .value=${church?.name ?? ''}></label>
      <label>${t('church-console-country')}<select name="country" required>${this.countryOptions(church?.country ?? guessCountry(navigator.languages) ?? '')}</select></label>
      <label>${t('church-console-city')}<input name="city" required .value=${church?.city ?? ''}></label>
      <label>${t('church-console-postcode')}<input name="postcode" .value=${church?.postcode ?? ''}></label>
      <label>${t('church-console-licence')}<input name="ccliLicence" .value=${church?.ccliLicence ?? ''}></label>`
  }
  roles(selected: MemberRole) {
    return (['reader', 'writer', 'admin'] as const).map(
      role =>
        html`<option value=${role} ?selected=${role === selected}>${t(roleText[role])}</option>`
    )
  }
  override render() {
    if (this._loading) return html`<p>${t('church-console-loading')}</p>`
    if (!this._signedIn)
      return html`<p>${t('church-console-signin')}</p><a href="/account">${t('menu-account')}</a> <a href="/join">${t('invite-join-link')}</a>`
    return html`<div class="stack">
      ${this._online ? nothing : html`<p role="status" id="offline-note">${t('church-console-offline')}</p>`}
      ${this.churchId ? this.renderChurch() : this.renderList()}
      </div><app-modal ${ref(this._confirm)} type="confirm" size="small"></app-modal>`
  }

  /** The person's churches, and where to make one */
  renderList() {
    const query = new URLSearchParams(new URL(location.href).hash.slice(1))
    return html`<p><a href="/join">${t('invite-join-link')}</a></p>
      ${query.has('team') && query.has('code') && !this._joined ? html`<section class="panel"><h2>${t('church-console-join')}</h2><button class="btn" ?disabled=${this._locked} @click=${this.join}>${t('church-console-join-button')}</button></section>` : nothing}
      ${this._joined ? html`<p role="status">${t('church-console-joined')}</p>` : nothing}
      <p>${t('church-console-setup')}</p>
      ${
        this._churches.length
          ? html`<section class="panel" id="churches"><h2>${t('church-console-churches')}</h2>${this._churches.map(church => html`<div class="row"><a href="/account/church/${encodeURIComponent(church.id)}">${church.name}</a><span>${t(roleText[church.role])}</span></div>`)}</section>`
          : nothing
      }
      <details class="panel"><summary>${t('church-console-new')}</summary><form @submit=${this.create}>${this.fields()}<button class="btn" ?disabled=${this._locked}>${t('church-console-create')}</button></form></details>`
  }

  /** What is on this device: each team of the church that is (with its data), and the person's teams that are not */
  renderDevice() {
    const here = new Set(this._device.map(space => space.team?.id))
    const away = this._teams.filter(team => team.followed && !team.archivedAt && !here.has(team.id))
    if (this._device.length === 0 && away.length === 0) return nothing
    return html`<section class="panel" id="on-device"><h2>${t('church-console-device')}</h2>
      ${this._device.map(space => html`<div class="row" data-device=${space.id}><span>${space.name}</span><button class="btn manage-data" @click=${() => this.openData(space)}>${t('action-manage-data')}</button></div>`)}
      ${away.map(team => html`<div class="row" data-away=${team.id}><span>${team.name}</span><span>${t('church-console-not-here')}</span><button class="btn add-to-device" ?disabled=${this._locked} @click=${() => this.addToDevice(team)}>${t('church-console-add-to-device')}</button></div>`)}
      <app-modal ${ref(this._dataModal)} size="large" heading=${this._data ? t('space-data-heading', { name: this._data.name }) : ''} @app-modal:close=${this._dataClosed}>${this._data ? html`<space-manager .spaceId=${this._data.id}></space-manager>` : nothing}</app-modal>
    </section>`
  }

  /** One church: details and licence, teams, people, and inviting someone */
  renderChurch() {
    const church = this.selected
    const admin = church?.role === 'admin'
    const back = html`<p><a href="/account">${t('church-console-back')}</a></p>`
    if (!church)
      return html`${back}<p role="alert" id="church-missing">${t('church-console-missing')}</p>`
    const me = this._members.find(member => member.me)
    return html`${back}<section class="panel"><h2>${church.name}</h2>${admin && !church.ccliLicence ? html`<p>${t('church-console-licence-missing')}</p>` : nothing}
        ${admin ? html`<form @submit=${(event: Event) => this.save(event, church)}>${this.fields(church)}<button class="btn" ?disabled=${this._locked}>${t('church-console-save')}</button></form>` : html`<p>${church.city}, ${church.country}</p>${church.ccliLicence ? html`<p>${t('church-console-licence')}: ${church.ccliLicence}</p>` : nothing}`}</section>
        <section class="panel"><h2>${t('church-console-teams')}</h2>${this._teams.map(team => html`<div class="row"><span>${team.name}</span>${admin ? html`<button class="btn" ?disabled=${this._locked} @click=${() => (team.archivedAt ? this.run(() => this.api.restoreTeam(church.id, team.id)) : this.archive(church, team))}>${t(team.archivedAt ? 'church-console-restore' : 'church-console-archive')}</button>` : nothing}${admin && team.archivedAt ? html`<button class="btn" ?disabled=${this._locked} @click=${() => this.deleteTeam(church, team)}>${t('church-console-delete')}</button>` : nothing}</div>${admin && !team.archivedAt ? this.teamPeople(church, team) : nothing}`)}
        ${admin ? html`<form @submit=${(event: Event) => this.addTeam(event, church)}><label>${t('church-console-team-name')}<input name="team" required></label><button class="btn" ?disabled=${this._locked}>${t('church-console-team-add')}</button></form>` : nothing}</section>
        <section class="panel"><h2>${t('church-console-members')}</h2>${this._members.map(member => html`<div class="row"><span>${member.name ?? member.email ?? member.id}</span>${admin ? html`<select aria-label=${t('church-console-role')} ?disabled=${this._locked} @change=${(event: Event) => this.changeRole(church, member, event)}>${this.roles(member.role)}</select><button class="btn" ?disabled=${this._locked} @click=${() => this.removeMember(church, member)}>${t('church-console-remove')}</button>` : html`<span>${t(roleText[member.role])}</span>`}</div>`)}</section>
        ${admin && this._teams.some(team => !team.archivedAt) ? html`<section class="panel"><h2>${t('church-console-invite')}</h2><form @submit=${(event: Event) => this.invite(event, church)}><label>${t('church-console-email')}<input name="email" type="email" required></label><label>${t('church-console-role')}<select name="role">${this.roles('reader')}</select></label><label>${t('church-console-invite-team')}<select name="team">${this._teams.filter(team => !team.archivedAt).map(team => html`<option value=${team.id}>${team.name}</option>`)}</select></label><button class="btn" ?disabled=${this._locked}>${t('church-console-invite-create')}</button></form>${this._invite && this._made ? html`<p role="status">${t(this._made.emailed ? 'invite-emailed' : 'invite-not-emailed', { email: this._made.email })}</p><input readonly .value=${this._invite}><button class="btn" @click=${this.copyInvite}>${t('church-console-invite-copy')}</button><invite-send .teamName=${this._made.teamName} .role=${this._made.role} .email=${this._made.email} .url=${this._invite}></invite-send>` : nothing}</section>` : nothing}
        ${this.renderDevice()}
        ${me ? html`<section class="panel"><button class="btn danger" id="leave-church" ?disabled=${this._locked} @click=${() => this.leave(church, me)}>${t('church-console-leave')}</button></section>` : nothing}`
  }
}
customElements.define('church-console', ChurchConsole)
declare global {
  interface HTMLElementTagNameMap {
    'church-console': ChurchConsole
  }
}
