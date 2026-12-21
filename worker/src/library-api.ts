import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import { authenticated, errorBody } from './api-contract.ts'
import type { Env } from './env.ts'
import { privateResponse, Refusal, refusing } from './http.ts'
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

const patterns: Record<string, string> = {
  scopeId: idPattern,
  songId: idPattern,
  entryId: '[0-9A-HJKMNP-TV-Z]{26}',
}
function runtime(path: string) {
  return path.replace(/\{(\w+)\}/g, (_, name: string) =>
    patterns[name] ? `:${name}{${patterns[name]}}` : `:${name}`
  )
}
function parameters(path: string) {
  const shape: Record<string, z.ZodString> = {}
  for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
    shape[name] = patterns[name]
      ? z.string().regex(new RegExp(`^${patterns[name]}$`))
      : z.string().min(1)
  }
  return z.object(shape)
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
  for (const scope of ['libraries', 'teams'] as const) {
    const root = `/api/${scope}/{scopeId}`
    const prefixes = [root, `${root}/library`]
    const fallbacks = new Map<string, LibraryOperation>()
    for (const op of [...songOperations, ...fileOperations, ...padOperations]) {
      const path = root + (scope === 'teams' ? '/library' : '') + op.path
      routes.push({
        ...authenticated,
        path,
        method: op.method,
        operationId: op.operationId[scope],
        request: { params: parameters(path), ...op.request },
        responses: { ...errors, ...op.responses },
      })
      const aliases = prefixes.map(prefix => runtime(prefix + op.path))
      api.on(op.method, aliases, authorized(scope, op))
      for (const alias of aliases) fallbacks.set(alias, op)
    }
    for (const [path, op] of fallbacks) api.all(path, authorized(scope, op))
    // Even unknown pad paths are private.
    for (const prefix of prefixes) api.all(runtime(`${prefix}/pads/*`), authorized(scope))
  }
}
