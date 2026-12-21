/** Session contracts describe the existing wire format. The handlers retain the
 * original body readers, cookie handling and order of checks for offline clients. */
import type { RouteConfig } from '@hono/zod-openapi'
import type { Handler, Hono } from 'hono'
import { z } from 'zod'
import type { Api } from './api.ts'
import { answer, authenticated, body, errorBody, invalid, json } from './api-contract.ts'
import {
  handleEmailLink,
  handleEmailLinkPeek,
  handleEmailStart,
  handleEmailVerify,
} from './email-login.ts'
import type { GoogleApi } from './google-auth.ts'
import {
  handleOAuthCallback,
  handleSessionCookie,
  handleSessionLogout,
  handleSessionToken,
  handleSessionUpgrade,
} from './session.ts'

export interface SessionDeps {
  google?: GoogleApi
  now?: Date
}

const text = z.string()
const nonempty = text.min(1)
const nullable = text.nullable()
const session = z
  .strictObject({ access_token: nonempty, refresh_token: nonempty, expires_in: z.int().positive() })
  .meta({ id: 'SessionTokens' })
const profile = z.strictObject({
  name: nullable,
  email: nullable,
  picture: nullable,
  given_name: nullable,
  family_name: nullable,
  sub: nullable,
})
const googleLogin = z
  .strictObject({
    access_token: nonempty,
    expires_in: z.number().optional(),
    id_token: nonempty,
    scope: text.optional(),
    user: profile,
    session: session.optional(),
  })
  .meta({ id: 'GoogleLogin' })
const googleCode = body(
  z.object({
    code: nonempty,
    redirect_uri: nonempty.optional().describe('Defaults to the configured redirect URI.'),
  })
)
const cookieHeaders = {
  'Set-Cookie': {
    description: 'Session cookie, or an expired cookie to clear it.',
    schema: { type: 'string' as const },
  },
}
const cookieAnswer = (description: string, schema: z.ZodType) => ({
  ...answer(description, schema),
  headers: cookieHeaders,
})
const googleAnswer = cookieAnswer(
  'Google profile and tokens, with a session when configured',
  googleLogin
)
const refresh = z.object({ refresh_token: nonempty })
const optionalRefresh = { body: { required: false, content: json(refresh.partial()) } }
const address = text.describe('Email address, trimmed and lowercased before use.')
const code = text.regex(/^\s*(?:\d\s*){6}$/)
const emailSession = session.extend({ email: text })
const link = body(z.object({ id: text.regex(/^[A-Za-z0-9_-]{16,64}$/) }))
const unavailable = { description: 'Sessions are not set up', content: errorBody }
const emailUnavailable = { description: 'Email sign-in is not set up', content: errorBody }
const invalidLink = { description: 'Invalid or expired link', content: errorBody }
const errors = {
  400: invalid,
  403: authenticated.responses[403],
  500: authenticated.responses[500],
}

