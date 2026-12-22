/**
 * Who is asking the team space API (docs/SPACES.md, "Setting up and joining a team space").
 *
 * A request carries the Chordless session as its cookie (session-cookie.ts), or, from a page from before the
 * cookie, its access token as `Authorization: Bearer` (session-tokens.ts): the Worker's own, signed,
 * whichever way the person signed in. The cookie is looked at first. Each provider says which issuers it
 * answers for and how to verify a token; nothing past `authenticate` knows which was used. The token says
 * who someone is, not what they may do: roles are the space's (kept in D1). A **Google ID token** is no
 * longer a bearer (it was, before sessions): it is answered `update_required`, which is an app that has not
 * reloaded since the move (`SESSION_PROVIDER`; the move is forced, with no period of accepting both).
 */
import * as jose from 'jose'
import type { D1Db } from './d1.ts'
import { type GoogleEnv, ISSUERS, verifyIdToken } from './google-auth.ts'
import { Refusal } from './http.ts'
import { sessionCookieOf } from './session-cookie.ts'
import {
  lookupSession,
  SESSION_ISSUER,
  type SessionKey,
  verifyAccessToken,
} from './session-tokens.ts'

/** Who a verified token is for */
export interface Identity {
  /** Which provider vouched for them: members are keyed by this and `sub`, not by `sub` alone */
  provider: string
  /** The provider's stable id for the account (unique only within the provider) */
  sub: string
  /** Verified by the provider, lower case */
  email: string
}

export interface IdentityProvider {
  id: string
  /** The `iss` values of the tokens it verifies: how a token is matched to its provider */
  issuers: string[]
  /** Who the token is for; null if it is invalid or expired, or its email is not verified */
  verify(token: string): Promise<Identity | null>
  /** Who the request's session cookie is for, for a provider that has one; null if it has none, or not a good one */
  fromCookie?(request: Request): Promise<Identity | null>
}

/** The provider of an identity that comes from a session: its `sub` is the account itself, not a login of one */
/**
 * What an app from before sessions is told when it sends a Google ID token. It shows the reason the Worker gives, as
 * it is, so this is a sentence for a person: the app that reads it is the old one, which cannot be changed.
 */
export const UPDATE_REQUIRED = 'Chordless has been updated: reload this page to carry on'

export const SESSION_PROVIDER = 'chordless'

/** The key a member is stored under: `sub` is unique only within a provider */
export function identityKey({ provider, sub }: Pick<Identity, 'provider' | 'sub'>): string {
  return `${provider}:${sub}`
}

/** Google. `keys` is for tests: it replaces Google's signing keys */
export function googleProvider(env: GoogleEnv, keys?: jose.JWTVerifyGetKey): IdentityProvider {
  return {
    id: 'google',
    issuers: ISSUERS,
    async verify(token) {
      try {
        const { email, email_verified, sub } = await verifyIdToken(token, env, keys)
        return typeof email === 'string' && email_verified === true && sub
          ? { provider: 'google', sub, email: email.toLowerCase() }
          : null
      } catch {
        return null
      }
    },
  }
}

type SessionEnv = SessionKey & { DB?: D1Db }

/** Require a Chordless account. Each resource still checks what that account may do. */
export async function requireSession(request: Request, env: SessionEnv): Promise<Identity> {
  const identity = await authenticate(request, [sessionProvider(env)])
  if (!identity || identity.provider !== SESSION_PROVIDER) throw new Refusal(401, 'Sign in first')
  return identity
}

/**
 * The Chordless session: its cookie (looked up in D1), or an access token the Worker signed; either way its
 * subject is an account. Without the Cloudflare D1 database there is no cookie to look up (a development Worker without one).
 */
export function sessionProvider(env: SessionEnv): IdentityProvider {
  const identity = (claims: { accountId: string; email: string } | null): Identity | null =>
    claims ? { provider: SESSION_PROVIDER, sub: claims.accountId, email: claims.email } : null
  return {
    id: SESSION_PROVIDER,
    issuers: [SESSION_ISSUER],
    async verify(token) {
      return identity(await verifyAccessToken(token, env))
    },
    async fromCookie(request) {
      const token = sessionCookieOf(request)
      return token && env.DB ? identity(await lookupSession(env.DB, token)) : null
    },
  }
}

/**
 * Who is asking, from the request's session cookie, else its `Authorization: Bearer` token; null if it names no
 * one. Throws a `Refusal` (401 `update_required`) for a Google ID token, which an app from before sessions sends.
 */
export async function authenticate(
  request: Request,
  providers: IdentityProvider[]
): Promise<Identity | null> {
  for (const provider of providers) {
    const identity = await provider.fromCookie?.(request)
    if (identity) return identity
  }
  const match = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')
  if (!match) return null
  let issuer: unknown
  try {
    issuer = jose.decodeJwt(match[1]).iss
  } catch {
    return null
  }
  // (the issuer picks the provider; the provider then checks everything, the issuer included)
  const provider = providers.find(each => each.issuers.some(name => name === issuer))
  if (!provider && ISSUERS.some(name => name === issuer)) throw new Refusal(401, UPDATE_REQUIRED)
  return provider ? provider.verify(match[1]) : null
}
