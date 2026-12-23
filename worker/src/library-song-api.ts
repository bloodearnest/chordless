/** Internal song sync. Both direct library and team URLs resolve to a library on every request. */
import { z } from 'zod'
import { body, conditionalRead, errorBody, etagHeaders, invalid, json } from './api-contract.ts'
import type { LibraryOperation } from './library-api.ts'
import {
  changeSongState,
  listSongCreators,
  listSongs,
  putSong,
  readSongBundle,
} from './library-songs.ts'
import { bundle, metadata } from './song-contract.ts'

export const idPattern = /^[A-Za-z0-9_-]{1,64}$/
const id = z.string().regex(idPattern)
export const song = metadata
  .required()
  .extend({
    songUuid: id,
    hasScore: z.boolean().nullable(),
    contentHash: z.string().nullable(),
    fileRef: z.null(),
    version: z.int().positive(),
    modifiedAt: z.string(),
    deletedAt: z.string().optional(),
  })
  .strict()
  .meta({ id: 'LibrarySong' })
const creator = z
  .strictObject({ songUuid: id, at: z.string().nullable(), by: z.string().nullable() })
  .meta({ id: 'SongCreator' })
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
export const songOperations: LibraryOperation[] = [
  {
    method: 'get',
    path: '/songs',
    operationId: { libraries: 'listLibrarySongs', teams: 'listTeamSongs' },
    handler: ({ access, request }) => listSongs(access, request),
    request: conditionalRead,
    responses: {
      200: {
        description: 'Songs ordered by title and UUID',
        headers: etagHeaders,
        content: json(z.strictObject({ songs: z.array(song) })),
      },
      304: { description: 'Index unchanged', headers: etagHeaders },
    },
  },
  {
    method: 'get',
    path: '/song-creators',
    operationId: { libraries: 'listLibrarySongCreators', teams: 'listTeamSongCreators' },
    handler: ({ access }) => listSongCreators(access),
    responses: {
      200: {
        description: 'Who added each song and when, where the history of the library has it',
        content: json(z.strictObject({ creators: z.array(creator) })),
      },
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
    request: body(state),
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
    request: body(upload),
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
