/**
 * `fetch` that gives up (docs/SYNC_ARCHITECTURE.md, "A call has a time limit"). A connection that is there but carries nothing, as a church's
 * wifi can be, leaves a plain `fetch` waiting for as long as the browser likes, with whatever lock its caller holds.
 */

export interface TimeLimits {
  /** How long until the answer begins, in milliseconds: what is sent has to be sent by then too */
  answer: number
  /** How long until all of it is here */
  whole: number
}

const MINUTE = 60_000
/** A call that carries records: they are small, and the Worker answers in a second or two */
export const CALL_LIMITS: TimeLimits = { answer: MINUTE / 2, whole: 5 * MINUTE }
/** One that carries a file (pad audio, a PDF), which may be many megabytes on a slow connection */
export const FILE_LIMITS: TimeLimits = { answer: 10 * MINUTE, whole: 30 * MINUTE }

/** The same for a call that is given up at once, wherever it has got to */
export const within = (ms: number): TimeLimits => ({ answer: ms, whole: ms })

/** Whether a call was given up because it took too long */
export const isTimeout = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'TimeoutError'

/** Fetch, or reject with a `TimeoutError`; so does reading an answer that stops part of the way */
export async function fetchInTime(
  input: string | URL,
  init: RequestInit = {},
  limits: TimeLimits = CALL_LIMITS,
  send: typeof fetch = (input, init) => fetch(input, init)
): Promise<Response> {
  const unanswered = new AbortController()
  const timer = setTimeout(
    () => unanswered.abort(new DOMException('The server did not answer in time', 'TimeoutError')),
    limits.answer
  )
  const signals = [unanswered.signal, AbortSignal.timeout(limits.whole)]
  if (init.signal) signals.push(init.signal)
  try {
    return await send(input, { ...init, signal: AbortSignal.any(signals) })
  } finally {
    clearTimeout(timer)
  }
}
