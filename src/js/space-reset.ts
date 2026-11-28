/**
 * Starting a church's team afresh on this device: what the device holds of it is thrown away and fetched again from Chordless,
 * which is the one copy that counts (a Drive team could be reset from Drive; this is the same for a team Chordless holds). For a
 * device whose copy went wrong: what is on it and not yet sent is lost, which the person is told before.
 *
 * It is the team taken off the device and set up again by the check for the person's teams, so there is nothing new to go wrong
 * in the middle. The server is asked first: with no way to fetch it again, the team is left as it is.
 */
import { churchClient } from './church-client.ts'
import type { Space } from './data-types.ts'
import { setCurrentSpace } from './space.ts'
import { removeSpaceFromDevice } from './space-deletion.ts'
import { acceptTeam, checkTeamMemberships } from './team-memberships.ts'

/** What a reset uses (a test gives its own) */
export interface ResetDeps {
  /** Ask the church for its teams: fails when the server cannot be reached */
  reachable?: (churchId: string) => Promise<unknown>
  remove?: (space: Space) => Promise<{ wasCurrent: boolean }>
  /** Set the person's teams up on this device again */
  setUp?: () => Promise<{ added: Space[] }>
  setCurrent?: (space: Space) => Promise<void>
}

/* v8 ignore start -- the real ones need the device's database and the Worker: the rule below is what the tests hold */
const real: Required<ResetDeps> = {
  reachable: churchId => churchClient.teams(churchId),
  remove: space => removeSpaceFromDevice(space),
  setUp: () => checkTeamMemberships({ force: true }),
  setCurrent: async space => void (await setCurrentSpace(space.id, space.name)),
}
/* v8 ignore stop */

/**
 * Reset a church's team on this device.
 * @returns the team's new space, and whether the one it replaced was the one in use
 * @throws if the server cannot be reached (nothing is changed), or the team is not set up again (it can be, by asking for the teams)
 */
export async function resetChurchTeam(
  space: Space,
  deps: ResetDeps = {}
): Promise<{ space: Space; wasCurrent: boolean }> {
  const { reachable, remove, setUp, setCurrent } = { ...real, ...deps }
  const team = space.team
  if (!team?.churchId) throw new Error('Not a church’s team')
  await reachable(team.churchId)
  const { wasCurrent } = await remove(space)
  // (taken off on purpose: this is the one time it is put back by itself)
  acceptTeam(team.id)
  const { added } = await setUp()
  const again = added.find(each => each.team?.id === team.id)
  if (!again) throw new Error('The team was not set up again')
  if (wasCurrent) await setCurrent(again)
  return { space: again, wasCurrent }
}
