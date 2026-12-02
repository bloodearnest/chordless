/**
 * The session cookie (docs/SPACES.md, "Sign-in model"): what a browser holds once it has signed in, and sends
 * with every request to its own origin, the live sockets included. Its value is the session's refresh token
 * (`<session id>.<secret>`, session-tokens.ts), which is never replaced, so nothing can be lost between the
 * Worker and the page. `HttpOnly`, so script on the page cannot read it; `SameSite=Strict`, so another site
 * cannot use it (the API also refuses a request from another origin: `isCrossOrigin`, http.ts); 400 days, the
 * longest a browser keeps one, and set again each time the app starts (`POST /session/cookie`).
 *
 * Over `https` it is `__Host-chordless_session`: the prefix makes the browser refuse one that is not `Secure`,
 * for the whole origin, set by the origin itself. Over plain `http` (development on localhost, where Safari
 * will not keep a `Secure` cookie) it has no prefix and no `Secure`.
 */
import { REFRESH_TTL_MS } from './session-tokens.ts'

const SECURE_NAME = '__Host-chordless_session'
const PLAIN_NAME = 'chordless_session'

/** Seconds a browser keeps it (400 days: Chrome keeps none longer), the same as a session unused */
export const COOKIE_MAX_AGE_SECONDS = REFRESH_TTL_MS / 1000

const secure = (request: Request) => new URL(request.url).protocol === 'https:'

/** The session cookie's value, if the request has one */
export function sessionCookieOf(request: Request): string | undefined {
  const name = secure(request) ? SECURE_NAME : PLAIN_NAME
  for (const pair of (request.headers.get('Cookie') ?? '').split(';')) {
    const at = pair.indexOf('=')
    if (at > 0 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim() || undefined
  }
  return undefined
}

function cookie(request: Request, value: string, maxAge: number): string {
  const https = secure(request)
  return [
    `${https ? SECURE_NAME : PLAIN_NAME}=${value}`,
    'Path=/',
    ...(https ? ['Secure'] : []),
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
  ].join('; ')
}

/** The answer, with the session cookie set to this refresh token */
export function withSessionCookie(response: Response, request: Request, token: string): Response {
  response.headers.append('Set-Cookie', cookie(request, token, COOKIE_MAX_AGE_SECONDS))
  return response
}

/** The answer, with the session cookie removed */
export function withoutSessionCookie(response: Response, request: Request): Response {
  response.headers.append('Set-Cookie', cookie(request, '', 0))
  return response
}

/** The request's `Cookie` header, to carry into a request made from it (a live socket's check) */
export function cookieHeaders(request: Request): Record<string, string> {
  const value = request.headers.get('Cookie')
  return value ? { Cookie: value } : {}
}
