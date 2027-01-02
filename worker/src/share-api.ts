/** A link authorizes only GET on that share. Finding, creating or stopping it requires a setlist writer. */
import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import {
  answer,
  authenticated,
  body,
  conditionalRead,
  errorBody,
  etagHeaders,
  invalid,
  varyAuthorization,
} from './api-contract.ts'
import { pathRoutes } from './api-paths.ts'
import { privateResponse, Refusal, refusing } from './http.ts'
import { requireSession } from './identity.ts'
import { SETLIST_ID, setlistSong } from './personal-contract.ts'
import { setlistAccess } from './setlist-access.ts'
import { createShare, findShare, readShare, shareTarget, stopShare } from './shares.ts'
import { bundle } from './song-contract.ts'

const collection = '/api/v2/shares'
const link = `${collection}/{shareId}`
const access = '/api/v2/setlists/{setlistId}/access'
const sharePattern = /^sh_[A-Za-z0-9_-]{22}$/
const shareId = z.string().regex(sharePattern)

export function isShareDownload(path: string) {
  // (by v1's address too, which had no number: router.ts answers it that it is retired)
  const id = /^\/api\/(?:v\d+\/)?shares\/([^/]+)$/.exec(path)?.[1]
  return id !== undefined && sharePattern.test(id)
}

const setlistId = z.string().regex(SETLIST_ID)
const text = z.string()
const nullable = text.nullable()
const details = z.strictObject({ shareId, expiresAt: text }).meta({ id: 'ShareLink' })
const sharedSong = z.strictObject({
  songUuid: text,
  songId: text,
  title: text,
  ccli: nullable,
  key: nullable,
  licence: nullable,
  isDefault: z.boolean(),
  versionOf: nullable,
  versionLabel: text,
  version: z.int(),
  deletedChart: z.literal(true).optional(),
  bundle: bundle.nullable(),
})
const shared = details
  .extend({
    setlist: z.strictObject({
      setlistId,
      date: text,
      time: text,
      type: text,
      name: text,
      leader: nullable,
      note: text.optional(),
      songs: z.array(setlistSong),
    }),
    songs: z.array(sharedSong),
  })
  .meta({ id: 'SharedSetlist' })
const headers = {
  ...etagHeaders,
  'Cache-Control': { schema: { type: 'string' as const, enum: ['no-cache'] } },
  'X-Robots-Tag': { schema: { type: 'string' as const, enum: ['noindex, nofollow'] } },
  Vary: varyAuthorization,
}
const unavailable = { description: 'Sharing is not available', content: errorBody }
const missing = { description: 'No such share or setlist', content: errorBody }
const errors = { ...authenticated.responses, 404: missing, 503: unavailable }

type Action = 'read' | 'find' | 'create' | 'stop'
function share(action?: Action): Handler<Api> {
  return c =>
    refusing(async () => {
      const { DB: db, SONG_BUCKET: bucket } = c.env
      if (!db || !bucket) throw new Refusal(503, 'Sharing is not available')
      const request = c.req.raw
      const { shareId: id } = c.req.param()
      const now = new Date()
      // Hono sends HEAD to GET. It must still authenticate and must never read a chart.
      if (action === 'read' && request.method === 'GET')
        return readShare(db, bucket, request, id, now)
      const identity = await requireSession(request, c.env)
      if (action === 'find' && request.method === 'GET')
        return findShare(db, identity.sub, request, now)
      if (action === 'create') return createShare(db, identity.sub, request, now)
      return stopShare(db, identity.sub, id, now, action === 'stop')
    }).then(privateResponse)
}

export function registerShares(api: Hono<Api>, routes: RouteConfig[]) {
  const { register, runtime } = pathRoutes(api, routes, {
    shareId: sharePattern,
    setlistId: SETLIST_ID,
  })
  function route(op: RouteConfig, action: Action) {
    register(op, share(action))
  }
  route(
    {
      ...authenticated,
      path: collection,
      method: 'get',
      operationId: 'findSetlistShare',
      request: { query: shareTarget },
      responses: { ...errors, 200: answer('Active share', details) },
    },
    'find'
  )
  route(
    {
      ...authenticated,
      path: collection,
      method: 'post',
      operationId: 'createSetlistShare',
      request: body(shareTarget),
      responses: {
        ...errors,
        201: answer('New share', details),
        400: invalid,
        409: answer(
          'Already shared or changed concurrently',
          z.strictObject({ error: text, shareId: shareId.optional(), expiresAt: text.optional() })
        ),
      },
    },
    'create'
  )
  route(
    {
      tags: authenticated.tags,
      security: [],
      path: link,
      method: 'get',
      operationId: 'readSharedSetlist',
      request: conditionalRead,
      responses: {
        200: { ...answer('Current setlist and charts', shared), headers },
        304: { description: 'Share unchanged', headers },
        403: {
          description: 'Cross-origin request or retired client (CLIENT_UPDATE_REQUIRED)',
          content: errorBody,
        },
        404: missing,
        410: { description: 'Share expired or stopped', content: errorBody },
        500: authenticated.responses[500],
        503: unavailable,
      },
    },
    'read'
  )
  route(
    {
      ...authenticated,
      path: link,
      method: 'delete',
      operationId: 'stopSetlistShare',
      responses: { ...errors, 204: { description: 'Share stopped' } },
    },
    'stop'
  )
  api.all(collection, share())
  api.all(runtime(link), share())

  const locate = {
    ...authenticated,
    path: access,
    method: 'get',
    operationId: 'locateSetlist',
    responses: {
      ...authenticated.responses,
      200: answer('Team ID, or null for a personal setlist', z.strictObject({ teamId: nullable })),
      404: { description: 'No such setlist', content: errorBody },
      503: { description: 'Setlists are not available', content: errorBody },
    },
  } satisfies RouteConfig
  const locateHandler: Handler<Api> = c =>
    c.req.raw.method === 'HEAD'
      ? c.notFound()
      : setlistAccess(c.req.raw, c.env, c.req.param().setlistId)
  register(locate, locateHandler)
}
