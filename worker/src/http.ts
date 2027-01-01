import { sha256Hex } from '../../src/js/utils/bytes.ts'

/**
 * Diagnostic text for Worker logs only. An OAuth error from Google (oauth4webapi's
 * ResponseBodyError) has the code and description Google gave, such as `invalid_client`, which its
 * message leaves out.
 */
export function message(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const { error: code, error_description: description } = error as {
    error?: unknown
    error_description?: unknown
  }
  if (typeof code !== 'string') return error.message
  return `${error.message}: ${code}${typeof description === 'string' ? ` (${description})` : ''}`
}

/**
 * The API is only for the app itself, served from the same origin, so there are no CORS
 * headers: browsers block cross-origin reads. Browsers also send some cross-origin requests
 * without a preflight (a POST with a text/plain body), so refuse those here by Origin and
 * Sec-Fetch-Site. Requests with neither header (curl, tests) are not browsers acting for a page.
 */
export function isCrossOrigin(request: Request, url: URL) {
  const origin = request.headers.get('Origin')
  if (origin && origin !== url.origin) return true
  const site = request.headers.get('Sec-Fetch-Site')
  return site !== null && site !== 'same-origin' && site !== 'none'
}

/**
 * Whether a request's If-None-Match names this ETag, compared as HTTP says (RFC 9110, 13.1.2): weakly, so
 * `W/"x"` matches `"x"`. Cloudflare makes an ETag weak when it compresses the answer, so the browser keeps
 * and sends back the weak one; an exact comparison never matched, and every unchanged answer was sent in
 * full. The header can list several, or be `*`.
 */
export function etagMatches(request: Request, etag: string): boolean {
  const asked = request.headers.get('If-None-Match')
  if (!asked) return false
  if (asked.trim() === '*') return true
  const opaque = (tag: string) => tag.trim().replace(/^W\//, '')
  return asked.split(',').some(tag => opaque(tag) === opaque(etag))
}

/** Serialize once so the ETag hashes exactly the JSON sent on a cache miss. */
export async function conditionalJson(
  request: Request,
  data: object,
  policy: 'private, no-cache' | 'private, no-store'
) {
  const body = JSON.stringify(data)
  const etag = `"${await sha256Hex(body)}"`
  const headers = { ETag: etag, 'Cache-Control': policy }
  if (etagMatches(request, etag)) return new Response(null, { status: 304, headers })
  return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } })
}

/** A JSON answer */
export function jsonResponse(data: unknown, status = 200) {
  return Response.json(data, { status })
}

// Keep the existing error identifiers and the OpenAPI message field. Exception
// text and deployment diagnostics belong in server logs only.
export function internalError(
  error: 'Internal server error' | 'server_misconfigured' = 'Internal server error'
) {
  return privateResponse(jsonResponse({ error, message: 'Internal server error' }, 500))
}

/** A handler's deliberate, client-facing refusal. */
export class Refusal extends Error {
  status: number
  constructor(status: number, text: string) {
    super(text)
    this.status = status
  }
}

/** Run a handler, answering a `Refusal` it throws with its status and text; anything else is thrown on */
export async function refusing(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof Refusal) return jsonResponse({ error: error.message }, error.status)
    throw error
  }
}

const encoder = new TextEncoder()

/** Return the JSON we measured so callers can store or hash the same bytes. */
export function limitedJson(value: unknown, maxBytes: number): string | null {
  const json = JSON.stringify(value)
  return json !== undefined && encoder.encode(json).byteLength <= maxBytes ? json : null
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function mediaType(request: Request) {
  return request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
}

/**
 * Refuse a declared oversize body before reading, and stop as soon as the bytes exceed the limit. The body is read into one
 * buffer of the length it says it has, so that a large file is in the Worker's memory (128 MB in all) once.
 */
export async function readCappedBuffer(
  request: Request,
  limit: number
): Promise<ArrayBuffer | null> {
  const declared = Number(request.headers.get('Content-Length'))
  if (declared > limit) return null
  let bytes = new Uint8Array(Math.max(declared, 0))
  let size = 0
  if (request.body) {
    const reader = request.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const end = size + value.byteLength
      if (end > limit) {
        await reader.cancel()
        return null
      }
      if (end > bytes.length) {
        // (no length was given, or it was understated)
        const longer = new Uint8Array(Math.min(limit, Math.max(end, bytes.length * 2)))
        longer.set(bytes.subarray(0, size))
        bytes = longer
      }
      bytes.set(value, size)
      size = end
    }
  }
  return size === bytes.length ? bytes.buffer : bytes.buffer.slice(0, size)
}

/** The same, as a Blob (which is a second copy of it) */
export async function readCapped(request: Request, limit: number, type = ''): Promise<Blob | null> {
  const buffer = await readCappedBuffer(request, limit)
  return buffer && new Blob([buffer], { type })
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    throw new Refusal(400, 'The body is not JSON')
  }
  if (!isRecord(body)) throw new Refusal(400, 'The body is not an object')
  return body
}

/** Apply a route's fallback cache policy to success and error responses alike. */
export function privateResponse(
  response: Response,
  policy = response.headers.get('Cache-Control') ?? 'private, no-store'
): Response {
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', policy)
  headers.append('Vary', 'Authorization')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
