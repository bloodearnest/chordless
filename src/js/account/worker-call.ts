/**
 * A call to the Worker's routes, as the page makes them: who is asking is the session cookie, which the browser
 * sends by itself; a JSON body if there is one; and an answer that is not a success thrown as a `TeamError` with
 * the reason the Worker gave. A refusal as from no one (401) asks whether the session has ended
 * (`connection.signedOut`), and if it has, is a `SignedOutError`.
 */

/** An answer from the Worker that was not a success, with its HTTP status */
export class TeamError extends UserError {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'TeamError'
    this.status = status
  }

  /** The Worker says in words why it refuses a request ("This invite is not valid"); a failure of its own is not for people */
  override get forPeople(): boolean {
    return this.status >= 400 && this.status < 500
  }
}

import { apiCompatibility, UPDATE_REQUIRED } from '../sync/api-compatibility.ts'
import { DATA_VERSION, DATA_VERSION_HEADER } from '../sync/data-version.ts'
import { timedFetch } from '../telemetry/telemetry.ts'
import { t } from '../text.ts'
import { UserError } from '../utils/errors.ts'
import { CALL_LIMITS, FILE_LIMITS, fetchInTime, type TimeLimits } from '../utils/fetch-in-time.ts'
import { refusalOf } from './api-answer.ts'

export interface WorkerCall {
  headers?: Record<string, string>
  allowNotModified?: boolean
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** From the origin: `/api/...` */
  path: string
  /** (a list is its name, said once for each) */
  query?: Record<string, string | string[] | undefined>
  /** Sent as JSON, but a Blob, which is sent as it is with its type (pad audio) */
  body?: unknown
  /** How long it may take: a call that carries records, or a file if the body is one, unless it says */
  limits?: TimeLimits
}

/** A 401 from the Worker, and the Worker says the session has ended: this device is signed out now */
export class SignedOutError extends TeamError {
  constructor() {
    super(t('session-ended'), 401)
    this.name = 'SignedOutError'
  }
}

export interface WorkerConnection {
  /** Where the Worker is: the page's own origin */
  origin: string
  fetch: typeof fetch
  /** Whether this device is signed in (`isAuthenticated`): if not, a call is not made, as it would be refused */
  signedIn?: () => Promise<boolean>
  /** Asked when the Worker refuses a call as from no one: whether the session has ended (`sessionHasEnded`) */
  signedOut?: () => Promise<boolean>
}

/** The reason the Worker gave for a refusal (`{error}`), or the status text if it gave none */
async function reasonOf(response: Response): Promise<string> {
  // (an answer that was not ours has no reason: the status text will do)
  return (await refusalOf(response)).error || response.statusText || `Error ${response.status}`
}

export class ApiUpdateRequired extends UserError {
  constructor() {
    super(t('api-update-required'))
  }
}

/** Both signed-in and public business calls must notice retirement. Leave other
 * responses intact for the caller, including a share's own 410 Gone. */
export async function fetchBusinessApi(
  input: string | URL,
  init: RequestInit,
  send?: typeof fetch,
  limits: TimeLimits = CALL_LIMITS
) {
  if (!(await apiCompatibility.canSync())) throw new ApiUpdateRequired()
  const response = await fetchInTime(input, init, limits, send)
  if (response.status === 410 || response.status === 403) {
    if ((await refusalOf(response.clone())).error === UPDATE_REQUIRED) {
      apiCompatibility.setRetired(true)
      throw new ApiUpdateRequired()
    }
  }
  return response
}

/**
 * Make a call to the Worker. Resolves with the response when it is a success; throws a
 * `TeamError` when it is not, and a `TimeoutError` when it takes too long. `describe` may add to the reason.
 */
export async function callWorker(
  {
    method = 'GET',
    path,
    query,
    body,
    headers: extraHeaders,
    allowNotModified,
    limits,
  }: WorkerCall,
  connection: WorkerConnection,
  describe?: (reason: string, status: number) => string
): Promise<Response> {
  if (connection.signedIn && !(await connection.signedIn())) {
    throw new Error('Not authenticated - please authorize first')
  }
  const url = new URL(path, connection.origin)
  for (const [key, value] of Object.entries(query ?? {}))
    for (const each of [value ?? []].flat()) url.searchParams.append(key, each)
  const headers: Record<string, string> = {
    [DATA_VERSION_HEADER]: String(DATA_VERSION),
    ...extraHeaders,
  }
  const raw = body instanceof Blob
  if (body !== undefined) headers['Content-Type'] = raw ? body.type : 'application/json'
  // (a span for the call, with its traceparent: the Worker's span is its child)
  const response = await fetchBusinessApi(
    url,
    {
      method,
      headers,
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    },
    timedFetch(connection.fetch),
    limits ?? (raw ? FILE_LIMITS : CALL_LIMITS)
  )
  if (response.ok || (allowNotModified && response.status === 304)) return response
  // (the answer is read first: it is not left open while the session is asked about)
  const reason = await reasonOf(response)
  if (response.status === 401 && (await connection.signedOut?.())) throw new SignedOutError()
  throw new TeamError(describe ? describe(reason, response.status) : reason, response.status)
}
