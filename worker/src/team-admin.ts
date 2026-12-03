/**
 * Joining a team space and looking after its people (docs/SPACES.md, "Setting up and
 * joining a team space"): the space itself, not what it holds (space-data.ts).
 *
 *   GET    /api/spaces                                      the spaces you are in (for a device that has not set them up)
 *   POST   /api/spaces/join             {spaceId, code}         join with an invite
 *   POST   /api/spaces/invite           {spaceId, code}         what an invite is for (no sign-in: the page asks it first)
 *   GET    /api/space/<id>/invites                              admin: the open invites
 *   POST   /api/space/<id>/invites      {role, email}           admin: a new one, with its code
 *   DELETE /api/space/<id>/invites/<id>                         admin: revoke
 *   GET    /api/space/<id>/members                              a member: the people in the space, the owner first
 *   PUT    /api/space/<id>/members/<email> {role}               admin: change a role
 *   DELETE /api/space/<id>/members/<email>                      admin: remove
 *   POST   /api/space/<id>/leave                                a member: leave
 *   GET    /api/space/<id>/licence                              a member: the CCLI licence number (an admin
 *                                                               also gets the log of its changes)
 *   PUT    /api/space/<id>/licence      {ccliLicence}           a writer sets it where there is none;
 *                                                               an admin changes or clears it
 *   DELETE /api/space/<id>                                      owner: end sharing
 *
 * A role may only act on those below it: an admin looks after writers and readers, the owner after
 * admins too. The owner is never a member to change or remove.
 */

import { cleanLicence, MAX_LICENCE_LENGTH } from '../../src/js/ccli-licence.ts'
import {
  asMemberRole,
  atLeast,
  type MemberRole,
  outranks,
  type TeamRole,
} from '../../src/js/team-roles.ts'
import type { GoogleKind } from './google-address.ts'
import { answering, jsonResponse, Refusal, readJson } from './http.ts'
import type { Identity } from './identity.ts'
import type { InviteEmailInput } from './invite-email.ts'
import { refusal } from './team-api.ts'
import type { MySpace, SpaceInfo, TeamSpaceApi } from './team-state.ts'
import { annotateRequest } from './trace.ts'

/** What these routes need from the Worker */
export interface AdminContext {
  /** Who is asking, from the ID token; null if no one */
  identify(request: Request): Promise<Identity | null>
  room(spaceId: string): TeamSpaceApi
  /** The spaces this person is in */
  spacesOf(identity: Identity): Promise<MySpace[]>
  /** Whether an address looks like a Google account's (google-address.ts) */
  googleKind(email: string): Promise<{ kind: GoogleKind; ms: number }>
  /** Whether this sender may look an invite up now (a limit that cannot be asked allows it) */
  allowInviteLookup(request: Request): Promise<boolean>
  /** Mail an invite to the address it is for; whether it was handed over (false: held back, or it could not be sent) */
  sendInviteEmail(input: InviteEmailInput): Promise<boolean>
}

function asRole(value: unknown): MemberRole {
  const role = asMemberRole(value)
  if (!role) throw new Refusal(400, 'Not a role')
  return role
}

/** A licence number as the body gave it: tidied, and refused where it is not text or is too long */
function licenceFrom(value: unknown): string {
  if (typeof value !== 'string')
    throw new Refusal(400, 'A licence number is text (empty to clear it)')
  const licence = cleanLicence(value)
  if (licence.length > MAX_LICENCE_LENGTH) throw new Refusal(400, 'That licence number is too long')
  return licence
}

/** GET /api/spaces: the spaces the person is in, with their role in each */
export function handleListSpaces(request: Request, ctx: AdminContext): Promise<Response> {
  return answering('Team space admin', async () => {
    const identity = await ctx.identify(request)
    if (!identity) return refusal('unauthenticated')
    return jsonResponse(await ctx.spacesOf(identity))
  })
}

/** What a code looks like (the Worker makes them: 128 random bits as URL-safe text), so anything else is not one */
const INVITE_CODE = /^[A-Za-z0-9_-]{16,64}$/

