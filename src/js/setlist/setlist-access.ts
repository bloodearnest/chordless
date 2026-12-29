import { callWorker, TeamError } from '../account/worker-call.ts'
import { workerConnection } from '../account/worker-connection.ts'
import type { Space } from '../data-types.ts'
import { findSetlistSpace } from '../spaces/all-spaces.ts'
import { ensureDefaultSpace, listSpaces } from '../spaces/space.ts'

async function linkedTeam(teamId: string, deps: typeof device): Promise<Space | undefined> {
  const find = async () => (await deps.spaces()).find(space => space.team?.id === teamId)
  const existing = await find()
  if (existing?.team?.churchId) return existing
  if (existing) {
    // A copy from before the move needs to be adopted through the normal membership check.
    await deps.refreshTeams()
    return find()
  }
  const team = (await deps.churchTeams()).find(team => team.spaceId === teamId)
  if (!team) return undefined
  return deps.withMembershipLock(async () => (await find()) ?? deps.createTeam(team))
}

const device = {
  spaces: listSpaces,
  personalSpace: ensureDefaultSpace,
  findSetlist: findSetlistSpace,
  connection: workerConnection,
  online: () => navigator.onLine,
  /* v8 ignore start -- wiring to the app's membership and sync controllers; their behavior is tested there */
  refreshTeams: async () => {
    await (await import('../spaces/team-memberships.ts')).checkTeamMemberships({ force: true })
  },
  churchTeams: async () => (await import('../spaces/team-memberships.ts')).churchTeams(),
  withMembershipLock: async <T>(work: () => Promise<T>) =>
    (await import('../spaces/team-spaces.ts')).withMembershipLock(work),
  createTeam: async (
    team: Parameters<typeof import('../spaces/team-spaces.ts').createLocalTeamSpace>[0]
  ) => (await import('../spaces/team-spaces.ts')).createLocalTeamSpace(team),
  sync: async (id: string) =>
    (await import('../sync/space-data-runtime.ts')).syncSpaceDataFor(id, { all: true }),
  /* v8 ignore stop */
}

/** Locate a setlist that hasn't reached the local IndexedDB database yet, then use normal sync. */
export async function syncLinkedSetlist(
  setlistId: string,
  options: Partial<typeof device> = {}
): Promise<'ready' | 'sign-in' | 'denied' | 'unavailable' | 'sync-failed'> {
  const deps = { ...device, ...options }
  if (!deps.online()) return 'unavailable'
  let teamId: string | null
  try {
    const response = await callWorker(
      { path: `/api/setlists/${encodeURIComponent(setlistId)}/access` },
      { ...deps.connection(), signedIn: undefined }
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
      ? await linkedTeam(teamId, deps)
      : ((await deps.spaces()).find(space => space.server) ?? (await deps.personalSpace()))
    if (!space) return 'sync-failed'
    if (await deps.findSetlist(setlistId, [space])) return 'ready'
    await deps.sync(space.id)
    return (await deps.findSetlist(setlistId, [space])) ? 'ready' : 'sync-failed'
  } catch {
    return 'sync-failed'
  }
}
