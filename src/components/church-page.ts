import { css, html, LitElement, nothing } from 'lit'
import { createRef, type Ref, ref } from 'lit/directives/ref.js'
import { isAuthenticated } from '../js/account/google-auth.ts'
import { goTo } from '../js/app/navigation.ts'
import {
  type ChurchInfo,
  type ChurchMember,
  type ChurchPendingInvite,
  type ChurchTeam,
  ChurchTeamsChangedEvent,
  churchClient,
} from '../js/spaces/church-client.ts'
import { countryName } from '../js/spaces/countries.ts'
import { checkTeamMemberships } from '../js/spaces/team-memberships.ts'
import { inviteCodeLink } from '../js/spaces/team-spaces.ts'
import { t } from '../js/text.ts'
import { toast } from '../js/toast.ts'
import { errorMessage } from '../js/utils/errors.ts'
import type { AppModal } from './app-modal.ts'
import './app-modal.ts'
import { type ChurchDetailsDialog, ChurchDetailsEvent } from './church-details-dialog.ts'
import './church-activity-digest.ts'
import './church-activity-link.ts'
import './church-details-dialog.ts'
import {
  ChurchInviteCopiedEvent,
  type ChurchInviteDialog,
  ChurchInviteEvent,
  type MadeInvite,
} from './church-invite-dialog.ts'
import './church-invite-dialog.ts'
import { ChurchPeopleEvent, roleText } from './church-people.ts'
import './church-people.ts'
import { type ChurchPersonDialog, ChurchPersonEvent } from './church-person-dialog.ts'
import './church-person-dialog.ts'
import { type ChurchTeamDialog, ChurchTeamDialogEvent } from './church-team-dialog.ts'
import './church-team-dialog.ts'
import { ChurchTeamEvent } from './church-teams.ts'
import './church-teams.ts'
import { buttonStyles, panelStyles } from './shared-styles.ts'

/**
 * One church's page (/account/church/<id>, docs/CHURCHES.md): its teams, and its people with their roles and teams, and
 * inviting someone. Its details are in a dialog, for the few who change them. Changes need the server: they are refused, not
 * queued, when offline, and the controls say so.
 */