/**
 * POST /api/spaces/invite: what an invite is for, before anyone has signed in, so the page can welcome
 * them and say what to do ("You are invited to Grace Church as a team member"). It tells whoever
 * holds the code the team's name, the role and the address it was sent to: the code is a secret meant for
 * that person. A code that is not good is just that, and one of the wrong shape makes no query; the
 * lookups of one sender are limited (docs/SECURITY.md, "Probing for team spaces").
 */
export function handleInviteLookup(request: Request, ctx: AdminContext): Promise<Response> {
  return answering('Team space admin', async () => {
    if (!(await ctx.allowInviteLookup(request))) {
      return jsonResponse({ error: 'Too many tries: wait a minute' }, 429)
    }
    const { spaceId, code } = await readJson(request)
    if (
      typeof spaceId !== 'string' ||
      typeof code !== 'string' ||
      !SPACE_ID.test(spaceId) ||
      !INVITE_CODE.test(code)
    ) {
      return jsonResponse({ error: 'This invite is not valid' }, 404)
    }
    const info = await ctx.room(spaceId).inviteInfo(code)
    annotateRequest({ 'chordless.invite.found': info ? 'yes' : 'no' })
    if (!info) return jsonResponse({ error: 'This invite is not valid' }, 404)
    const { kind, ms } = await ctx.googleKind(info.email)
    annotateRequest({
      'chordless.invite.role': info.role,
      'chordless.invite.google_kind': kind,
      'chordless.invite.dns_ms': ms,
    })
    return jsonResponse({
      teamName: info.teamName,
      role: info.role,
      email: info.email,
      google: kind,
    })
  })
}

/** POST /api/spaces/join: use an invite. A code that is not good is just that, whatever the reason */
export function handleJoin(request: Request, ctx: AdminContext): Promise<Response> {
  return answering('Team space admin', async () => {
    const identity = await ctx.identify(request)
    if (!identity) return refusal('unauthenticated')
    const { spaceId, code } = await readJson(request)
    if (typeof spaceId !== 'string' || typeof code !== 'string' || !SPACE_ID.test(spaceId)) {
      return jsonResponse({ error: 'This invite is not valid' }, 404)
    }
    const room = ctx.room(spaceId)
    // (for the telemetry: whether they join with another address than the one it was sent to)
    const info = await room.inviteInfo(code)
    const role = await room.redeemInvite(code, identity)
    if (info && role && role !== 'other-account') {
      annotateRequest({
        'chordless.invite.role': info.role,
        'chordless.invite.joined_as_other': info.email === identity.email ? 'no' : 'yes',
      })
    }
    if (role === 'other-account') {
      // (they hold the code, so telling them it is for someone else gives nothing away)
      return jsonResponse({ error: 'This invite was sent to a different Google account' }, 403)
    }
    return role
      ? jsonResponse({ spaceId, role })
      : jsonResponse({ error: 'This invite is not valid' }, 404)
  })
}

/** An email address, as loosely as it takes to tell one from a mistake */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** What a space id looks like (they are made here, so anything else is not one) */
export const SPACE_ID = /^[A-Za-z0-9_-]{8,64}$/

/** What an admin route is given: the request, the space, who is asking, and the path's parts */
interface AdminCall {
  request: Request
  ctx: AdminContext
  room: TeamSpaceApi
  spaceId: string
  identity: Identity
  role: TeamRole
  /** What the route's path captured */
  params: string[]
  /** Refuse unless the person outranks this role: an admin may act on those below them; the owner on everyone */
  above(target: TeamRole): void
}

interface AdminRoute {
  methods: string[]
  /** The rest of the path, after /api/space/<id> */
  path: RegExp
  /** The least role it needs (any member, if none) */
  needs?: TeamRole
  run(call: AdminCall): Promise<Response>
}

const done = () => new Response(null, { status: 204 })

