import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'

/** Exercise library requests through the same HTTP router as the app. */
export function libraryRequest(request: Request, env: Env) {
  return handleRequest(request, env, { waitUntil() {} })
}
