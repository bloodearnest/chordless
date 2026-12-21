import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'

/** Exercise song changes through the same HTTP router as the app. */
export function handleLibrarySongs(request: Request, env: Env) {
  return handleRequest(request, env, { waitUntil() {} })
}