const ADMIN_ROUTES: AdminRoute[] = [
  {
    methods: ['GET'],
    path: /^\/members$/,
    run: async ({ room }) => jsonResponse(await room.members()),
  },
  {
    methods: ['GET'],
    path: /^\/invites$/,
    needs: 'admin',
    run: async ({ room }) => jsonResponse(await room.invites()),
  },
  {
    methods: ['POST'],
    path: /^\/invites$/,
    needs: 'admin',
    async run({ request, ctx, room, spaceId, identity, above }) {
      const body = await readJson(request)
      const target = asRole(body.role)
      above(target)
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      if (!EMAIL.test(email) || email.length > 254) {
        throw new Refusal(400, 'An invite is for an email address')
      }
      const made = await room.createInvite(target, email, identity)
      // (the invite is made whether or not the mail goes: its link is shown for the admin to pass on)
      const emailed = await ctx.sendInviteEmail({
        origin: new URL(request.url).origin,
        spaceId,
        teamName: ((await room.info()) as SpaceInfo).name,
        role: target,
        to: email,
        by: identity,
        code: made.code,
      })
      if (emailed) await room.markInviteEmailed(made.code)
      return jsonResponse({ ...made, emailed })
    },
  },
  {
    methods: ['DELETE'],
    path: /^\/invites\/([0-9a-f]+)$/,
    needs: 'admin',
    run: async ({ room, params: [id] }) =>
      (await room.revokeInvite(id)) ? done() : jsonResponse({ error: 'No such invite' }, 404),
  },
  {
    methods: ['PUT', 'DELETE'],
    path: /^\/members\/([^/]+)$/,
    needs: 'admin',
    async run({ request, room, params: [who], above }) {
      const email = decodeURIComponent(who).toLowerCase()
      // (any address the team knows them by names them)
      const current = (await room.members()).find(
        each => each.email === email || each.emails?.includes(email)
      )
      if (!current) return jsonResponse({ error: 'No such member' }, 404)
      above(current.role)
      if (request.method === 'PUT') {
        const target = asRole((await readJson(request)).role)
        above(target)
        await room.setRoleByEmail(email, target)
      } else {
        await room.removeByEmail(email)
      }
      return done()
    },
  },
  {
    methods: ['POST'],
    path: /^\/leave$/,
    async run({ room, identity, role }) {
      if (role === 'owner') throw new Refusal(400, 'The owner cannot leave: end sharing instead')
      await room.removeMember(identity)
      return done()
    },
  },
  {
    methods: ['GET'],
    path: /^\/licence$/,
    async run({ room, role }) {
      const { ccliLicence, history } = await room.licence()
      return jsonResponse(atLeast(role, 'admin') ? { ccliLicence, history } : { ccliLicence })
    },
  },
  {
    methods: ['PUT'],
    path: /^\/licence$/,
    needs: 'writer',
    async run({ request, room, identity, role }) {
      const next = licenceFrom((await readJson(request)).ccliLicence)
      const { ccliLicence: current } = await room.licence()
      if (current && current !== next && !atLeast(role, 'admin')) {
        throw new Refusal(403, 'Only an admin can change the licence number')
      }
      await room.setLicence(next || null, identity)
      return jsonResponse({ ccliLicence: next || null })
    },
  },
  {
    methods: ['DELETE'],
    path: /^\/$/,
    needs: 'owner',
    async run({ room, identity }) {
      await room.destroy(identity)
      return done()
    },
  },
]

/** Whether the admin routes serve this path (the rest is the storage API's) */
export function isAdminRoute(rest: string): boolean {
  return ADMIN_ROUTES.some(route => route.path.test(rest))
}

/** The admin routes of one space, for someone whose role in it is `role` (checked by the caller) */
export function handleSpaceAdmin(
  request: Request,
  { spaceId, rest }: { spaceId: string; rest: string },
  ctx: AdminContext,
  { identity, role }: { identity: Identity; role: TeamRole }
): Promise<Response> {
  return answering('Team space admin', async () => {
    for (const route of ADMIN_ROUTES) {
      const match = route.path.exec(rest)
      if (!match || !route.methods.includes(request.method)) continue
      if (route.needs && !atLeast(role, route.needs)) {
        throw new Refusal(403, `This needs the ${route.needs} role`)
      }
      return route.run({
        request,
        ctx,
        room: ctx.room(spaceId),
        spaceId,
        identity,
        role,
        params: match.slice(1),
        above(target) {
          if (!outranks(role, target)) throw new Refusal(403, 'Only a higher role can do that')
        },
      })
    }
    return jsonResponse({ error: 'Not found' }, 404)
  })
}