export class ChurchPage extends LitElement {
  static override properties = {
    churchId: { attribute: false },
    _online: { state: true },
    _church: { state: true },
    _teams: { state: true },
    _members: { state: true },
    _invites: { state: true },
    _loading: { state: true },
    _signedIn: { state: true },
    _busy: { state: true },
    _made: { state: true },
    _editing: { state: true },
  }
  /** The church this is the page of */
  declare churchId: string
  /** The network is there: changes to a church are made only then */
  declare _online: boolean
  /** The church, or none if the person is not a member of it */
  declare _church: ChurchInfo | undefined
  declare _teams: ChurchTeam[]
  declare _members: ChurchMember[]
  /** The invitations to the church that are still good (an admin sees them) */
  declare _invites: ChurchPendingInvite[]
  declare _loading: boolean
  declare _signedIn: boolean
  declare _busy: boolean
  /** The invitations just made, for the invite dialog to show */
  declare _made: MadeInvite[]
  /** The team whose dialog is open (by its id: the dialog shows it as it is now) */
  declare _editing: string | null
  _confirm: Ref<AppModal> = createRef()
  _details: Ref<ChurchDetailsDialog> = createRef()
  _person: Ref<ChurchPersonDialog> = createRef()
  _teamDialog: Ref<ChurchTeamDialog> = createRef()
  _invite: Ref<ChurchInviteDialog> = createRef()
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
    css`
      :host { display: block; padding: 0.75rem; box-sizing: border-box; }
      @media (min-width: 40rem) { :host { padding: 1rem; } }
      .stack { display: flex; flex-direction: column; gap: 1rem; max-width: 800px; margin: 0 auto; }
      .back { display: inline-flex; align-items: center; min-height: 2.75rem; color: var(--link-color, #2477ad); }
      .panel { padding: 1rem; }
      .head h2 { margin: 0; font-size: 1.35rem; overflow-wrap: anywhere; }
      .title { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem 0.75rem; }
      .role { padding: 0.15rem 0.6rem; border-radius: 999px; background: var(--tint, rgb(128 128 128 / 0.15)); font-size: var(--font-ui-small); }
      .head p { margin: 0.5rem 0 0; }
      .head .btn { margin-top: 0.75rem; }
      .btn { min-height: 2.75rem; padding: 0.5rem 1rem; }
            #offline-note { margin: 0; padding: 0.75rem 1rem; border-radius: 8px; background: color-mix(in srgb, var(--color-warning, #f39c12) 20%, transparent); }
      a { color: var(--link-color, #2477ad); }
    `,
  ]

  constructor() {
    super()
    this.churchId = ''
    this._online = navigator.onLine
    this._church = undefined
    this._teams = []
    this._members = []
    this._invites = []
    this._loading = true
    this._signedIn = false
    this._busy = false
    this._made = []
    this._editing = null
  }

  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener('online', this._network)
    window.addEventListener('offline', this._network)
    this.addEventListener(ChurchTeamEvent.type, this._onTeam as EventListener)
    this.addEventListener(ChurchTeamDialogEvent.type, this._onTeamDialog as EventListener)
    this.addEventListener(ChurchPeopleEvent.type, this._onPeople as EventListener)
    this.addEventListener(ChurchPersonEvent.type, this._onPerson as EventListener)
    this.addEventListener(ChurchInviteEvent.type, this._onInvite as EventListener)
    this.addEventListener(ChurchDetailsEvent.type, this._onDetails as EventListener)
    this.addEventListener(ChurchInviteCopiedEvent.type, this._copied as EventListener)
    void this.load()
  }

  override disconnectedCallback() {
    window.removeEventListener('online', this._network)
    window.removeEventListener('offline', this._network)
    this.removeEventListener(ChurchTeamEvent.type, this._onTeam as EventListener)
    this.removeEventListener(ChurchTeamDialogEvent.type, this._onTeamDialog as EventListener)
    this.removeEventListener(ChurchPeopleEvent.type, this._onPeople as EventListener)
    this.removeEventListener(ChurchPersonEvent.type, this._onPerson as EventListener)
    this.removeEventListener(ChurchInviteEvent.type, this._onInvite as EventListener)
    this.removeEventListener(ChurchDetailsEvent.type, this._onDetails as EventListener)
    this.removeEventListener(ChurchInviteCopiedEvent.type, this._copied as EventListener)
    super.disconnectedCallback()
  }

  _network = () => {
    this._online = navigator.onLine
  }

  /** Changes wait on the network, and on a change being made already */
  get _locked(): boolean {
    return this._busy || !this._online
  }

  get _admin(): boolean {
    return this._church?.role === 'admin'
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
    const churches = await this.api.list()
    this._church = churches.find(church => church.id === this.churchId)
    await this.loadChurch()
  }

  async loadChurch() {
    const id = this.churchId
    if (!this._church) {
      this._teams = []
      this._members = []
      this._invites = []
      return
    }
    const [teams, members, invites] = await Promise.all([
      this.api.teams(id),
      this.api.members(id),
      this._admin ? this.pendingInvites(id) : [],
    ])
    if (this.churchId === id) {
      this._teams = teams
      this._members = members
      this._invites = invites
    }
  }

  /** The invitations still good, for an admin; a Worker that cannot say (from before they were listed) has none to show */
  async pendingInvites(id: string): Promise<ChurchPendingInvite[]> {
    try {
      return await this.api.invites(id)
    } catch (error) {
      console.warn('[Church] Could not list the invitations:', error)
      return []
    }
  }

  /**
   * Make a change to the church, if the network is there and none is under way, and then look again. The device is set up for what
   * was made now, as part of the action, and not at some later background check.
   * @returns whether it was made
   */
  async run(work: () => Promise<void>): Promise<boolean> {
    if (this._busy) return false
    if (!navigator.onLine) {
      // (a change is not queued: it is not made, and the person is told)
      toast(t('church-console-offline'), { kind: 'error' })
      return false
    }
    this._busy = true
    try {
      await work()
      await this.refresh()
      window.dispatchEvent(new ChurchTeamsChangedEvent())
      await this.checkTeams({ force: true })
      return true
    } catch (error) {
      this.fail(error)
      return false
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

  _onDetails = (event: ChurchDetailsEvent): void => {
    const church = this._church
    if (!church) return
    void this.run(async () => {
      await this.api.update(church.id, event.details)
    }).then(made => {
      if (made) this._details.value?.close()
    })
  }

  _onTeam = (event: ChurchTeamEvent): void => {
    const church = this._church
    const team = event.team
    if (!church) return
    if (event.action === 'add') {
      void this.run(async () => {
        await this.api.addTeam(church.id, event.name)
      })
    } else if (team && event.action === 'edit') {
      this._editing = team.id
      this._teamDialog.value?.open()
    } else if (team && event.action === 'restore') {
      void this.run(() => this.api.restoreTeam(church.id, team.id))
    } else if (team) {
      void this.deleteTeam(church, team)
    }
  }

  _onTeamDialog = (event: ChurchTeamDialogEvent): void => {
    const church = this._church
    if (!church) return
    const { team } = event
    if (event.action === 'colour') {
      void this.run(() => this.api.setTeamColour(church.id, team.id, event.colour))
    } else if (event.action === 'archive') {
      void this.archive(church, team).then(archived => {
        if (archived) this._teamDialog.value?.close()
      })
    } else {
      void this.run(() => this.api.renameTeam(church.id, team.id, event.name)).then(renamed => {
        if (renamed) this._teamDialog.value?.close()
      })
    }
  }

  /** @returns whether the team was archived */
  async archive(church: ChurchInfo, team: ChurchTeam): Promise<boolean> {
    if (!(await this.confirm(t('church-console-confirm-archive', { name: team.name }))))
      return false
    return this.run(() => this.api.archiveTeam(church.id, team.id))
  }

  async deleteTeam(church: ChurchInfo, team: ChurchTeam) {
    if (!(await this.confirm(t('church-console-confirm-delete', { name: team.name })))) return
    await this.run(() => this.api.deleteTeam(church.id, team.id))
  }

  _onPeople = (event: ChurchPeopleEvent): void => {
    const church = this._church
    const { invite } = event
    if (event.action === 'invite') this._invite.value?.open()
    else if (event.action === 'cancel' && church && invite) void this.cancelInvite(church, invite)
    else if (event.member) this._person.value?.open(event.member)
  }

  /** Cancel an invitation after asking: its link stops working */
  async cancelInvite(church: ChurchInfo, invite: ChurchPendingInvite) {
    if (!(await this.confirm(t('church-console-confirm-cancel-invite', { email: invite.email }))))
      return
    await this.run(() => this.api.cancelInvite(church.id, invite.id))
  }

  _onPerson = (event: ChurchPersonEvent): void => {
    const church = this._church
    if (!church) return
    const { member } = event
    if (event.action === 'remove') {
      void this.removeMember(church, member).then(removed => {
        if (removed) this._person.value?.close()
      })
      return
    }
    void this.run(async () => {
      if (event.role !== member.role) await this.api.setRole(church.id, member.id, event.role)
      for (const team of this._teams.filter(each => !each.archivedAt)) {
        const was = Boolean(team.people?.includes(member.id))
        const now = event.teams.includes(team.id)
        if (now && !was) await this.api.addToTeam(church.id, team.id, member.id)
        if (was && !now) await this.api.removeFromTeam(church.id, team.id, member.id)
      }
    }).then(made => {
      if (made) this._person.value?.close()
    })
  }

  /** @returns whether the person was taken out of the church */
  async removeMember(church: ChurchInfo, member: ChurchMember): Promise<boolean> {
    const name = member.name ?? member.email ?? member.id
    if (!(await this.confirm(t('church-console-confirm-remove', { name })))) return false
    return this.run(() => this.api.removeMember(church.id, member.id))
  }

  _onInvite = (event: ChurchInviteEvent): void => {
    const church = this._church
    if (!church) return
    const email = event.email.trim().toLowerCase()
    let made: MadeInvite | null = null
    void this.run(async () => {
      const invite = await this.api.invite(church.id, event.teams, email, event.role)
      made = {
        teamNames: event.teams.map(
          teamId => this._teams.find(each => each.id === teamId)?.name ?? church.name
        ),
        email,
        role: event.role,
        emailed: invite.emailed === true,
        url: inviteCodeLink(location.origin, invite.code),
      }
    }).then(() => {
      if (made) this._made = [made]
    })
  }

  _copied = (event: ChurchInviteCopiedEvent): void => {
    if (event.error) this.fail(event.error)
    else toast(t('church-console-invite-copied'))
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

  override render() {
    if (this._loading) return html`<p>${t('church-console-loading')}</p>`
    if (!this._signedIn)
      return html`<p>${t('church-console-signin')}</p><a href="/account">${t('menu-account')}</a> <a href="/join">${t('invite-join-link')}</a>`
    return html`<div class="stack">
      <a class="back" href="/account">${t('church-console-back')}</a>
      ${this._online ? nothing : html`<p role="status" id="offline-note">${t('church-console-offline')}</p>`}
      ${this._church ? this.renderChurch(this._church) : html`<p role="alert" id="church-missing">${t('church-console-missing')}</p>`}
    </div><app-modal ${ref(this._confirm)} type="confirm" size="small"></app-modal>`
  }

  /** The church's name, place and licence, and for an admin the way to change them */
  renderHead(church: ChurchInfo) {
    const place = [church.city, countryName(church.country, navigator.language)]
      .filter(Boolean)
      .join(', ')
    return html`<section class="panel head">
      <div class="title"><h2>${church.name}</h2><span class="role">${t(roleText[church.role])}</span></div>
      <p>${place}${church.ccliLicence ? html` · ${t('church-page-ccli', { number: church.ccliLicence })}` : nothing}</p>
      ${this._admin && !church.ccliLicence ? html`<p>${t('church-console-licence-missing')}</p>` : nothing}
      ${this._admin ? html`<button class="btn edit-details" ?disabled=${this._locked} @click=${() => this._details.value?.open()}>${t('church-page-details')}</button>` : nothing}
    </section>`
  }

  renderChurch(church: ChurchInfo) {
    const me = this._members.find(member => member.me)
    return html`${this.renderHead(church)}
      <church-teams .teams=${this._teams} ?admin=${this._admin} ?locked=${this._locked}></church-teams>
      <church-activity-link .churchId=${church.id}></church-activity-link>
      <church-activity-digest .churchId=${church.id} ?admin=${this._admin} ?locked=${this._locked}></church-activity-digest>
      <church-people .members=${this._members} .invites=${this._invites} .teams=${this._teams} ?admin=${this._admin} ?locked=${this._locked}></church-people>
      ${me ? html`<section class="panel"><button class="btn danger" id="leave-church" ?disabled=${this._locked} @click=${() => this.leave(church, me)}>${t('church-console-leave')}</button></section>` : nothing}
      ${
        this._admin
          ? html`<church-team-dialog ${ref(this._teamDialog)} .team=${this._teams.find(team => team.id === this._editing && !team.archivedAt) ?? null} ?locked=${this._locked}></church-team-dialog>
            <church-details-dialog ${ref(this._details)} .church=${church} ?locked=${this._locked}></church-details-dialog>
            <church-person-dialog ${ref(this._person)} .teams=${this._teams} ?locked=${this._locked}></church-person-dialog>
            <church-invite-dialog ${ref(this._invite)} .teams=${this._teams} .made=${this._made} ?locked=${this._locked}></church-invite-dialog>`
          : nothing
      }`
  }
}
customElements.define('church-page', ChurchPage)

declare global {
  interface HTMLElementTagNameMap {
    'church-page': ChurchPage
  }
}
