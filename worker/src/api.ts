/** Internal HTTP routes. The same definitions feed scripts/openapi.ts without shipping the generator. */
import type { RouteConfig } from '@hono/zod-openapi'
import { type Handler, Hono, type MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { cleanName } from '../../src/js/account/clean-name.ts'
import { accountInfo } from './account.ts'
import {
  answer,
  authenticated,
  body,
  conditionalRead,
  errorBody,
  invalid,
  json,
  syncHeaders,
  varyAuthorization,
} from './api-contract.ts'
import { registerChurches } from './church-api.ts'
import { registerEmailImports } from './email-import-api.ts'
import type { Env } from './env.ts'
import { jsonResponse, privateResponse, Refusal } from './http.ts'
import { requireSession } from './identity.ts'
import { registerLibrary } from './library-api.ts'
import { readOverlays, writeOverlays } from './overlays.ts'
import {
  libraryCreated,
  overlayDocument,
  overlayWrite,
  personalChanges,
  personalLibrary,
  personalList,
  personalResults,
} from './personal-contract.ts'
import {
  ensurePersonalLibrary,
  getPersonalLibrary,
  listPersonalSetlists,
  writePersonalSetlists,
} from './personal-setlists.ts'
import { printOperation } from './print-api.ts'
import { handlePrintPdf, type RenderPdf } from './print-pdf.ts'
import { readBody } from './request.ts'
import { registerSessions, type SessionDeps } from './session-api.ts'
import {
  backgroundRequest,
  requireSetlistAccount,
  setlistHeaders,
  wrongAccount,
} from './setlist-account.ts'
import { registerShares } from './share-api.ts'
import { registerSongImports } from './song-import-api.ts'
import { query, sql } from './sql.ts'
import { captureRoute } from './trace.ts'

const overlaysPath = '/api/v2/account/overlays'
const libraryPath = '/api/v2/account/library'
const libraryAlias = `${libraryPath}/batch`
const setlistsPath = '/api/v2/account/setlists'
const batchPath = `${setlistsPath}/batch`
const backgroundPath = `${setlistsPath}/background-batch`
const personalPaths = new Set([
  overlaysPath,
  libraryPath,
  libraryAlias,
  setlistsPath,
  batchPath,
  backgroundPath,
])

// The deployed contract is fixed by the Worker build. Tests can exercise a future
// retirement without changing the running policy or trusting a request header.
type ApiVersions = { supported: readonly number[]; retired: readonly number[] }
export const deployedApiVersions: ApiVersions = { supported: [2], retired: [1] }
export type ApiEnv = Env & { apiVersions?: ApiVersions }

export type Api = {
  Bindings: ApiEnv & { sessionDeps?: SessionDeps; renderPdf?: RenderPdf }
  Variables: { accountId: string; db: NonNullable<Env['DB']> }
}

// Use the same URL.pathname as the origin check and legacy router, without decoding it again.
const api = new Hono<Api>({
  getPath: req => new URL(req.url).pathname,
})
api.use(async (c, next) => {
  captureRoute(c)
  await next()
})
// Only a routing miss falls through. A handler's own 404 is a real answer.
// This marker stays inside the Worker and never has a body to consume.
// Hono copies the response for HEAD, so the marker must survive a copy.
const unmatched = new Response(null, { headers: { 'X-Chordless-Unmatched': '1' } })
api.notFound(() => unmatched)

export async function routeApi(
  request: Request,
  env: Api['Bindings'],
  path: string,
  sessionDeps?: SessionDeps
): Promise<Response | undefined> {
  // Hono maps HEAD to GET. The account route leaves HEAD to assets.
  const personal = personalPaths.has(path)
  if (request.method === 'HEAD' && path === '/api/v2/account') return undefined
  const response = await api.fetch(request, sessionDeps ? { ...env, sessionDeps } : env)
  if (
    response === unmatched ||
    (request.method === 'HEAD' && response.headers.has('X-Chordless-Unmatched'))
  )
    return undefined
  // Default matched routes to no storage, including account and session
  // replies. Preserve explicit policies such as conditional sync reads.
  if (personal || !response.headers.has('Cache-Control')) return privateResponse(response)
  return response
}

api.onError(error => {
  if (error instanceof Refusal) return jsonResponse({ error: error.message }, error.status)
  // The outer router records unexpected errors and formats the response.
  throw error
})

const signedIn: MiddlewareHandler<Api> = async (c, next) => {
  const env = c.env
  const personal = personalPaths.has(c.req.path)
  if (!env.DB || (!personal && !env.SESSION_SIGNING_KEY))
    throw new Refusal(503, personal ? 'Personal storage is not available' : 'Not set up')
  const identity = await requireSession(c.req.raw, env)
  if (c.req.raw.method === 'HEAD') throw new Refusal(404, 'Not found')
  c.set('accountId', identity.sub)
  c.set('db', env.DB)
  await next()
}

export const accountSchema = z.strictObject({
  name: z.string().nullable(),
  emails: z.array(z.strictObject({ email: z.string(), provider: z.enum(['email', 'google']) })),
  googleEmail: z.string().nullable(),
})
const account = {
  ...authenticated,
  path: '/api/v2/account',
  responses: {
    200: { description: 'The signed-in account', content: json(accountSchema) },
    ...authenticated.responses,
    503: { description: 'Not set up', content: errorBody },
  },
}
const getAccount = { ...account, method: 'get', operationId: 'getAccount' } satisfies RouteConfig
const rename = z.object({
  name: z
    .string({ error: 'A name is needed' })
    .describe(
      'After trimming and collapsing whitespace, 1 to 100 Unicode code points with no control characters or unpaired surrogates.'
    )
    .transform((value, context) => {
      const name = cleanName(value)
      if (name) return name
      context.addIssue('A name is needed')
      return z.NEVER
    }),
})
const putAccount = {
  ...account,
  method: 'put',
  operationId: 'renameAccount',
  request: body(rename),
  responses: {
    ...account.responses,
    400: { description: 'Invalid JSON, object or name', content: errorBody },
  },
} satisfies RouteConfig

const versions = z.array(z.int().positive())
const compatibility = {
  tags: ['internal'],
  method: 'get',
  path: '/api/compatibility',
  operationId: 'getApiCompatibility',
  security: [],
  responses: {
    200: answer(
      'Business API major versions. Only explicit retirement requires an update.',
      z.object({ supported: versions.min(1), retired: versions })
    ),
    403: authenticated.responses[403],
    500: authenticated.responses[500],
  },
} satisfies RouteConfig

export const internalRoutes: RouteConfig[] = [compatibility]
api.get(compatibility.path, c => jsonResponse(c.env.apiVersions ?? deployedApiVersions))

/** A business address says its major (`/api/v2/…`), but for v1's, which have none. */
export function retiredBusinessApi(path: string, env: ApiEnv) {
  if (!path.startsWith('/api/') || path === compatibility.path) return false
  const major = Number(/^\/api\/v(\d+)\//.exec(path)?.[1] ?? 1)
  return (env.apiVersions ?? deployedApiVersions).retired.includes(major)
}

function signedInRoute(route: RouteConfig, handler: Handler<Api>) {
  internalRoutes.push(route)
  const paths = route.path === libraryPath ? [libraryPath, libraryAlias] : [route.path]
  api.on(route.method, paths, signedIn, handler)
}

signedInRoute(getAccount, async c => jsonResponse(await accountInfo(c.env, c.var.accountId)))

signedInRoute(putAccount, async c => {
  // (older clients can send JSON without an application/json header, which is no matter to it)
  const { name } = await readBody(c.req.raw, rename)
  await query(
    c.var.db,
    sql`UPDATE accounts SET name = ${name} WHERE account_id = ${c.var.accountId}`
  ).run()
  return jsonResponse(await accountInfo(c.env, c.var.accountId))
})

const personalErrors = {
  ...authenticated.responses,
  503: { description: 'Personal storage is not available', content: errorBody },
}
signedInRoute(
  {
    ...authenticated,
    path: libraryPath,
    method: 'get',
    operationId: 'getPersonalLibrary',
    responses: {
      ...personalErrors,
      200: {
        description: 'Library and counts without creating a library',
        content: json(personalLibrary),
      },
    },
  },
  c => getPersonalLibrary(c.var.db, c.var.accountId)
)
signedInRoute(
  {
    ...authenticated,
    path: libraryPath,
    method: 'put',
    operationId: 'ensurePersonalLibrary',
    responses: {
      ...personalErrors,
      200: { description: 'Existing or new personal library', content: json(libraryCreated) },
    },
  },
  c => ensurePersonalLibrary(c.var.db, c.var.accountId)
)

const listHeaders = { ...syncHeaders, Vary: varyAuthorization }
signedInRoute(
  {
    ...authenticated,
    path: setlistsPath,
    method: 'get',
    operationId: 'listPersonalSetlists',
    request: conditionalRead,
    responses: {
      ...personalErrors,
      200: {
        description: 'Setlists ordered by date and id',
        headers: { ...setlistHeaders, Vary: varyAuthorization },
        content: json(personalList),
      },
      304: {
        description: 'Setlists unchanged',
        headers: { ...setlistHeaders, Vary: varyAuthorization },
      },
    },
  },
  c => listPersonalSetlists(c.var.db, c.var.accountId, c.req.raw)
)
const personalWriteResponses = {
  ...personalErrors,
  200: {
    description: 'One result per change, in order, including rejected changes',
    content: json(personalResults),
  },
  400: { description: 'Invalid JSON, object or batch', content: errorBody },
}
signedInRoute(
  {
    ...authenticated,
    path: batchPath,
    method: 'post',
    operationId: 'writePersonalSetlists',
    request: body(personalChanges),
    responses: personalWriteResponses,
  },
  c => writePersonalSetlists(c.var.db, c.var.accountId, c.req.raw, c.env)
)
signedInRoute(
  {
    ...authenticated,
    path: backgroundPath,
    method: 'post',
    operationId: 'writeBackgroundPersonalSetlists',
    request: backgroundRequest,
    responses: { ...personalWriteResponses, 412: wrongAccount },
  },
  c => {
    requireSetlistAccount(c.req.raw, c.var.accountId)
    return writePersonalSetlists(c.var.db, c.var.accountId, c.req.raw, c.env)
  }
)

signedInRoute(
  {
    ...authenticated,
    path: overlaysPath,
    method: 'get',
    operationId: 'readOverlays',
    request: conditionalRead,
    responses: {
      ...personalErrors,
      200: {
        ...answer('Personal settings and reachable overlays', overlayDocument),
        headers: listHeaders,
      },
      304: { description: 'Overlays unchanged', headers: listHeaders },
    },
  },
  c => readOverlays(c.var.db, c.var.accountId, c.req.raw)
)
signedInRoute(
  {
    ...authenticated,
    path: overlaysPath,
    method: 'put',
    operationId: 'writeOverlays',
    request: body(overlayWrite),
    responses: {
      ...personalErrors,
      200: answer('Saved version', z.strictObject({ version: z.int().positive() })),
      400: invalid,
      409: answer(
        'Overlays changed on another device',
        z.strictObject({ error: z.string(), current: overlayDocument })
      ),
    },
  },
  c => writeOverlays(c.var.db, c.var.accountId, c.req.raw)
)

// Authenticate unsupported methods before returning the same private 404 as before.
for (const path of personalPaths)
  api.all(path, signedIn, () => jsonResponse({ error: 'Not found' }, 404))

registerLibrary(api, internalRoutes)

registerChurches(api, internalRoutes)

registerShares(api, internalRoutes)

registerSessions(api, internalRoutes)

registerEmailImports(api, internalRoutes)

registerSongImports(api, internalRoutes)

internalRoutes.push(printOperation)
api.on(printOperation.method, printOperation.path, c =>
  handlePrintPdf(c.req.raw, c.env, c.env.renderPdf)
)
api.all(printOperation.path, () => jsonResponse({ error: 'Use POST' }, 405))
