/**
 * A team space's pad sets, for its members (docs/ACCOUNT.md, "Pad sets and the media player"): the audio in
 * the space's own `pads/` folder, passed through and never kept. Everything under
 * `/api/space/<id>/pads`:
 *
 *   GET  /pads                         the sets
 *   POST /pads             {name}      {ref}: the set of that name, made if there is none
 *   GET  /pads/<set>/files             the set's files
 *   PUT  /pads/<set>/files/<key>       a key's audio (audio/mpeg, up to MAX_PAD_BYTES)
 *   POST /pads/<set>/trash             admins: put the set's files in the bin, to fill it again
 *   GET  /pads/files/<ref>             a file's audio, streamed from storage
 *
 * Roles (docs/CHURCHES.md, "Roles"): any member may read and upload, readers too, but an upload only
 * adds: a set that is already there, or a key the set has, is replaced only by an admin (who bins
 * the old files first). So a team member cannot wipe the team's pads by mistake; they give the set
 * another name. Only sets and files the space's tree holds are reached.
 */
import { z } from 'zod'
import { normalizePadKey, PAD_FILE_KEYS } from '../../src/js/media/pad-keys.ts'
import { atLeast, type TeamRole } from '../../src/js/spaces/team-roles.ts'
import type { PadStorage } from '../../src/js/storage/types.ts'
import { audioContent, errorBody, json } from './api-contract.ts'
import { jsonResponse, mediaType, Refusal, readCappedBuffer } from './http.ts'
import type { LibraryOperation } from './library-api.ts'
import { readBody } from './request.ts'

/**
 * The largest file taken by the route for one key, which the Worker holds more than one copy of. A whole set, as the app
 * uploads it, is staged and may have larger ones (`MAX_SET_PAD_BYTES`)
 */
export const MAX_PAD_BYTES = 20 * 1024 * 1024

/** The longest name a pad set is given */
const MAX_SET_NAME = 100

/** What the pad routes need of the space */
export interface PadContext {
  pads: PadStorage
  role: TeamRole
  /** Whether the ref is in the space's tree */
  owned(ref: string): Promise<boolean>
}

const notFound = () => jsonResponse({ error: 'No such pad set' }, 404)

/** The audio of an upload, refused if it is not a pad or is too big */
export async function padAudio(request: Request, limit: number): Promise<ArrayBuffer> {
  if (mediaType(request) !== 'audio/mpeg')
    throw new Refusal(415, 'A pad is an MP3 file (audio/mpeg)')
  const audio = await readCappedBuffer(request, limit)
  if (!audio) {
    throw new Refusal(413, `That pad file is too big: it can be up to ${limit / 1024 / 1024} MB`)
  }
  if (audio.byteLength === 0) throw new Refusal(400, 'That pad file is empty')
  return audio
}

export const audioErrors = (limit: number) => ({
  400: { description: 'Invalid pad key or empty audio', content: errorBody },
  413: { description: `Audio exceeds ${limit / 1024 / 1024} MiB`, content: errorBody },
  415: { description: 'Expected audio/mpeg', content: errorBody },
})
const NAME = `A pad set’s name is one line of text, up to ${MAX_SET_NAME} characters`
const FILES = 'A complete set of pad files is required'
export const setBody = z.object({
  name: z
    .string({ error: NAME })
    .trim()
    .min(1, NAME)
    .max(MAX_SET_NAME, NAME)
    .refine(name => !/\p{Cc}/u.test(name), NAME),
})
export const publishBody = setBody
  .extend({
    files: z
      .array(z.string({ error: FILES }).regex(/^[a-f0-9]{64}$/, FILES), { error: FILES })
      .length(PAD_FILE_KEYS.length, FILES),
    expected: z
      .string({ error: 'Say which version of the pad set this replaces, or null' })
      .nullable(),
  })
  .meta({ id: 'PublishPads' })
