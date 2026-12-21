/** Internal song sync. Both direct library and team URLs resolve to a library on every request. */
import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import { authenticated, errorBody, json } from './api-contract.ts'
import { privateResponse, Refusal, refusing } from './http.ts'
import {
  authorizeLibrary,
  changeSongState,
  listSongs,
  putSong,
  readSongBundle,
} from './library-songs.ts'

const idPattern = '[A-Za-z0-9_-]{1,64}'
const id = z.string().regex(new RegExp(`^${idPattern}$`))
const text = z.string().nullable()
const object = z.record(z.string(), z.unknown()).nullable()
const metadata = z.object({
  songId: z.string().min(1).max(200),
  title: z.string().max(2000),
  ccli: text,
  key: text,
  licence: text,
  isDefault: z.boolean(),
  variantOf: text,
  variantLabel: z.string().max(200),
  importSource: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/)
    .nullable()
    .optional(),
  generator: z.int().min(1).max(9999).nullable().optional(),
  detection: object.optional(),
  form: object.optional(),
})
const song = metadata
  .required()
  .extend({
    songUuid: id,
    hasScore: z.boolean().nullable(),
    contentHash: text,
    fileRef: z.null(),
    version: z.int().positive(),
    modifiedAt: z.string(),
    deletedAt: z.string().optional(),
  })
  .strict()
  .meta({ id: 'LibrarySong' })
const bundle = z
  .object({
    format: z.literal(1),
    chordpro: z.string(),
    musicxml: text,
    base: z.string().optional(),
    editedFrom: z.string().min(1).max(128).optional(),
  })
  .meta({
    id: 'SongBundle',
    description: 'At most 8 MiB serialized. Include base and editedFrom together for edits.',
  })
const version = z.int().positive()
const upload = z
  .object({
    baseVersion: version.nullable(),
    song: metadata,
    bundle,
    batch: z.string().optional(),
    deleted: z.boolean().optional(),
  })
  .meta({ id: 'SongUpload' })
const state = z.object({ baseVersion: version, deleted: z.boolean() }).meta({ id: 'SongState' })
const saved = z.strictObject({ song, mergedInto: id.optional() }).meta({ id: 'SavedSong' })
const errors = {
  ...authenticated.responses,
  403: { description: 'Cross-origin request or insufficient permission', content: errorBody },
  404: { description: 'Library or song unavailable', content: errorBody },
  503: { description: 'Storage or content unavailable', content: errorBody },
}
const invalid = { description: 'Invalid request', content: errorBody }
const headers = { ETag: { schema: { type: 'string' as const } } }
const operations = [
  {
    method: 'get',
    suffix: '',
    operationId: { libraries: 'listLibrarySongs', teams: 'listTeamSongs' },
    handler: listSongs,
    request: { headers: z.object({ 'If-None-Match': z.string().optional() }) },
    responses: {
      200: {
        description: 'Songs ordered by title and UUID',
        headers,
        content: json(z.strictObject({ songs: z.array(song) })),
      },
      304: { description: 'Index unchanged', headers },
    },
  },
  {
    method: 'get',
    suffix: '/{songId}/bundle',
    operationId: { libraries: 'readLibrarySongBundle', teams: 'readTeamSongBundle' },
    handler: readSongBundle,
    responses: {
      200: {
        description: 'Metadata and song content',
        content: json(z.strictObject({ song, bundle })),
      },
    },
  },
  {
    method: 'patch',
    suffix: '/{songId}',
    operationId: { libraries: 'setLibrarySongState', teams: 'setTeamSongState' },
    handler: changeSongState,
    request: { body: { required: true, content: json(state) } },
    responses: {
      200: { description: 'Deleted or restored song', content: json(saved) },
      400: invalid,
      409: { description: 'Song changed elsewhere', content: errorBody },
    },
  },
  {
    method: 'put',
    suffix: '/{songId}',
    operationId: { libraries: 'putLibrarySong', teams: 'putTeamSong' },
    handler: putSong,
    request: { body: { required: true, content: json(upload) } },
    responses: {
      200: { description: 'Updated, unchanged or merged song', content: json(saved) },
      201: { description: 'New song', content: json(saved) },
      400: invalid,
      409: {
        description: 'Song changed or removed',
        content: json(z.object({ error: z.string(), current: z.union([song, z.null()]) })),
      },
      413: { description: 'Bundle too large', content: errorBody },
    },
  },
] as const

// HEAD is dispatched as GET by Hono. Only claim paths whose unsupported methods we own.
const paths = new RegExp(
  `^/api/(libraries|teams)/${idPattern}/(?:library/)?songs(?:/${idPattern}(?:/bundle)?)?$`
)
export const isSongPath = (path: string) => paths.test(path)

function authorized(scope: string, op?: (typeof operations)[number]): Handler<Api> {
  return async c => {
    const response = await refusing(async () => {
      const request = c.req.raw
      const { scopeId, songId } = c.req.param()
      const access = await authorizeLibrary(request, c.env, scope, scopeId)
      if (!op || request.method === 'HEAD') throw new Refusal(404, 'Not found')
      if (op.suffix === '') return op.handler(access, request)
      return op.handler(access, songId, request, c.env)
    })
    return privateResponse(response, 'private, no-store')
  }
}

export function registerLibrarySongs(api: Hono<Api>, routes: RouteConfig[]) {
  for (const scope of ['libraries', 'teams'] as const) {
    const root = `/api/${scope}/{scopeId}`
    const canonical = scope === 'teams' ? '/library/songs' : '/songs'
    const runtime = (path: string) => path.replace(/\{(\w+)\}/g, `:$1{${idPattern}}`)
    const allPaths = new Set<string>()
    for (const op of operations) {
      const params = op.suffix ? z.object({ scopeId: id, songId: id }) : z.object({ scopeId: id })
      routes.push({
        ...authenticated,
        path: root + canonical + op.suffix,
        method: op.method,
        operationId: op.operationId[scope],
        request: { params, ...('request' in op ? op.request : {}) },
        responses: { ...errors, ...op.responses },
      })
      const aliases = ['/songs', '/library/songs'].map(mid => runtime(root + mid + op.suffix))
      for (const path of aliases) allPaths.add(path)
      api.on(op.method, aliases, authorized(scope, op))
    }
    for (const path of allPaths) api.all(path, authorized(scope))
  }
}