// A code, link, legacy blob or refresh token is supplied in the request itself.
// Only explicit Google linking requires an existing cookie or bearer session.
export function registerSessions(api: Hono<Api>, routes: RouteConfig[]) {
  function post(route: Omit<RouteConfig, 'method'>, handler: Handler<Api>) {
    const op: RouteConfig = { tags: authenticated.tags, security: [], ...route, method: 'post' }
    routes.push(op)
    api.on(op.method, op.path, handler)
  }
  post(
    {
      path: '/oauth/callback',
      operationId: 'googleSignIn',
      request: googleCode,
      responses: { ...errors, 200: googleAnswer },
    },
    c =>
      handleOAuthCallback(
        c.req.raw,
        c.env,
        'callback',
        c.env.sessionDeps?.google,
        c.env.sessionDeps?.now
      )
  )
  post(
    {
      path: '/oauth/link',
      operationId: 'linkGoogleAccount',
      security: authenticated.security,
      request: googleCode,
      responses: {
        ...errors,
        200: googleAnswer,
        401: authenticated.responses[401],
        409: { description: 'Google login already belongs to another account', content: errorBody },
      },
    },
    c =>
      handleOAuthCallback(
        c.req.raw,
        c.env,
        'link',
        c.env.sessionDeps?.google,
        c.env.sessionDeps?.now
      )
  )
  post(
    {
      path: '/session/token',
      operationId: 'refreshSession',
      request: body(refresh),
      responses: {
        ...errors,
        200: cookieAnswer('Refreshed session', session),
        401: answer(
          'Session unavailable',
          z.strictObject({ error: z.literal('invalid_session'), reason: z.literal('invalid') })
        ),
        503: unavailable,
      },
    },
    c => handleSessionToken(c.req.raw, c.env, c.env.sessionDeps?.now)
  )
  post(
    {
      path: '/session/upgrade',
      operationId: 'upgradeSession',
      request: body(z.object({ blob: nonempty })),
      responses: {
        ...errors,
        200: cookieAnswer('Session for a legacy login', session),
        401: { description: 'Unreadable blob', content: errorBody },
        503: unavailable,
      },
    },
    c => handleSessionUpgrade(c.req.raw, c.env, c.env.sessionDeps?.now)
  )
  const cookieSecurity: Record<string, string[]>[] = [{ session: [] }, {}]
  post(
    {
      path: '/session/cookie',
      operationId: 'renewSessionCookie',
      security: cookieSecurity,
      request: optionalRefresh,
      responses: {
        200: cookieAnswer('Cookie renewed', z.strictObject({ signed_in: z.literal(true) })),
        401: cookieAnswer('Cookie cleared', z.strictObject({ error: z.literal('signed_out') })),
        403: errors[403],
        500: errors[500],
        503: unavailable,
      },
    },
    c => handleSessionCookie(c.req.raw, c.env, c.env.sessionDeps?.now)
  )
  post(
    {
      path: '/session/logout',
      operationId: 'endSession',
      security: cookieSecurity,
      request: optionalRefresh,
      responses: {
        200: cookieAnswer('Signed out', z.strictObject({ success: z.literal(true) })),
        403: errors[403],
        500: errors[500],
      },
    },
    c => handleSessionLogout(c.req.raw, c.env)
  )

  post(
    {
      path: '/session/email/start',
      operationId: 'startEmailSignIn',
      request: body(
        z.object({
          address,
          next: text.optional().describe('Return path in the app. Invalid paths default to /.'),
        })
      ),
      responses: {
        ...errors,
        200: answer('Request accepted', z.strictObject({ ok: z.literal(true) })),
        429: { description: 'Too many requests', content: errorBody },
        502: { description: 'Email could not be sent', content: errorBody },
        503: emailUnavailable,
      },
    },
    c => handleEmailStart(c.req.raw, c.env, c.env.sessionDeps?.now)
  )
  post(
    {
      path: '/session/email/verify',
      operationId: 'verifyEmailCode',
      request: body(z.object({ address, code })),
      responses: {
        ...errors,
        200: cookieAnswer('Session for the verified address', emailSession),
        401: answer(
          'Code refused',
          z.strictObject({
            error: z.literal('invalid_code'),
            reason: z.enum(['wrong', 'expired', 'too_many']),
          })
        ),
        503: emailUnavailable,
      },
    },
    c => handleEmailVerify(c.req.raw, c.env, c.env.sessionDeps?.now)
  )
  post(
    {
      path: '/session/email/link',
      operationId: 'redeemEmailLink',
      request: link,
      responses: {
        ...errors,
        200: cookieAnswer('Session and return path', emailSession.extend({ next: text })),
        401: invalidLink,
        503: emailUnavailable,
      },
    },
    c => handleEmailLink(c.req.raw, c.env, c.env.sessionDeps?.now)
  )
  post(
    {
      path: '/session/email/link/peek',
      operationId: 'previewEmailLink',
      request: link,
      responses: {
        ...errors,
        200: answer(
          'Link details without consuming the link',
          z.strictObject({ address: text, code, next: text })
        ),
        401: invalidLink,
        503: emailUnavailable,
      },
    },
    c => handleEmailLinkPeek(c.req.raw, c.env, c.env.sessionDeps?.now)
  )
}
