/** Internal HTTP routes. The same definitions feed scripts/openapi.ts without shipping the generator. */
import type { RouteConfig } from '@hono/zod-openapi'
import { type Handler, Hono, type MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { accountInfo, cleanName } from './account.ts'
import type { Env } from './env.ts'
import { jsonResponse, Refusal, readJson } from './http.ts'
import { authenticate, SESSION_PROVIDER, sessionProvider } from './identity.ts'

type Api = {
  Bindings: Env
  Variables: { accountId: string; db: NonNullable<Env['DB']> }
}

// Use the same URL.pathname as the origin check and legacy router, without decoding it again.
const api = new Hono<Api>({
  getPath: req => new URL(req.url).pathname,
})
// Only a routing miss falls through. A handler's own 404 is a real answer.
// This marker stays inside the Worker and never has a body to consume.
const unmatched = new Response(null)
api.notFound(() => unmatched)

export async function routeApi(request: Request, env: Env): Promise<Response | undefined> {
  const response = await api.fetch(request, env)
  return response === unmatched ? undefined : response
}

api.onError(error => {
  if (error instanceof Refusal) return jsonResponse({ error: error.message }, error.status)
  // The outer router records unexpected errors and formats the response.
  throw error
})

const signedIn: MiddlewareHandler<Api> = async (c, next) => {
  const env = c.env
  if (!env.DB || !env.SESSION_SIGNING_KEY) return jsonResponse({ error: 'Not set up' }, 503)
  const identity = await authenticate(c.req.raw, [sessionProvider(env)])
  if (!identity || identity.provider !== SESSION_PROVIDER)
    return jsonResponse({ error: 'Sign in first' }, 401)
  c.set('accountId', identity.sub)
  c.set('db', env.DB)
  await next()
}

const json = <T extends z.ZodType>(schema: T) => ({ 'application/json': { schema } })
const errorBody = json(z.object({ error: z.string() }))
export const accountSchema = z.strictObject({
  name: z.string().nullable(),
  emails: z.array(z.strictObject({ email: z.string(), provider: z.enum(['email', 'google']) })),
  googleEmail: z.string().nullable(),
})
const security: Record<string, string[]>[] = [{ session: [] }, { bearer: [] }]
const account = {
  path: '/api/account',
  tags: ['internal'],
  security,
  responses: {
    200: { description: 'The signed-in account', content: json(accountSchema) },
    401: { description: 'Sign in first', content: errorBody },
    403: { description: 'Cross-origin request', content: errorBody },
    500: {
      description: 'Internal server error',
      content: json(z.object({ error: z.string(), message: z.string() })),
    },
    503: { description: 'Not set up', content: errorBody },
  },
}
const getAccount = { ...account, method: 'get', operationId: 'getAccount' } satisfies RouteConfig
const rename = z.object({
  name: z
    .string()
    .describe('After trimming and collapsing whitespace, 1 to 100 UTF-16 code units.'),
})
const putAccount = {
  ...account,
  method: 'put',
  operationId: 'renameAccount',
  request: { body: { required: true, content: json(rename) } },
  responses: {
    ...account.responses,
    400: { description: 'Invalid JSON, object or name', content: errorBody },
  },
} satisfies RouteConfig

export const internalRoutes: RouteConfig[] = []
function signedInRoute(route: RouteConfig, handler: Handler<Api>) {
  internalRoutes.push(route)
  api.on(route.method, route.path, signedIn, handler)
}

signedInRoute(getAccount, async c => jsonResponse(await accountInfo(c.env, c.var.accountId)))

signedInRoute(putAccount, async c => {
  // Older clients can send JSON without an application/json header. Preserve readJson's errors too.
  const parsed = rename.safeParse(await readJson(c.req.raw))
  const name = parsed.success && cleanName(parsed.data.name)
  if (!name) return jsonResponse({ error: 'A name is needed' }, 400)
  await c.var.db
    .prepare('UPDATE accounts SET name = ? WHERE account_id = ?')
    .bind(name, c.var.accountId)
    .run()
  return jsonResponse(await accountInfo(c.env, c.var.accountId))
})
