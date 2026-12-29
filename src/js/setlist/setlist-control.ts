/**
 * Who controls a setlist, on this device (docs/PERSONAL_LAYER.md, "Who controls a setlist"): the one
 * who may change what everyone has, not only what they keep for themselves. Advisory: the client does
 * not offer the controls to anyone else, and asks before a change to a setlist someone else leads (the Worker
 * checks the same rule for a church's team, worker/src/team-setlists.ts, but cannot ask).
 */
import type { Person, Setlist, Space } from '../data-types.ts'
import { normalizeEmail, resolvePerson } from '../spaces/leaders.ts'
import type { TeamRole } from '../spaces/team-roles.ts'
import { mayChangeSetlist } from '../spaces/team-roles.ts'

/** Who is using the device in a space, as far as a leader can be told from the people */
export interface Me {
  /** The signed-in account's address, if signed in */
  email: string | null
  /** The person this device was told is its user, if it was told */
  chosenPersonId: string | null
}

/** Whether the person using the device is the setlist's leader: their address or the person chosen is the leader's */
export function leadsSetlist(
  setlist: Pick<Setlist, 'leaderId'>,
  people: Person[],
  me: Me
): boolean {
  const leader = resolvePerson(people, setlist.leaderId)
  if (!leader) return false
  if (me.chosenPersonId && resolvePerson(people, me.chosenPersonId)?.id === leader.id) return true
  const email = me.email ? normalizeEmail(me.email) : ''
  return Boolean(email) && leader.emails.some(each => normalizeEmail(each) === email)
}

/**
 * Whether the person using the device may change the setlist for everyone: in a personal space always; in a church's
 * team, an admin, its leader, and a worship leader who is on the team; in an older team by the role they have there, the
 * leader being found as above and, for a setlist whose leader cannot be found, the person who made it.
 */
export function controlsSetlist(
  setlist: Pick<Setlist, 'leaderId' | 'createdBy'>,
  space: Pick<Space, 'team'> | undefined,
  people: Person[],
  me: Me
): boolean {
  const role: TeamRole | null = space?.team?.role ?? null
  if (role === null) return true
  if (space?.team?.churchId) {
    if (role !== 'writer') return role === 'admin'
    // (`followed` is what the stored name is for being on the team; a device from before it was kept has none, and has only the person's teams)
    return space.team.followed !== false || leadsSetlist(setlist, people, me)
  }
  return mayChangeSetlist(role, leadsSetlist(setlist, people, me), madeUnled(setlist, people, me))
}

/** Whether nobody can be found to lead the setlist, and the person using the device made it: it is theirs */
function madeUnled(
  setlist: Pick<Setlist, 'leaderId' | 'createdBy'>,
  people: Person[],
  me: Me
): boolean {
  if (resolvePerson(people, setlist.leaderId)) return false
  return Boolean(me.email) && normalizeEmail(setlist.createdBy) === normalizeEmail(me.email)
}

/** Whether the setlist is a team's and someone else's: another person leads it, or nobody can be found to and another made it */
export function isSomeoneElses(
  setlist: Pick<Setlist, 'leaderId' | 'createdBy'>,
  space: Pick<Space, 'team'> | undefined,
  people: Person[],
  me: Me
): boolean {
  if (!space?.team) return false
  return !leadsSetlist(setlist, people, me) && !madeUnled(setlist, people, me)
}

/** Who a change that everyone could have is for: everyone; 'ask', as another person leads the setlist; or, for one who may not change it, only 'me' */
export type ChangeIsFor = 'everyone' | 'ask' | 'me'

export function changeIsFor(
  setlist: Pick<Setlist, 'leaderId' | 'createdBy'>,
  space: Pick<Space, 'team' | 'readOnly'>,
  people: Person[],
  me: Me
): ChangeIsFor {
  if (space.readOnly || !controlsSetlist(setlist, space, people, me)) return 'me'
  return isSomeoneElses(setlist, space, people, me) ? 'ask' : 'everyone'
}
