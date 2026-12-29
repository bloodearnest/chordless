/** Authenticated church administration and invitation calls. */

import { callWorker, fetchBusinessApi, TeamError, type WorkerCall } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'
import type { MemberRole } from './team-roles.ts'

/** Team membership may have changed. */
export class ChurchTeamsChangedEvent extends Event {
  static readonly type = 'church-teams:changed'
  constructor() {
    super(ChurchTeamsChangedEvent.type)
  }
}

export interface ChurchInfo {
  id: string
  name: string
  country: string
  city: string
  postcode: string | null
  ccliLicence: string | null
  licences: Record<string, unknown>
  role: MemberRole
}
export interface ChurchTeam {
  id: string
  name: string
  archivedAt: string | null
  /** Whether the team is the person's: one they are on, or any team to an admin (the stored name for it) */
  followed: number
  /** The colour (`#rrggbb`) an admin chose for its setlists' tags; none until one is chosen */
  colour?: string | null
  /** The accounts on the team, shown to an admin */
  people?: string[]
}
export interface ChurchMember {
  id: string
  name: string | null
  /** An address, for an admin looking at a member with no name */
  email?: string | null
  /** 1 for the person asking: the one who can leave */
  me?: number
  role: MemberRole
  joinedAt: string
}
/** What an invite is for, as the Worker says before anyone has signed in (`POST /api/church-invites/lookup`) */
export interface ChurchInviteLookup {
  /** The first team, and what a Worker from before an invitation could hold several says */
  teamId: string
  teamName: string
  /** The teams it is onto (a Worker from before several says none: the first is the only one) */
  teams?: { id: string; name: string }[]
  churchName: string
  role: MemberRole
  /** The address the invite was sent to */
  email: string
}
/** An invitation to the church that is still good, as an admin sees it (`GET /api/churches/<id>/invites`) */
export interface ChurchPendingInvite {
  /** What to cancel it by (not the code) */
  id: string
  email: string
  role: MemberRole
  /** The live teams it is onto */
  teams: { id: string; name: string }[]
  createdAt: string
  expiresAt: string
  /** Whether Chordless emailed it (else the admin passed the link on) */
  emailed: boolean
}
export type ChurchDetails = Pick<
  ChurchInfo,
  'name' | 'country' | 'city' | 'postcode' | 'ccliLicence' | 'licences'
>

async function call<T>(
  path: string,
  method: WorkerCall['method'] = 'GET',
  body?: unknown
): Promise<T> {
  const response = await callWorker({ path, method, body }, workerConnection())
  return response.status === 204 ? (undefined as T) : response.json()
}
const church = (id: string) => `/api/churches/${encodeURIComponent(id)}`
const team = (id: string, teamId: string) => `${church(id)}/teams/${encodeURIComponent(teamId)}`
export const churchClient = {
  list: () => call<ChurchInfo[]>('/api/churches'),
  matches: (licence: string) =>
    call<Pick<ChurchInfo, 'name' | 'city' | 'country'>[]>(
      `/api/churches/matches?licence=${encodeURIComponent(licence)}`
    ),
  create: (details: ChurchDetails) => call<{ id: string }>('/api/churches', 'POST', details),
  update: (id: string, details: ChurchDetails) => call<{ id: string }>(church(id), 'PUT', details),
  teams: (id: string) => call<ChurchTeam[]>(`${church(id)}/teams`),
  members: (id: string) => call<ChurchMember[]>(`${church(id)}/members`),
  addTeam: (id: string, name: string) =>
    call<{ id: string }>(`${church(id)}/teams`, 'POST', { name }),
  archiveTeam: (id: string, teamId: string) => call<void>(team(id, teamId), 'DELETE'),
  /** Delete an archived team for good, with what it holds */
  deleteTeam: (id: string, teamId: string) => call<void>(`${team(id, teamId)}?permanent`, 'DELETE'),
  restoreTeam: (id: string, teamId: string) => call<void>(team(id, teamId), 'PUT'),
  /** An admin renames a team: every device takes the name at its next check of the teams */
  renameTeam: (id: string, teamId: string, name: string) =>
    call<void>(`${team(id, teamId)}/name`, 'PUT', { name }),
  /** An admin chooses the colour of a team's setlists' tags, or clears it (null) so that each device takes the palette's next */
  setTeamColour: (id: string, teamId: string, colour: string | null) =>
    call<void>(`${team(id, teamId)}/colour`, 'PUT', { colour }),
  /** An admin puts a member of the church on a team, or takes them off it */
  addToTeam: (id: string, teamId: string, account: string) =>
    call<void>(`${team(id, teamId)}/people/${encodeURIComponent(account)}`, 'PUT'),
  removeFromTeam: (id: string, teamId: string, account: string) =>
    call<void>(`${team(id, teamId)}/people/${encodeURIComponent(account)}`, 'DELETE'),
  setRole: (id: string, account: string, role: MemberRole) =>
    call<void>(`${church(id)}/members/${encodeURIComponent(account)}`, 'PUT', { role }),
  removeMember: (id: string, account: string) =>
    call<void>(`${church(id)}/members/${encodeURIComponent(account)}`, 'DELETE'),
  /** The invitations to the church that are still good (an admin's to see; a Worker from before them says there are none) */
  invites: (id: string) => call<ChurchPendingInvite[]>(`${church(id)}/invites`),
  /** An admin cancels an invitation: its link stops working */
  cancelInvite: (id: string, inviteId: string) =>
    call<void>(`${church(id)}/invites/${encodeURIComponent(inviteId)}`, 'DELETE'),
  /** Invite someone to the church, onto one or more of its teams: one invitation, one code */
  invite: (id: string, teams: string[], email: string, role: MemberRole) =>
    call<{ code: string; expiresAt: string; emailed?: boolean }>(`${church(id)}/invites`, 'POST', {
      email,
      role,
      teams,
    }),
  /**
   * What an invite's code is for, with no sign-in; null if it is not good (unknown, used, expired, or the team has
   * ended). Other failures (offline, too many tries) throw.
   */
  async lookupInvite(code: string): Promise<ChurchInviteLookup | null> {
    const response = await fetchBusinessApi('/api/church-invites/lookup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    if (response.status === 404) return null
    if (!response.ok)
      throw new TeamError(
        response.status === 429
          ? 'Too many tries: wait a minute'
          : `Could not look the invite up (${response.status})`,
        response.status
      )
    return (await response.json()) as ChurchInviteLookup
  },
  /** Join with a short code alone: the Worker finds the team from it */
  joinWithCode: (code: string) =>
    call<{ churchId: string; teamId: string; teams?: string[] }>(
      '/api/church-invites/join',
      'POST',
      {
        code,
      }
    ),
  join: (teamId: string, code: string) =>
    call<{ churchId: string; teamId: string; teams?: string[] }>(
      '/api/church-invites/join',
      'POST',
      { teamId, code }
    ),
}
