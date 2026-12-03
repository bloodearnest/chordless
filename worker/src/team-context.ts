/**
 * What the team space routes need as the Worker has it: who is asking (the identity providers) and the space's state in D1,
 * for joining spaces and looking after their people. Who is asking, and their role, is settled in team-routes.ts first.
 */

import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { googleKind } from './google-address.ts'
import { authenticate, type IdentityProvider, sessionProvider } from './identity.ts'
import { sendInviteEmail } from './invite-email.ts'
import type { AdminContext } from './team-admin.ts'
import { type LiveSockets, spacesOf, TeamSpaceState } from './team-state.ts'
import { tracedFetch, tracedStub } from './trace.ts'

/** What a test replaces; the real ones are the defaults */
export interface TeamDeps {
  providers?: IdentityProvider[]
  /** The `fetch` that asks DNS whether an invited address's mail is Google's (google-address.ts) */
  dnsFetch?: typeof fetch
  now?: () => number
}

/** What a request uses to know who is asking: the real one unless a test gives its own */
function resolve(env: Env, deps: TeamDeps) {
  return { providers: deps.providers ?? [sessionProvider(env)] }
}

/** A space's live room, asked for only when a socket is opened or closed */
function socketsOf(rooms: NonNullable<Env['TEAM_ROOM']>, spaceId: string): LiveSockets {
  const room = () => rooms.get(rooms.idFromName(spaceId))
  return {
    fetch: request => room().fetch(request),
    dropSockets: identity => room().dropSockets(identity),
  }
}

/** A space, by its id: its state is in D1 (team-state.ts), its sockets in its live room */
const roomsOf = (env: Env) => (spaceId: string) =>
  tracedStub(
    new TeamSpaceState(env.DB as D1Db, spaceId, {
      sockets: env.TEAM_ROOM && socketsOf(env.TEAM_ROOM, spaceId),
    }),
    'TeamSpace'
  )

/** What joining a space and looking after its people need */
export function createAdminContext(env: Env, deps: TeamDeps = {}): AdminContext {
  const { providers } = resolve(env, deps)
  return {
    identify: request => authenticate(request, providers),
    room: roomsOf(env),
    spacesOf: identity => spacesOf(env.DB as D1Db, identity),
    sendInviteEmail: input => sendInviteEmail(env, input),
    googleKind: email => googleKind(email, tracedFetch(deps.dnsFetch)),
    async allowInviteLookup(request) {
      if (!env.INVITE_LOOKUP) return true
      try {
        const key = request.headers.get('CF-Connecting-IP') ?? 'unknown'
        return (await env.INVITE_LOOKUP.limit({ key })).success !== false
      } catch {
        // (a limit that cannot be asked is no reason to refuse)
        return true
      }
    },
  }
}