export const setResponses = {
  200: { description: 'Pad set reference', content: json(z.strictObject({ ref: z.string() })) },
  400: { description: 'Invalid pad set', content: errorBody },
  409: { description: 'Pad set already exists or changed', content: errorBody },
}
type PadOperation = Omit<LibraryOperation, 'handler'> & {
  handler: (
    context: PadContext,
    request: Request,
    params: Record<string, string>
  ) => Promise<Response>
}
export const padRoutes: PadOperation[] = [
  {
    method: 'get',
    path: '/pads',
    operationId: { libraries: 'listLibraryPads', teams: 'listTeamPads' },
    responses: {
      200: {
        description: 'Pad sets by name',
        content: json(
          z.array(z.strictObject({ ref: z.string(), name: z.string(), modified: z.string() }))
        ),
      },
    },
    handler: async ({ pads }) => jsonResponse(await pads.listSets()),
  },
  {
    method: 'post',
    path: '/pads',
    operationId: { libraries: 'ensureLibraryPads', teams: 'ensureTeamPads' },
    request: { body: { required: true, content: json(setBody) } },
    responses: setResponses,
    handler: async ({ pads, role }, request) => {
      const admin = atLeast(role, 'admin')
      const { name } = await readBody(request, setBody)
      const there = (await pads.listSets()).find(set => set.name === name)
      if (there && !admin) {
        throw new Refusal(
          409,
          `There is already a pad set called “${name}” here: give yours another name (only an admin can replace one)`
        )
      }
      return jsonResponse({ ref: await pads.ensureSet(name) })
    },
  },
  {
    method: 'get',
    path: '/pads/files/{ref}',
    operationId: { libraries: 'readLibraryPad', teams: 'readTeamPad' },
    responses: { 200: { description: 'Stream pad audio', content: audioContent } },
    handler: async ({ pads, owned }, _request, { ref }) => {
      if (!(await owned(ref))) return jsonResponse({ error: 'No such file' }, 404)
      return new Response(await pads.readStream(ref), {
        // (the page keeps the audio itself, in its own cache: nothing on the way may keep it)
        headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
      })
    },
  },
  {
    method: 'get',
    path: '/pads/{setRef}/files',
    operationId: { libraries: 'listLibraryPadFiles', teams: 'listTeamPadFiles' },
    responses: {
      200: {
        description: 'Audio files in this set',
        content: json(
          z.array(
            z.strictObject({
              ref: z.string(),
              name: z.string(),
              padKey: z.string(),
              type: z.literal('audio/mpeg'),
              size: z.int(),
            })
          )
        ),
      },
    },
    handler: async ({ pads, owned }, _request, { setRef }) => {
      if (!(await owned(setRef))) return notFound()
      return jsonResponse(await pads.listFiles(setRef))
    },
  },
  {
    method: 'post',
    path: '/pads/{setRef}/trash',
    operationId: { libraries: 'trashLibraryPads', teams: 'trashTeamPads' },
    responses: {
      204: { description: 'Files removed' },
      409: { description: 'Pad sets changed', content: errorBody },
    },
    handler: async ({ pads, role, owned }, _request, { setRef }) => {
      const admin = atLeast(role, 'admin')
      if (!admin) throw new Refusal(403, 'Only an admin can replace or remove a pad set')
      if (!(await owned(setRef))) return notFound()
      await pads.trashFiles(setRef)
      return new Response(null, { status: 204 })
    },
  },
  {
    method: 'put',
    path: '/pads/{setRef}/files/{key}',
    operationId: { libraries: 'putLibraryPad', teams: 'putTeamPad' },
    request: { body: { required: true, content: audioContent } },
    responses: {
      ...audioErrors(MAX_PAD_BYTES),
      204: { description: 'File uploaded' },
      409: { description: 'Key already present or pad sets changed', content: errorBody },
    },
    handler: async ({ pads, role, owned }, request, { setRef, key: rawKey }) => {
      const admin = atLeast(role, 'admin')
      const key = normalizePadKey(rawKey)
      if (!key || !PAD_FILE_KEYS.some(each => each === key)) {
        throw new Refusal(400, 'Not a pad key')
      }
      const audio = new Blob([await padAudio(request, MAX_PAD_BYTES)], { type: 'audio/mpeg' })
      if (!(await owned(setRef))) return notFound()
      if (!admin && (await pads.listFiles(setRef)).some(each => each.padKey === key)) {
        throw new Refusal(409, `This pad set already has ${key}: only an admin can replace it`)
      }
      await pads.addFile(setRef, key, audio)
      return new Response(null, { status: 204 })
    },
  },
]
