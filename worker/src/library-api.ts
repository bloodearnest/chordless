import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import type { Api } from './api.ts'
import { authenticated, errorBody } from './api-contract.ts'
import { pathRoutes } from './api-paths.ts'
import type { Env } from './env.ts'
import { privateResponse, Refusal, refusing } from './http.ts'
import { ENTRY_ID } from './library-activity.ts'
import { fileOperations } from './library-file-api.ts'
import { padOperations } from './library-pad-api.ts'
import { idPattern, songOperations } from './library-song-api.ts'
import { type Authorized, authorizeLibrary } from './library-songs.ts'

export interface LibraryRequest {
  request: Request
  env: Env
  params: Record<string, string>
  access: Authorized
}
type LibraryHandler = (input: LibraryRequest) => Promise<Response>
export interface LibraryOperation {
  method: RouteConfig['method']
  path: string
  operationId: { libraries: string; teams: string }
  request?: RouteConfig['request']
  responses: RouteConfig['responses']
  handler: LibraryHandler
  // Some resources check existence even on an unsupported method.
  fallback?: LibraryHandler
}
const errors = {
  ...authenticated.responses,
  403: { description: 'Cross-origin request or insufficient permission', content: errorBody },
  404: { description: 'Library or resource unavailable', content: errorBody },
  503: { description: 'Storage or content unavailable', content: errorBody },
}

function authorized(scope: string, op?: LibraryOperation): Handler<Api> {
  return async c => {
    const response = await refusing(async () => {
      const request = c.req.raw
      // Hono also dispatches HEAD to GET. Only run the registered method.
      const handler = op?.method === request.method.toLowerCase() ? op.handler : op?.fallback
      if (!handler && op?.path === '/import/pdfs') throw new Refusal(404, 'Not found')
      const params = c.req.param()
      const access = await authorizeLibrary(request, c.env, scope, params.scopeId)
      if (!handler) throw new Refusal(404, 'Not found')
      return handler({ request, env: c.env, params, access })
    })
    return privateResponse(response, 'private, no-store')
  }
}

export function registerLibrary(api: Hono<Api>, routes: RouteConfig[]) {
  const { register, runtime } = pathRoutes(api, routes, {
    scopeId: idPattern,
    songId: idPattern,
    entryId: ENTRY_ID,
    setRef: null,
    key: null,
    ref: null,
  })
  for (const scope of ['libraries', 'teams'] as const) {
    const root = `/api/v2/${scope}/{scopeId}`
    const nested = `${root}/library`
    const [canonical, alias] = scope === 'teams' ? [nested, root] : [root, nested]
    const fallbacks = new Map<string, LibraryOperation>()
    for (const op of [...songOperations, ...fileOperations, ...padOperations]) {
      const paths = register(
        {
          ...authenticated,
          path: canonical + op.path,
          method: op.method,
          operationId: op.operationId[scope],
          request: op.request,
          responses: { ...errors, ...op.responses },
        },
        authorized(scope, op),
        [alias + op.path]
      )
      for (const path of paths) fallbacks.set(path, op)
    }
    for (const [path, op] of fallbacks) api.all(path, authorized(scope, op))
    // Even unknown pad paths are private.
    for (const prefix of [canonical, alias]) api.all(runtime(`${prefix}/pads/*`), authorized(scope))
  }
}
