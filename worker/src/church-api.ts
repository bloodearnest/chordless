/** Register the same operations for the Worker and the internal OpenAPI document. */
import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import { answer, authenticated, body, errorBody, invalid } from './api-contract.ts'
import { lookupInvite } from './church.ts'
import { ENTRY_ID } from './church-activity.ts'
import { activityOperations, teamSyncOperations } from './church-data-api.ts'
import { churchOperations, inviteDetails, limited } from './church-management-api.ts'
import type { D1Db } from './d1.ts'
import type { Env } from './env.ts'
import { privateResponse, Refusal, refusing } from './http.ts'
import { authenticate, type Identity, SESSION_PROVIDER, sessionProvider } from './identity.ts'

export interface ChurchRequest {
  request: Request
  env: Env
  db: D1Db
  identity: Identity
  params: Record<string, string>
}
type Action = (input: ChurchRequest) => Promise<Response>
export interface ChurchOperation extends RouteConfig {
  handler: Action
  // Some resources check membership before rejecting an unsupported method.
  fallback?: Action
  aliases?: string[]
}
type Area = 'church' | 'activity' | 'team'
const unavailable = {
  church: 'Churches are not available',
  activity: 'The activity is not available',
  team: 'Teams are not available',
}
function noStore(response: Response) {
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store')
  return new Response(response.body, { status: response.status, headers })
}

function dispatch(area: Area, handler?: Action, fallback?: Action): Handler<Api> {
  return async c => {
    const response = await refusing(async () => {
      const request = c.req.raw
      // Hono also sends HEAD to GET. Never run a read on HEAD.
      const action = request.method === 'HEAD' ? fallback : handler
      if (!action && area === 'activity') throw new Refusal(405, 'Method not allowed')
      const db = c.env.DB
      if (!db) throw new Refusal(503, unavailable[area])
      const identity = await authenticate(request, [sessionProvider(c.env)])
      if (!identity || identity.provider !== SESSION_PROVIDER)
        throw new Refusal(401, 'Sign in first')
      if (!action) throw new Refusal(404, 'Not found')
      return action({ request, env: c.env, db, identity, params: c.req.param() })
    })
    if (area === 'activity') return privateResponse(response, 'private, no-store')
    return area === 'church' ? noStore(response) : response
  }
}

function register(
  api: Hono<Api>,
  routes: RouteConfig[],
  area: Area,
  operations: ChurchOperation[]
) {
  const fallbacks = new Map<string, Action | undefined>()
  for (const { handler, fallback, aliases, ...op } of operations) {
    const pattern = (name: string) =>
      name === 'batchId'
        ? ENTRY_ID.source.slice(1, -1)
        : area === 'activity'
          ? '[A-Za-z0-9_-]{1,64}'
          : '[A-Za-z0-9_-]+'
    const runtime = (path: string) =>
      path.replace(/\{(\w+)\}/g, (_, name: string) => `:${name}{${pattern(name)}}`)
    const shape: Record<string, z.ZodString> = {}
    for (const [, name] of op.path.matchAll(/\{(\w+)\}/g))
      shape[name] = z.string().regex(new RegExp(`^${pattern(name)}$`))
    routes.push({
      ...authenticated,
      ...op,
      request: { ...op.request, ...(Object.keys(shape).length ? { params: z.object(shape) } : {}) },
      responses: {
        ...authenticated.responses,
        403: { description: 'Cross-origin request or insufficient permission', content: errorBody },
        404: { description: 'Resource unavailable', content: errorBody },
        503: { description: unavailable[area], content: errorBody },
        ...op.responses,
      },
    })
    const paths = [op.path, ...(aliases ?? [])].map(runtime)
    api.on(op.method, paths, dispatch(area, handler, fallback))
    for (const match of paths) fallbacks.set(match, fallback)
  }
  for (const [path, fallback] of fallbacks) api.all(path, dispatch(area, fallback, fallback))
}

export function registerChurches(api: Hono<Api>, routes: RouteConfig[]) {
  register(api, routes, 'church', churchOperations)
  register(api, routes, 'activity', activityOperations)
  register(api, routes, 'team', teamSyncOperations)

  // Invite previews are available before sign-in. Keep them outside authenticated dispatch.
  const lookup = '/api/church-invites/lookup'
  routes.push({
    method: 'post',
    path: lookup,
    operationId: 'lookupChurchInvite',
    tags: authenticated.tags,
    security: [],
    request: body(z.object({ code: z.string().min(1).max(200) })),
    responses: {
      200: answer('Invitation for the welcome page', inviteDetails),
      400: invalid,
      403: authenticated.responses[403],
      404: { description: 'Invitation unavailable', content: errorBody },
      429: limited,
      500: authenticated.responses[500],
      503: { description: unavailable.church, content: errorBody },
    },
  })
  api.all(lookup, async c =>
    noStore(
      await refusing(async () => {
        if (!c.env.DB) throw new Refusal(503, unavailable.church)
        if (c.req.raw.method !== 'POST') throw new Refusal(404, 'Not found')
        return lookupInvite(c.req.raw, c.env, c.env.DB)
      })
    )
  )
}
