/** A link authorizes only GET on that share. Finding, creating or stopping it requires a setlist writer. */
import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import { answer, authenticated, body, errorBody, invalid } from './api-contract.ts'
import { privateResponse, Refusal, refusing } from './http.ts'
import { authenticate, SESSION_PROVIDER, sessionProvider } from './identity.ts'
import { bundle } from './library-song-api.ts'
import { setlistAccess } from './setlist-access.ts'
import { createShare, findShare, readShare, SETLIST_ID, stopShare } from './shares.ts'

const collection = '/api/shares'
const link = `${collection}/{shareId}`
const access = '/api/setlists/{setlistId}/access'
const sharePattern = 'sh_[A-Za-z0-9_-]{22}'
const linkPath = link.replace('{shareId}', `:shareId{${sharePattern}}`)
const shareId = z.string().regex(new RegExp(`^${sharePattern}$`))
const params = z.object({ shareId })
const setlistId = z.string().regex(SETLIST_ID)
const target = z.object({ setlistId })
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
  variantOf: nullable,
  variantLabel: text,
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
      songs: z.array(z.looseObject({ songUuid: text, songId: text, title: text })),
    }),
    songs: z.array(sharedSong),
  })
  .meta({ id: 'SharedSetlist' })
const headers = {
  ETag: { schema: { type: 'string' as const } },
  'Cache-Control': { schema: { type: 'string' as const, enum: ['no-cache'] } },
  'X-Robots-Tag': { schema: { type: 'string' as const, enum: ['noindex, nofollow'] } },
  Vary: { schema: { type: 'string' as const, enum: ['Authorization'] } },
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
      const identity = await authenticate(request, [sessionProvider(c.env)])
      if (!identity || identity.provider !== SESSION_PROVIDER)
        throw new Refusal(401, 'Sign in first')
      if (action === 'find' && request.method === 'GET')
        return findShare(db, identity.sub, request, now)
      if (action === 'create') return createShare(db, identity.sub, request, now)
      return stopShare(db, identity.sub, id, now, action === 'stop')
    }).then(privateResponse)
}

export function registerShares(api: Hono<Api>, routes: RouteConfig[]) {
  function route(op: RouteConfig, action: Action) {
    routes.push(op)
    api.on(op.method, op.path === link ? linkPath : op.path, share(action))
  }
  route(
    {
      ...authenticated,
      path: collection,
      method: 'get',
      operationId: 'findSetlistShare',
      request: { query: target },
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
      request: body(target),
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
      request: { params, headers: z.object({ 'If-None-Match': text.optional() }) },
      responses: {
        200: { ...answer('Current setlist and charts', shared), headers },
        304: { description: 'Share unchanged', headers },
        403: authenticated.responses[403],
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
      request: { params },
      responses: { ...errors, 204: { description: 'Share stopped' } },
    },
    'stop'
  )
  api.all(collection, share())
  api.all(linkPath, share())

  const locate = {
    ...authenticated,
    path: access,
    method: 'get',
    operationId: 'locateSetlist',
    request: { params: target },
    responses: {
      ...authenticated.responses,
      200: answer('Team ID, or null for a personal setlist', z.strictObject({ teamId: nullable })),
      404: { description: 'No such setlist', content: errorBody },
      503: { description: 'Setlists are not available', content: errorBody },
    },
  } satisfies RouteConfig
  routes.push(locate)
  const path = access.replace('{setlistId}', `:setlistId{${SETLIST_ID.source.slice(1, -1)}}`)
  const locateHandler: Handler<Api> = c =>
    c.req.raw.method === 'HEAD'
      ? c.notFound()
      : setlistAccess(c.req.raw, c.env, c.req.param().setlistId)
  api.on(locate.method, path, locateHandler)
}
