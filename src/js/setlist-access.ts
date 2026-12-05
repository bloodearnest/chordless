import { findSetlistSpace } from './all-spaces.ts'
import type { Space } from './data-types.ts'
import { ensureDefaultSpace, listSpaces } from './space.ts'
import { workerConnection } from './storage/space-storage.ts'
import { callWorker, TeamError } from './worker-call.ts'

async function linkedTeam(teamId: string): Promise<Space | undefined> {
  const find = async () => (await listSpaces()).find(space => space.team?.id === teamId)
  const existing = await find()
  if (existing?.team?.churchId) return existing
  const { checkTeamMemberships, churchTeams } = await import('./team-memberships.ts')
  if (existing) {
    // A copy from before the move needs to be adopted through the normal membership check.
    await checkTeamMemberships({ force: true })
    return find()
  }
  const team = (await churchTeams()).find(team => team.spaceId === teamId)
  if (!team) return undefined
  const { createLocalTeamSpace, withMembershipLock } = await import('./team-spaces.ts')
  return withMembershipLock(async () => (await find()) ?? createLocalTeamSpace(team))
}

/** Locate a setlist that hasn't reached the local IndexedDB database yet, then use normal sync. */
export async function syncLinkedSetlist(
  setlistId: string
): Promise<'ready' | 'sign-in' | 'denied' | 'unavailable' | 'sync-failed'> {
  if (!navigator.onLine) return 'unavailable'
  let teamId: string | null
  try {
    const response = await callWorker(
      { path: `/api/setlists/${encodeURIComponent(setlistId)}/access` },
      { ...workerConnection(), signedIn: undefined }
    )
    const access = (await response.json()) as { teamId: string | null }
    teamId = access.teamId
  } catch (error) {
    if (error instanceof TeamError && error.status === 401) return 'sign-in'
    if (error instanceof TeamError && error.status === 404) return 'denied'
    return 'unavailable'
  }

  try {
    const space = teamId
      ? await linkedTeam(teamId)
      : ((await listSpaces()).find(space => space.server) ?? (await ensureDefaultSpace()))
    if (!space) return 'sync-failed'
    if (!(await findSetlistSpace(setlistId, [space]))) {
      const { syncSpaceDataFor } = await import('./space-data-runtime.ts')
      await syncSpaceDataFor(space.id, { all: true })
    }
    return (await findSetlistSpace(setlistId, [space])) ? 'ready' : 'sync-failed'
  } catch {
    return 'sync-failed'
  }
}
