/**
 * The paths and refusals the team space routes share (team-routes.ts): everything under `/api/space/<id>/`. A request is
 * checked for who is asking and what role they have in that space before anything else is looked at.
 */
import { jsonResponse } from './http.ts'

/** Why a request may do nothing in a space */
export type NoAccess = 'unauthenticated' | 'not-a-member'

/** The space id and the rest of the path, if this is a team space request */
export function teamSpacePath(path: string): { spaceId: string; rest: string } | null {
  const match = /^\/api\/space\/([^/]+)(\/.*)?$/.exec(path)
  if (!match) return null
  return { spaceId: decodeURIComponent(match[1]), rest: match[2] ?? '/' }
}

/** The answer for a request that may do nothing in the space */
export function refusal(why: NoAccess): Response {
  return why === 'unauthenticated'
    ? jsonResponse({ error: 'Sign in first' }, 401)
    : jsonResponse({ error: 'Not a member of this space' }, 403)
}
