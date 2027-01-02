/** Authenticated church administration and invitation calls. */

import { answerOf, type Route } from '../account/api-answer.ts'
import { callApi } from '../account/call-api.ts'
import { fetchBusinessApi, TeamError } from '../account/worker-call.ts'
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
/** What an invite is for, as the Worker says before anyone has signed in (`POST /api/v2/church-invites/lookup`) */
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
/** An invitation to the church that is still good, as an admin sees it (`GET /api/v2/churches/<id>/invites`) */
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

/** (`window.fetch` and who is signed in are read at each call: worker-connection.ts) */
const call = <R extends Route>(route: R, given: Parameters<typeof callApi<R>>[1]) =>
  callApi(route, given, workerConnection())

export const churchClient = {
  list: (): Promise<ChurchInfo[]> => call('GET /api/v2/churches', {}),
  matches: (licence: string): Promise<Pick<ChurchInfo, 'name' | 'city' | 'country'>[]> =>
    call('GET /api/v2/churches/matches', { query: { licence } }),
  create: (details: ChurchDetails) => call('POST /api/v2/churches', { body: details }),
  update: (churchId: string, details: ChurchDetails) =>
    call('PUT /api/v2/churches/{churchId}', { params: { churchId }, body: details }),
  teams: (churchId: string): Promise<ChurchTeam[]> =>
    call('GET /api/v2/churches/{churchId}/teams', { params: { churchId } }),
  members: (churchId: string): Promise<ChurchMember[]> =>
    call('GET /api/v2/churches/{churchId}/members', { params: { churchId } }),
  addTeam: (churchId: string, name: string) =>
    call('POST /api/v2/churches/{churchId}/teams', { params: { churchId }, body: { name } }),
  archiveTeam: (churchId: string, teamId: string) =>
    call('DELETE /api/v2/churches/{churchId}/teams/{teamId}', { params: { churchId, teamId } }),
  /** Delete an archived team for good, with what it holds */
  deleteTeam: (churchId: string, teamId: string) =>
    call('DELETE /api/v2/churches/{churchId}/teams/{teamId}', {
      params: { churchId, teamId },
      query: { permanent: '' },
    }),
  restoreTeam: (churchId: string, teamId: string) =>
    call('PUT /api/v2/churches/{churchId}/teams/{teamId}', { params: { churchId, teamId } }),
  /** An admin renames a team: every device takes the name at its next check of the teams */
  renameTeam: (churchId: string, teamId: string, name: string) =>
    call('PUT /api/v2/churches/{churchId}/teams/{teamId}/name', {
      params: { churchId, teamId },
      body: { name },
    }),
  /** An admin chooses the colour of a team's setlists' tags, or clears it (null) so that each device takes the palette's next */
  setTeamColour: (churchId: string, teamId: string, colour: string | null) =>
    call('PUT /api/v2/churches/{churchId}/teams/{teamId}/colour', {
      params: { churchId, teamId },
      body: { colour },
    }),
  /** An admin puts a member of the church on a team, or takes them off it */
  addToTeam: (churchId: string, teamId: string, personId: string) =>
    call('PUT /api/v2/churches/{churchId}/teams/{teamId}/people/{personId}', {
      params: { churchId, teamId, personId },
    }),
  removeFromTeam: (churchId: string, teamId: string, personId: string) =>
    call('DELETE /api/v2/churches/{churchId}/teams/{teamId}/people/{personId}', {
      params: { churchId, teamId, personId },
    }),
  setRole: (churchId: string, memberId: string, role: MemberRole) =>
    call('PUT /api/v2/churches/{churchId}/members/{memberId}', {
      params: { churchId, memberId },
      body: { role },
    }),
  removeMember: (churchId: string, memberId: string) =>
    call('DELETE /api/v2/churches/{churchId}/members/{memberId}', {
      params: { churchId, memberId },
    }),
  /** The invitations to the church that are still good (an admin's to see; a Worker from before them says there are none) */
  invites: (churchId: string): Promise<ChurchPendingInvite[]> =>
    call('GET /api/v2/churches/{churchId}/invites', { params: { churchId } }),
  /** An admin cancels an invitation: its link stops working */
  cancelInvite: (churchId: string, inviteId: string) =>
    call('DELETE /api/v2/churches/{churchId}/invites/{inviteId}', {
      params: { churchId, inviteId },
    }),
  /** Invite someone to the church, onto one or more of its teams: one invitation, one code */
  invite: (churchId: string, teams: string[], email: string, role: MemberRole) =>
    call('POST /api/v2/churches/{churchId}/invites', {
      params: { churchId },
      body: { email, role, teams },
    }),
  /**
   * What an invite's code is for, with no sign-in; null if it is not good (unknown, used, expired, or the team has
   * ended). Other failures (offline, too many tries) throw.
   */
  async lookupInvite(code: string): Promise<ChurchInviteLookup | null> {
    const response = await fetchBusinessApi('/api/v2/church-invites/lookup', {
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
    return answerOf('POST /api/v2/church-invites/lookup', response)
  },
  /** Join with a short code alone: the Worker finds the team from it */
  joinWithCode: (code: string) => call('POST /api/v2/church-invites/join', { body: { code } }),
  join: (teamId: string, code: string) =>
    call('POST /api/v2/church-invites/join', { body: { teamId, code } }),
}
