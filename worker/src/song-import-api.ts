/** The songs waiting to be imported by the signed-in account (song-imports.ts, docs/IMPORT_WIZARD.md) */
import type { RouteConfig } from '@hono/zod-openapi'
import type { Context, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import { answer, authenticated, body, errorBody, invalid, pdfContent } from './api-contract.ts'
import { pathRoutes } from './api-paths.ts'
import type { D1Db } from './d1.ts'
import type { SongBucket } from './env.ts'
import { jsonResponse, Refusal } from './http.ts'
import { requireSession } from './identity.ts'
import { readBody } from './request.ts'
import {
  addFile,
  listSongImports,
  markOwn,
  readSongImport,
  removeSongImport,
} from './song-imports.ts'

const collection = '/api/v2/song-imports'
const files = `${collection}/files`
const item = `${collection}/{importId}`
const pattern = /^[0-9A-HJKMNP-TV-Z]{26}$/
const nullable = z.string().nullable()
const part = z.enum(['chart', 'sheet'])
const file = z.strictObject({ key: nullable, name: nullable }).nullable()
const waiting = z
  .strictObject({
    id: z.string().regex(pattern),
    version: z.int().positive(),
    createdAt: z.string(),
    expiresAt: z.string(),
    title: z.string(),
    ccli: nullable,
    songSelect: z.boolean(),
    pickedKey: nullable,
    lacks: z.array(part),
    chart: file,
    sheet: file,
  })
  .meta({ id: 'SongImport' })
const errors = {
  ...authenticated.responses,
  503: { description: 'Importing is not available', content: errorBody },
}
const gone = { description: 'No such song waiting for this account', content: errorBody }

type Run = (
  c: Context<Api>,
  db: D1Db,
  bucket: SongBucket,
  accountId: string
) => Promise<Response> | Response

/** Run for the signed-in account */
const signedIn = (run: Run) => async (c: Context<Api>) => {
  const { DB, SONG_BUCKET } = c.env
  if (!DB || !SONG_BUCKET) throw new Refusal(503, 'Importing is not available')
  const { sub } = await requireSession(c.req.raw, c.env)
  // (Hono gives HEAD to GET's handler)
  if (c.req.raw.method === 'HEAD') throw new Refusal(404, 'Not found')
  return run(c, DB, SONG_BUCKET, sub)
}

const ownership = z.object({ own: z.boolean({ error: 'Invalid own' }) })

export function registerSongImports(api: Hono<Api>, routes: RouteConfig[]) {
  const { register, runtime } = pathRoutes(api, routes, { importId: pattern })
  const idOf = (c: Context<Api>) => c.req.param('importId') as string
  register(
    {
      ...authenticated,
      method: 'get',
      path: collection,
      operationId: 'listSongImports',
      responses: {
        ...errors,
        200: answer('Waiting songs, newest first', z.strictObject({ imports: z.array(waiting) })),
      },
    },
    signedIn((_c, db, _bucket, account) => listSongImports(db, account))
  )
  register(
    {
      ...authenticated,
      method: 'post',
      path: files,
      operationId: 'addSongImportFile',
      request: {
        query: z.object({
          import: z.string().regex(pattern).optional().describe('The waiting song it is a file of'),
          name: z.string().max(200).optional(),
          source: z.string().optional().describe('songselect for a file from the bookmarklet'),
          title: z.string().max(200).optional(),
          ccli: z.string().regex(/^\d+$/).max(12).optional(),
          pickedKey: z.string().max(8).optional(),
          lacks: z.array(part).optional().describe('Files SongSelect does not have for the song'),
        }),
        body: {
          required: true,
          content: { 'text/plain': { schema: z.string() }, ...pdfContent },
        },
      },
      responses: {
        ...errors,
        200: answer(
          'The song the file is now part of, and whether it was waiting already',
          z.strictObject({ import: waiting, joined: z.boolean() })
        ),
        400: invalid,
        404: gone,
        409: { description: 'Too many are waiting, or it is being changed', content: errorBody },
        413: { description: 'File too large', content: errorBody },
        415: { description: 'Neither a ChordPro nor a PDF', content: errorBody },
        422: {
          description:
            'A PDF with no readable lead sheet or chart, a chord sheet in place of a lead sheet, or a file that says there is no ChordPro',
          content: errorBody,
        },
      },
    },
    signedIn((c, db, bucket, account) => addFile(c.req.raw, db, bucket, account))
  )
  register(
    {
      ...authenticated,
      method: 'get',
      path: item,
      operationId: 'readSongImport',
      responses: {
        ...errors,
        200: answer(
          'A waiting song with its chart and lead sheet',
          z.strictObject({ import: waiting, chordpro: nullable, musicxml: nullable })
        ),
        404: gone,
      },
    },
    signedIn((c, db, bucket, account) => readSongImport(db, bucket, account, idOf(c)))
  )
  register(
    {
      ...authenticated,
      method: 'patch',
      path: item,
      operationId: 'markSongImport',
      request: body(ownership),
      responses: {
        ...errors,
        200: answer('The song as it now is', z.strictObject({ import: waiting })),
        400: invalid,
        404: gone,
        409: { description: 'It is being changed', content: errorBody },
      },
    },
    signedIn(async (c, db, _bucket, account) => {
      const { own } = await readBody(c.req.raw, ownership)
      return markOwn(db, account, idOf(c), own)
    })
  )
  register(
    {
      ...authenticated,
      method: 'delete',
      path: item,
      operationId: 'deleteSongImport',
      responses: {
        ...errors,
        200: answer('Removed if it was waiting', z.strictObject({ ok: z.literal(true) })),
      },
    },
    signedIn((c, db, bucket, account) => removeSongImport(db, bucket, account, idOf(c)))
  )
  for (const path of [collection, files, item])
    api.all(
      runtime(path),
      signedIn(() => jsonResponse({ error: 'Not found' }, 404))
    )
}
