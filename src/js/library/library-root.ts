/** Where a library is on the Worker: a person's own, by its id, or a church's, by one of its teams. The two have the same routes after that */
import type { Space } from '../data-types.ts'

export interface LibraryRoot {
  /** What its routes begin with: `GET ${at}/songs` */
  at: '/api/v2/libraries/{scopeId}' | '/api/v2/teams/{scopeId}/library'
  scopeId: string
  /** The address of its songs, to tell one library from another by */
  name: string
}

export const libraryRoot = {
  personal: (libraryId: string): LibraryRoot => ({
    at: '/api/v2/libraries/{scopeId}',
    scopeId: libraryId,
    name: `/api/v2/libraries/${encodeURIComponent(libraryId)}/songs`,
  }),
  team: (teamId: string): LibraryRoot => ({
    at: '/api/v2/teams/{scopeId}/library',
    scopeId: teamId,
    name: `/api/v2/teams/${encodeURIComponent(teamId)}/library/songs`,
  }),
}

/** Where a space's library is, or null for a space with none on the server */
export function libraryRootOf(
  space: Pick<Space, 'server' | 'team'> | null | undefined
): LibraryRoot | null {
  if (space?.team?.churchId) return libraryRoot.team(space.team.id)
  if (space?.server) return libraryRoot.personal(space.server.libraryId)
  return null
}

/** Team routes in a church share one local library and must use the same Web Lock. */
export function librarySyncKey(root: LibraryRoot, name: string, team: boolean) {
  return team ? name : `${root.name}:${name}`
}
