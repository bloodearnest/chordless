/**
 * A call to one of the Worker's routes, by the route's name, with its types from the Worker's own contract (docs/API.md, "From the page"):
 *
 *   const { songs } = await callApi('GET /api/v2/libraries/{scopeId}/songs', { params: { scopeId } }, connection)
 *
 * What is given and what is answered are what the contract says, so a route that changes fails the type check of what calls it. The answer is
 * not checked as it comes: a newer Worker may say more than this version of the app knows (docs/FORWARD_COMPATIBILITY.md).
 */
import type { TimeLimits } from '../utils/fetch-in-time.ts'
import { type Answer, answerOf, type Route } from './api-answer.ts'
import type { Api } from './api-types.ts'
import { callWorker, type WorkerCall, type WorkerConnection } from './worker-call.ts'

type Given<R extends Route> = (Api[R]['params'] extends Record<string, never>
  ? { params?: undefined }
  : { params: Api[R]['params'] }) &
  (undefined extends Api[R]['body'] ? { body?: Api[R]['body'] } : { body: Api[R]['body'] }) & {
    query?: Partial<Api[R]['query']>
    headers?: Record<string, string>
    /** An answer of "nothing new" (304) is given back, and not thrown: for a call that sends an ETag */
    allowNotModified?: boolean
    limits?: TimeLimits
  }

/** The address of a route: each `{name}` of it filled in, and safe in a URL whatever it holds */
function addressOf(
  route: string,
  params: Record<string, string> = {}
): Pick<WorkerCall, 'method' | 'path'> {
  const [method, path] = route.split(' ')
  return {
    method: method as WorkerCall['method'],
    path: path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(params[name])),
  }
}

/** Make the call, and give back the response as it is: for its headers, or a body that is read as it comes. `answerOf` reads one that is JSON */
export function requestApi<R extends Route>(
  route: R,
  { params, query, ...rest }: Given<R>,
  connection: WorkerConnection
): Promise<Response> {
  return callWorker(
    {
      ...addressOf(route, params as Record<string, string> | undefined),
      query: query as WorkerCall['query'],
      ...rest,
    },
    connection
  )
}

/** Make the call; resolves with what it answers, and throws what `callWorker` does */
export async function callApi<R extends Route>(
  route: R,
  given: Given<R>,
  connection: WorkerConnection
): Promise<Answer<R>> {
  return answerOf(route, await requestApi(route, given, connection))
}
