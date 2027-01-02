/** The imports waiting for any of the signed-in account's email addresses. */
import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import { answer, authenticated, errorBody } from './api-contract.ts'
import { pathRoutes } from './api-paths.ts'
import { handleEmailImports } from './email-imports.ts'

const collection = '/api/v2/email-imports'
const item = `${collection}/{importId}`
const leader = `${item}/leader`
const charts = `${item}/charts`
const pattern = /^[0-9A-Z]{26}$/
const id = z.string().regex(pattern)
const text = z.string()
const nullable = text.nullable()
const song = z
  .strictObject({
    title: text,
    titles: z.array(text),
    author: nullable,
    key: nullable,
    tempo: z.number().nullable(),
    time: nullable,
    ccli: nullable,
    chartFilename: nullable,
    listed: nullable,
    notes: text,
    pairedBy: z.literal('elimination').optional(),
  })
  .meta({ id: 'EmailImportSong' })
const setlist = z
  .strictObject({
    name: text,
    date: text,
    dateWarning: nullable,
    sentDate: text,
    orderFromList: z.boolean(),
    leader: z.strictObject({ name: text, email: text }),
    note: text.optional(),
    songs: z.array(song),
    unlisted: z.array(song),
    messageKey: text.optional(),
  })
  .meta({ id: 'EmailImportSetlist' })
const received = { id, receivedAt: text }
const summary = z.strictObject({
  ...received,
  name: text,
  date: text,
  songs: z.int().nonnegative(),
})
const errors = {
  ...authenticated.responses,
  503: { description: 'Email import is not available', content: errorBody },
}
const removed = answer(
  'Removed if present for this account',
  z.strictObject({ ok: z.literal(true) })
)

type Action = Parameters<typeof handleEmailImports>[2]
function handle(action: Action): Handler<Api> {
  return c => handleEmailImports(c.req.raw, c.env, action, c.req.param().importId)
}

export function registerEmailImports(api: Hono<Api>, routes: RouteConfig[]) {
  const { register, runtime } = pathRoutes(api, routes, { importId: pattern })
  function route(op: RouteConfig, action: Action) {
    register(op, handle(action))
  }
  route(
    {
      ...authenticated,
      method: 'get',
      path: collection,
      operationId: 'listEmailImports',
      responses: {
        ...errors,
        200: answer('Waiting imports, newest first', z.strictObject({ imports: z.array(summary) })),
      },
    },
    'list'
  )
  route(
    {
      ...authenticated,
      method: 'get',
      path: item,
      operationId: 'readEmailImport',
      responses: {
        ...errors,
        200: answer('Waiting import', z.strictObject({ ...received, setlist })),
        404: { description: 'No such waiting import for this account', content: errorBody },
      },
    },
    'read'
  )
  route(
    {
      ...authenticated,
      method: 'get',
      path: charts,
      operationId: 'readEmailImportCharts',
      responses: {
        ...errors,
        200: answer(
          'The ChordPro read from each chart of its songs, by the name of the file it came as',
          z.strictObject({ charts: z.array(z.strictObject({ filename: text, chordpro: text })) })
        ),
        404: { description: 'No such waiting import for this account', content: errorBody },
      },
    },
    'charts'
  )
  route(
    {
      ...authenticated,
      method: 'get',
      path: leader,
      operationId: 'findEmailImportLeader',
      request: { query: z.object({ team: text.optional() }) },
      responses: {
        ...errors,
        200: answer('Matching worship leader, or null', z.strictObject({ leaderId: nullable })),
      },
    },
    'leader'
  )
  const remove = {
    ...authenticated,
    method: 'delete',
    responses: { ...errors, 200: removed },
  } as const
  route({ ...remove, path: item, operationId: 'deleteEmailImport' }, 'delete')
  // Older dispatch also allowed deleting the whole import at the lookup URL.
  route(
    { ...remove, path: leader, operationId: 'deleteEmailImportViaLeader', deprecated: true },
    'delete'
  )
  for (const path of [collection, item, charts, leader])
    api.all(runtime(path), handle('unsupported'))
}
