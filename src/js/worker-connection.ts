import { isAuthenticated, sessionHasEnded } from './google-auth.ts'
import type { WorkerConnection } from './worker-call.ts'

/**
 * The signed-in person's connection to the Worker: the session cookie goes with each call (`window.fetch` is read at
 * each call, so a test that replaces it is heard)
 */
export const workerConnection = (): WorkerConnection => ({
  origin: window.location.origin,
  fetch: (input, init) => window.fetch(input, init),
  signedIn: isAuthenticated,
  signedOut: sessionHasEnded,
})
