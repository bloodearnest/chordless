/** Internal song sync. Both direct library and team URLs resolve to a library on every request. */
import { z } from 'zod'
import { errorBody, json } from './api-contract.ts'
import type { LibraryOperation } from './library-api.ts'
import { changeSongState, listSongs, putSong, readSongBundle } from './library-songs.ts'

export const idPattern = '[A-Za-z0-9_-]{1,64}'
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
export const song = metadata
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
export const bundle = z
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
const invalid = { description: 'Invalid request', content: errorBody }
const headers = { ETag: { schema: { type: 'string' as const } } }
export const songOperations: LibraryOperation[] = [
  {
    method: 'get',
    path: '/songs',
    operationId: { libraries: 'listLibrarySongs', teams: 'listTeamSongs' },
    handler: ({ access, request }) => listSongs(access, request),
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
    path: '/songs/{songId}/bundle',
    operationId: { libraries: 'readLibrarySongBundle', teams: 'readTeamSongBundle' },
    handler: ({ access, params }) => readSongBundle(access, params.songId),
    responses: {
      200: {
        description: 'Metadata and song content',
        content: json(z.strictObject({ song, bundle })),
      },
    },
  },
  {
    method: 'patch',
    path: '/songs/{songId}',
    operationId: { libraries: 'setLibrarySongState', teams: 'setTeamSongState' },
    handler: ({ access, params, request, env }) =>
      changeSongState(access, params.songId, request, env),
    request: { body: { required: true, content: json(state) } },
    responses: {
      200: { description: 'Deleted or restored song', content: json(saved) },
      400: invalid,
      409: { description: 'Song changed elsewhere', content: errorBody },
    },
  },
  {
    method: 'put',
    path: '/songs/{songId}',
    operationId: { libraries: 'putLibrarySong', teams: 'putTeamSong' },
    handler: ({ access, params, request, env }) => putSong(access, params.songId, request, env),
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
]
