/**
 * Google Auth Integration using Google Identity Services (GSI)
 *
 * Vanilla JS implementation, no npm dependencies.
 * Uses GSI from CDN: https://accounts.google.com/gsi/client
 *
 * ## OAuth Authorization Flow
 *
 * 1. User clicks "Continue with Google" (the sign-in form), or presses something that needs Google Drive (deleting the files
 *    a moved space left, ending an old Drive share link: `connectDrive`)
 * 2. GSI OAuth code client opens popup with scopes: openid, email, profile (and drive.file for the Drive ones only)
 * 3. User authorizes, popup returns authorization code
 * 4. POST code to auth proxy /oauth/callback
 * 5. Auth proxy exchanges code for tokens (including ID token), joins the Google login to the person's account, issues a
 *    Chordless session, and keeps the refresh token for the account, encrypted (D1 `account_drive`: docs/ACCOUNT.md,
 *    "Google Drive"); the page is sent the session and a short-lived Drive access token, and never the refresh token
 * 6. Store the session + metadata in Service Worker IndexedDB
 *
 * ## Direct Drive API Access
 *
 * The browser calls Google Drive API directly using the short-lived access token.
 * When the access token expires:
 *
 * 1. Client detects token expiry (checked with 5 minute buffer)
 * 2. Client calls POST /api/account/drive/token with its session
 * 3. Auth proxy decrypts the account's blob, uses the refresh token to get a new access token
 * 4. Client stores new access token in Service Worker
 * 5. Client retries Drive API call with new token
 *
 * So a new device needs only a sign-in (email or Google) to sync, and the sensitive refresh token stays server-side while the
 * browser makes direct Drive API calls for better performance and offline support.
 */

import { cachedAccount, forgetAccount, loadAccount } from './account-info.ts'
import type { AuthMetadata, StoredBlob, StoredSession, StoredUser } from './auth-db.ts'
import {
  type AuthMessageData,
  type AuthMessageType,
  type AuthReply,
  answerAuthMessage,
} from './auth-messages.ts'
import { jwtClaims } from './base64url.ts'
import { timedFetch, traced } from './telemetry/telemetry.ts'
import { t } from './text.ts'
import { errorMessage, UserError } from './utils/errors.ts'

/** The signed-in user, as the UI shows them */
export interface UserInfo {
  name: string | null
  email: string | null
  picture: string | null
  avatarDataUrl: string | null
  givenName: string | null
  familyName: string | null
}

/** What the service worker answers to a message from the page */
type WorkerReply = AuthReply & { messageId?: string }

// Configuration
// (the client of the Google Cloud project this build is for: .env.development / .env.production)
/* v8 ignore next -- Node (the Worker's tests) has no Vite env; the page always does */
export const GOOGLE_CLIENT_ID = import.meta.env?.VITE_GOOGLE_CLIENT_ID ?? ''
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const IDENTITY_SCOPES = 'openid email profile'

// The worker serves the auth routes (/oauth/*, /session/*) on the same origin as
// the app: wrangler dev locally, Tailscale serve/funnel, and production.
const AUTH_PROXY_URL = ''

/**
 * Get current user info from stored blob
 * Returns { name, email, picture } or null
 */
export async function getCurrentUserInfo(): Promise<UserInfo | null> {
  try {
    const blobData = await getStoredBlob()
    const metadata = blobData?.metadata

    if (!metadata) {
      return null
    }

    let user: StoredUser | null = metadata.user || null
    let shouldPersist = false

    if (!user && metadata.id_token) {
      const payload = jwtClaims(metadata.id_token)
      if (payload) {
        const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
        user = {
          name: text(payload.name),
          email: text(payload.email),
          picture: text(payload.picture),
          given_name: text(payload.given_name),
          family_name: text(payload.family_name),
          sub: text(payload.sub),
        }
        shouldPersist = true
      }
    }

    if (!user) {
      return null
    }

    if (!user.avatarDataUrl && user.picture) {
      // (a picture that cannot be had leaves the user as they were)
      const enriched = await buildStoredUserProfile(user)
      if (enriched.avatarDataUrl) {
        user = enriched
        shouldPersist = true
      }
    }

    if (shouldPersist && blobData) {
      const updatedMetadata = {
        ...metadata,
        user,
      }
      try {
        await sendToServiceWorker('STORE_BLOB', {
          blob: blobData.blob,
          metadata: updatedMetadata,
        })
      } catch (error) {
        console.warn('[Auth] Failed to persist user metadata:', error)
      }
    }

    return formatUserInfoForUI(user)
  } catch (error) {
    console.error('[Auth] Failed to get user info:', error)
    return null
  }
}

/**
 * Initialize Google Identity Services
 * Call this once on page load
 */
export function initGoogleAuth(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (window.google?.accounts) {
      resolve()
      return
    }

    // Load GSI script
    // biome-ignore lint/plugin: a <script> tag that loads Google's sign-in library, not UI
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove() // so trying again loads it afresh
      reject(new UserError(t('google-script-offline')))
    }
    document.head.appendChild(script)
  })
}

/** What the worker sends back once it has exchanged the authorization code */
export interface AuthorizeResult {
  access_token: string
  expires_in: number
  user: StoredUser | null
}

/** What Google is asked for: the scopes, and whether it should add the ones already granted */
interface CodeRequest {
  scope: string
  include_granted_scopes?: boolean
}

/**
 * Ask Google for an authorization code with these scopes, have the Worker exchange it for the
 * encrypted blob, and keep the sign-in. The consent screen is forced every time, so what is
 * granted is always what the person just chose (Google otherwise reuses an earlier consent).
 */
function signInWith({ scope, include_granted_scopes }: CodeRequest): Promise<AuthorizeResult> {
  return new Promise<AuthorizeResult>((resolve, reject) => {
    // access_type, prompt and include_granted_scopes are not in Google's typed config, but are sent
    const config: google.accounts.oauth2.CodeClientConfig & {
      access_type: 'offline'
      prompt: 'consent'
      include_granted_scopes?: boolean
    } = {
      client_id: GOOGLE_CLIENT_ID,
      scope,
      ux_mode: 'popup',
      access_type: 'offline',
      prompt: 'consent',
      ...(include_granted_scopes && { include_granted_scopes }),
      callback: async response => {
        try {
          if (response.error) {
            reject(new Error(response.error))
            return
          }

          // Exchange auth code for encrypted blob via auth proxy
          // (signed in already, by an emailed code: Google is connected to that account, not made another)
          const session = (await getStoredBlob())?.metadata.session
          const blobResponse = await fetch(`${AUTH_PROXY_URL}/oauth/callback`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
            },
            body: JSON.stringify({ code: response.code, redirect_uri: window.location.origin }),
          })

          if (!blobResponse.ok) {
            const error = await blobResponse.json()
            if (error.error === 'google_in_use') throw new GoogleInUseError()
            throw new Error(error.error || 'Failed to exchange code for tokens')
          }

          // (the Worker has kept the Google credential for the account; the `blob` it also sends is for the apps
          // from before that, and is not kept here)
          const {
            access_token,
            expires_in,
            id_token,
            scope,
            user,
            session: newSession,
          } = await blobResponse.json()

          const normalizedUser = user ? await buildStoredUserProfile(user).catch(() => user) : null

          if (!newSession) throw new Error('Sessions are not set up on this server')
          const metadata: AuthMetadata = {
            access_token,
            expires_at: new Date(Date.now() + expires_in * 1000).toISOString(),
            user: normalizedUser,
            session: sessionFrom(newSession),
            drive: typeof scope === 'string' ? scope.includes(DRIVE_SCOPE) : undefined,
          }

          if (id_token) {
            metadata.id_token = id_token
          }
          if (typeof scope === 'string') {
            metadata.scope = scope
          }

          // Keep the sign-in in the Service Worker: with none kept the user is not signed in, whatever
          // the page was told
          const stored = await sendToServiceWorker('STORE_BLOB', {
            blob: '',
            metadata,
          })
          if (!stored.success) throw new Error(stored.error || 'Failed to save the sign-in')

          // ...and may be in teams this device has not set up
          followUp(
            import('./team-memberships.ts').then(({ checkTeamMemberships }) =>
              checkTeamMemberships({ force: true })
            )
          )
          askForName()

          followUp(learnDrive())
          resolve({ access_token, expires_in, user: normalizedUser || user })
        } catch (error) {
          reject(error)
        }
      },
    }
    google.accounts.oauth2.initCodeClient(config).requestCode()
  })
}

/**
 * Sign in with Google: who the person is, and no more. Chordless keeps the songs and setlists itself, so there is no use for
 * the person's files; Drive is asked for only by the two things that still need it (`connectDrive`), at the moment they are
 * pressed. `getSignInState()` says 'no-drive' until it is.
 */
export async function authorizeWithGoogle(): Promise<AuthorizeResult> {
  await initGoogleAuth()
  return signInWith({ scope: IDENTITY_SCOPES })
}

/**
 * Add Google Drive to a sign-in that has none, for the two things that still need it: deleting the files a moved space left
 * in Drive, and ending an old Drive share link. Drive is asked for alone, and what was granted before is kept. It replaces
 * the stored sign-in.
 */
export async function connectDrive(): Promise<AuthorizeResult> {
  await initGoogleAuth()
  return signInWith({ scope: DRIVE_SCOPE, include_granted_scopes: true })
}

/** The Google account is already one of another Chordless account: it cannot also be connected to this one */
export class GoogleInUseError extends UserError {
  constructor() {
    super(t('google-in-use'))
    this.name = 'GoogleInUseError'
  }
}

/**
 * Whether the account has no Google login (it signs in by an emailed code alone), so that Google has to be joined to it before
 * Drive can be connected. What the Worker says of the account, as last read; where that cannot be had (offline), what this
 * device kept of the sign-in: an emailed one keeps no ID token and no Google id for the person.
 */
export async function isEmailOnly(): Promise<boolean> {
  const info = cachedAccount() ?? (await loadAccount())
  if (info) return info.googleEmail === null
  const stored = await getStoredBlob()
  return !!stored && !stored.blob && !stored.metadata.id_token && !stored.metadata.user?.sub
}

/**
 * What a sign-in starts and does not wait for: looking for the teams the person is in, for what the
 * space's folder allows them, and asking for their name. They are kept, so that whoever needs to know
 * they are over (a test, which would otherwise take their requests for the next thing it does) can.
 */
const followUps = new Set<Promise<unknown>>()

function followUp(work: Promise<unknown>): void {
  const tracked: Promise<unknown> = work
    .catch(error => console.warn('[Auth] Something started by the sign-in failed:', error))
    .finally(() => followUps.delete(tracked))
  followUps.add(tracked)
}

/** Settles when what the sign-in began in the background is over */
export async function signInFollowUpsDone(): Promise<void> {
  while (followUps.size > 0) await Promise.all([...followUps])
}

/** Ask for their name, if they have none, now they have signed in (it waits for the join page to finish) */
function askForName(): void {
  followUp(import('./account-name.ts').then(({ maybeAskName }) => maybeAskName()))
}

/** Why a code was not taken (the Worker's `reason`), or that it could not be asked */
export class EmailCodeError extends Error {
  readonly reason: 'wrong' | 'expired' | 'too_many' | 'too_often' | 'invalid_address' | 'failed'
  constructor(reason: EmailCodeError['reason'], text: string) {
    super(text)
    this.name = 'EmailCodeError'
    this.reason = reason
  }
}

/** Ask for a sign-in code to be emailed to this address (the Worker answers the same for any address) */
export async function startEmailSignIn(address: string, next?: string): Promise<void> {
  const response = await fetch(`${AUTH_PROXY_URL}/session/email/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, next }),
  })
  if (response.ok) return
  const error = await response.json().catch(() => ({}))
  if (error.error === 'invalid_address') throw new EmailCodeError('invalid_address', error.error)
  if (response.status === 429) throw new EmailCodeError('too_often', 'Too many requests')
  throw new EmailCodeError('failed', error.error || 'The code could not be sent')
}

/**
 * Sign in with the code that was emailed. The sign-in is a Chordless session and nothing else (no Google
 * blob, so no Drive): `getSignInState()` says 'no-drive' until Google is connected.
 */
export async function signInWithEmail(address: string, code: string): Promise<void> {
  const response = await fetch(`${AUTH_PROXY_URL}/session/email/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, code }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const reason = ['wrong', 'expired', 'too_many'].includes(body.reason) ? body.reason : 'failed'
    throw new EmailCodeError(reason, body.error || 'The code was not accepted')
  }
  await keepEmailSession(body, address)
}

/**
 * Sign in with the link in the email (/sign-in/<id>): the same sign-in as typing the code, for the address the
 * link was sent to. Resolves to the page the person asked for the link from.
 */
export async function signInWithLink(id: string): Promise<string> {
  const response = await fetch(`${AUTH_PROXY_URL}/session/email/link`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new EmailCodeError('expired', body.error || 'The link was not accepted')
  await keepEmailSession(body, String(body.email))
  return typeof body.next === 'string' ? body.next : '/'
}

/** What a link is for, without signing in with it: the address and the code (for the app that has the form, not this browser) */
export async function peekSignInLink(
  id: string
): Promise<{ address: string; code: string; next: string }> {
  const response = await fetch(`${AUTH_PROXY_URL}/session/email/link/peek`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new EmailCodeError('expired', body.error || 'The link was not accepted')
  return { address: String(body.address), code: String(body.code), next: String(body.next ?? '/') }
}

/** Keep a session from an emailed code or link, with no Google blob (so no Drive), and look for the teams the person is in */
async function keepEmailSession(
  body: { email?: string; access_token: string; refresh_token: string; expires_in: number },
  address: string
): Promise<void> {
  const stored = await sendToServiceWorker('STORE_BLOB', {
    blob: '',
    metadata: {
      scope: '',
      session: sessionFrom(body),
      user: {
        name: null,
        email: String(body.email ?? address),
        picture: null,
        given_name: null,
        family_name: null,
        sub: null,
      },
    },
  })
  if (!stored.success) throw new Error(stored.error || 'Failed to save the sign-in')
  // (whether the account has Drive from another device, and the teams this person is in, are looked for in the background)
  followUp(learnDrive())
  followUp(
    import('./team-memberships.ts').then(({ checkTeamMemberships }) =>
      checkTeamMemberships({ force: true })
    )
  )
  askForName()
}

/**
 * Whether the account has Google Drive connected (not if signed out). What the Worker last said (`learnDrive`); a device from
 * before the Worker kept the credential has its own blob, whose scope says, until it is adopted (`adoptLocalBlob`).
 */
export async function hasDriveAccess(): Promise<boolean> {
  try {
    const stored = (await sendToServiceWorker('GET_BLOB')).data
    if (!stored) return false
    const { drive, scope } = stored.metadata
    if (drive !== undefined) return drive
    return !!stored.blob && (scope === undefined || scope.includes(DRIVE_SCOPE))
  } catch (error) {
    console.error('[Auth] Error checking for Drive access:', error)
    return false
  }
}

/**
 * Ask the Worker whether the account has Drive connected (it may have, from another device), and keep the answer. A failed
 * ask (offline, say) changes nothing: what was kept stands.
 */
async function learnDrive(): Promise<void> {
  const info = await loadAccount()
  if (info) await setDrive(!!info.drive)
}

/** Keep whether the account has Drive, on what is stored now (not what was read before: another step may have changed it) */
async function setDrive(drive: boolean): Promise<void> {
  const latest = await getStoredBlob()
  if (latest && latest.metadata.drive !== drive) {
    await storeSignIn(latest.blob, { ...latest.metadata, drive })
  }
}

/** Google no longer honours the stored sign-in (it expired or was revoked): sign in again */
export class SignInExpiredError extends Error {
  /** What the Worker said: Google refused the token, or the Worker could not read the blob */
  readonly reason: 'invalid_grant' | 'invalid_blob'
  constructor(reason: 'invalid_grant' | 'invalid_blob' = 'invalid_grant') {
    super(t('google-sign-in-expired'))
    this.name = 'SignInExpiredError'
    this.reason = reason
  }
}

/**
 * Where the sign-in stands: there is none ('signed-out'), it works ('signed-in'), it works but has
 * no Google Drive ('no-drive'), or it is stored but Google refuses it ('expired'). Only Google
 * saying so makes it expired: with no network, or any other failure, it is taken to work, as the
 * access token may well still be good.
 */
export type SignInState = 'signed-out' | 'signed-in' | 'no-drive' | 'expired'

export async function getSignInState(): Promise<SignInState> {
  if (!(await isAuthenticated())) return 'signed-out'
  const state = (await hasDriveAccess()) ? 'signed-in' : 'no-drive'
  // (an account with no Drive has no credential that could have expired, unless this device still holds its own blob)
  if (state === 'no-drive' && !(await getStoredBlob())?.blob) return state
  try {
    await getAccessToken()
    return state
  } catch (error) {
    return error instanceof SignInExpiredError ? 'expired' : state
  }
}

/**
 * Check if user is authenticated (has blob in SW)
 */
export async function isAuthenticated(): Promise<boolean> {
  try {
    const response = await sendToServiceWorker('GET_BLOB')
    return response.success && response.data != null
  } catch (error) {
    console.error('[Auth] Error checking auth status:', error)
    return false
  }
}

/**
 * Get a valid access token for calling Google Drive API directly. The Worker holds the account's Google credential
 * (docs/ACCOUNT.md, "Google Drive") and makes the token for whichever device is signed in; one that is kept is used until
 * it is about to end.
 *
 * @returns Valid access token
 * @throws If not signed in, if the account has no Drive, or `SignInExpiredError` if Google no longer honours the connection
 */
export async function getAccessToken(): Promise<string> {
  const response = await sendToServiceWorker('GET_BLOB')

  if (!response.success || !response.data) {
    throw new Error('Not authenticated - please authorize first')
  }

  let { metadata } = response.data
  // (a device from before: its blob goes to the account, once)
  if (response.data.blob) {
    await adoptLocalBlob(response.data.blob)
    metadata = (await getStoredBlob())?.metadata ?? metadata
  }
  const expiresAt = new Date(metadata.expires_at ?? 0)

  if (metadata.drive !== false && expiresAt.getTime() - Date.now() > TOKEN_EXPIRY_BUFFER_MS) {
    // Token still valid
    return metadata.access_token ?? ''
  }

  return (await driveTokenFromWorker()).access_token
}

/**
 * A new Drive access token, made by the Worker from the account's credential, and kept. 404 means the account has none
 * (nothing is thrown that says so but an Error, as for a sign-in with no Drive); Google refusing is `SignInExpiredError`.
 */
function driveTokenFromWorker(): Promise<AuthMetadata & { access_token: string }> {
  return traced('chordless.auth.refresh', {}, async span => {
    const send = timedFetch('worker', undefined, () => span)
    const response = await send(`${AUTH_PROXY_URL}/api/account/drive/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getIdentityToken()}` },
    })
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      if (response.status === 404 && error.error === 'not_connected') {
        await setDrive(false)
        throw new Error('Google Drive is not connected')
      }
      const refused = error.error === 'invalid_grant' || error.error === 'invalid_blob'
      if (response.status === 401 && refused) {
        span.setAttribute('chordless.auth.refused', error.error)
        throw new SignInExpiredError(error.error)
      }
      throw new Error(error.error || 'Failed to get a Google Drive access token')
    }
    const { access_token, expires_in } = await response.json()
    // (kept on what is stored now: a new token must not undo what another step stored)
    const latest = await getStoredBlob()
    if (!latest) throw new Error('Not authenticated - please authorize first')
    const metadata: AuthMetadata & { access_token: string } = {
      ...latest.metadata,
      access_token,
      expires_at: new Date(Date.now() + expires_in * 1000).toISOString(),
      drive: true,
    }
    await storeSignIn(latest.blob, metadata)
    return metadata
  })
}

/**
 * A device that signed in before the Worker kept the Google credential has its own blob: it is sent to the account (which keeps
 * it unless another device has connected since) and forgotten here, once. It throws when that cannot be done (offline, say), and
 * the blob stays to be sent next time: `SignInExpiredError` if the Worker can no longer read it, since Google has to be
 * connected again.
 */
async function adoptLocalBlob(blob: string): Promise<void> {
  const response = await fetch(`${AUTH_PROXY_URL}/api/account/drive/adopt`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await getIdentityToken()}`,
    },
    body: JSON.stringify({ blob }),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    if (response.status === 401 && error.error === 'invalid_blob') {
      throw new SignInExpiredError('invalid_blob')
    }
    throw new Error(error.error || 'Failed to move the Google sign-in to the account')
  }
  const latest = await getStoredBlob()
  if (!latest) throw new Error('Not authenticated - please authorize first')
  const { adopted } = await response.json()
  // (not adopted: the account has a connection already, or this blob had no Drive: either way this copy is not needed)
  await storeSignIn('', { ...latest.metadata, ...(adopted ? { drive: true } : {}) })
  await learnDrive()
}

/**
 * Get a valid Chordless access token for the team space API and the live channel, which take it as
 * proof of who is asking (worker/src/identity.ts). It never shows anything: it is renewed with the
 * session's refresh token, which each renewal replaces, so one tab at a time does it (a lock).
 * A device signed in before sessions got a session from its blob, with no sign-in.
 *
 * @throws If not signed in, or `SignInExpiredError` if the sign-in has to be made again
 */
export async function getIdentityToken(): Promise<string> {
  const stored = await getStoredBlob()
  if (!stored) throw new Error('Not authenticated - please authorize first')
  if (sessionFresh(stored.metadata.session)) return stored.metadata.session.access_token
  return withSessionLock(async () => {
    // (another tab may have renewed it while this one waited)
    const current = (await getStoredBlob()) ?? stored
    if (sessionFresh(current.metadata.session)) return current.metadata.session.access_token
    return (await renewSession(current)).access_token
  })
}

/**
 * Ask the Worker to set the session cookie again for another 400 days (docs/SPACES.md, "Sign-in model"): the app
 * does it each time it starts. A device signed in from before the cookie sends its refresh token, which the cookie
 * then holds. Offline, or a failure of the Worker's, leaves things as they were; so, for now, does `signed_out`: the
 * page still renews its own token, and finds out from that.
 */
export async function keepSessionCookie(): Promise<void> {
  const stored = await getStoredBlob()
  if (!stored) return
  const refresh_token = stored.metadata.session?.refresh_token
  await traced('chordless.auth.cookie', {}, async span => {
    const send = timedFetch('worker', undefined, () => span)
    const response = await send(`${AUTH_PROXY_URL}/session/cookie`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(refresh_token ? { refresh_token } : {}),
    })
    span.setAttribute('chordless.auth.cookie_status', response.status)
  }).catch(() => undefined)
}

/** Whether this session's access token still has time to be used */
function sessionFresh(session: StoredSession | undefined): session is StoredSession {
  return !!session && Date.parse(session.expires_at) - Date.now() > TOKEN_EXPIRY_BUFFER_MS
}

/** The Worker's tokens, as kept */
function sessionFrom(tokens: {
  access_token: string
  refresh_token: string
  expires_in: number
}): StoredSession {
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
  }
}

/** One at a time across tabs and the worker, where the browser has locks (a refresh token is single use) */
function withSessionLock<T>(run: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request('chordless-session', run) : run()
}

/** A new session: by the refresh token, or (none, or it is no longer good) from the blob */
async function renewSession(stored: StoredBlob): Promise<StoredSession> {
  const post = async (path: string, body: object) =>
    fetch(`${AUTH_PROXY_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  let response: Response | undefined
  if (stored.metadata.session) {
    response = await post('/session/token', {
      refresh_token: stored.metadata.session.refresh_token,
    })
    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      // (only the Worker saying the session has ended signs out: a failure of its own, or of the network, does not)
      if (!(response.status === 401 && error.error === 'invalid_session')) {
        throw new Error(error.error || 'Failed to renew the session')
      }
    }
  }
  // (an emailed code's sign-in has no blob to start again from: signing in again is the only way)
  if (!response?.ok && !stored.blob) throw new SignInExpiredError('invalid_blob')
  if (!response?.ok) {
    // (no session yet, or it ended or was revoked: the blob still proves who this is)
    response = await post('/session/upgrade', { blob: stored.blob })
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    if (response.status === 401 && error.error === 'invalid_blob') {
      throw new SignInExpiredError('invalid_blob')
    }
    throw new Error(error.error || 'Failed to start a session')
  }
  const session = sessionFrom(await response.json())
  // (kept on what is stored now, not what was read before: a new access token must not undo another's)
  const latest = (await getStoredBlob()) ?? stored
  await storeSignIn(latest.blob, { ...latest.metadata, session })
  return session
}

/** A token this close to its end is replaced before it is used */
const TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000

async function buildStoredUserProfile(user: StoredUser): Promise<StoredUser> {
  // (only for a user with a picture)
  const picture = user.picture as string

  try {
    const response = await fetch(picture, {
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache',
    })

    if (!response.ok) {
      throw new Error(`Avatar request failed with status ${response.status}`)
    }

    const blob = await response.blob()
    const avatarDataUrl = await blobToDataUrl(blob)

    return {
      ...user,
      avatarDataUrl,
      avatarUpdatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.warn(
      '[Auth] Unable to cache avatar image:',
      error instanceof Error ? error.message : error
    )
    return user
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read avatar blob'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}

function formatUserInfoForUI(user: StoredUser): UserInfo {
  return {
    name: user.name || null,
    email: user.email || null,
    picture: user.picture || null,
    avatarDataUrl: user.avatarDataUrl || null,
    givenName: user.given_name || null,
    familyName: user.family_name || null,
  }
}

/**
 * Get stored blob from Service Worker
 */
export async function getStoredBlob(): Promise<StoredBlob | undefined> {
  const response = await sendToServiceWorker('GET_BLOB')
  return response.data
}

/** Keep this sign-in (the blob and what goes with it) in place of the one stored */
export async function storeSignIn(blob: string, metadata: AuthMetadata): Promise<void> {
  const response = await sendToServiceWorker('STORE_BLOB', { blob, metadata })
  if (!response.success) throw new Error(response.error || 'Failed to store the sign-in')
}

/**
 * Logout: forget the sign-in on this device, and end its session at the Worker. The account's Google Drive connection
 * stays with the account (it is the Worker's, not this device's), so signing in again anywhere carries on syncing.
 */
export async function logout(): Promise<void> {
  forgetAccount()
  // (the session ends at the Worker too, if it can be reached; the device is signed out whatever happens)
  const session = (await getStoredBlob())?.metadata.session
  if (session) {
    fetch(`${AUTH_PROXY_URL}/session/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
      signal: AbortSignal.timeout(10_000),
    }).catch(
      /* v8 ignore next -- offline: the session ends by itself, after 400 days unused */
      () => {}
    )
  }
  const response = await sendToServiceWorker('DELETE_BLOB')
  if (!response.success) throw new Error(response.error || 'Failed to delete the sign-in')
}

/**
 * Disconnect Google Drive from the account, for every device it is signed in on: the Worker revokes the grant at Google and
 * forgets the credential (it only forgets it while a Team the person owns is kept in their Drive, which uses the same grant;
 * the answer says which). They stay signed in, and the Personal space stays on their devices and in their Drive.
 */
export async function disconnectDrive(): Promise<{ revoked: boolean }> {
  const response = await fetch(`${AUTH_PROXY_URL}/api/account/drive`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${await getIdentityToken()}` },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Failed to disconnect Google Drive')
  const latest = await getStoredBlob()
  if (latest) {
    const { access_token: _access, expires_at: _expires, id_token: _id, ...kept } = latest.metadata
    await storeSignIn('', { ...kept, scope: '', drive: false })
  }
  await loadAccount()
  return { revoked: body.revoked === true }
}

/**
 * Send a sign-in message to the service worker, which holds the sign-in, and wait for its answer.
 * A page it does not control yet (the first visit, before it has taken over, or a hard reload,
 * which bypasses it) answers it itself from the same database (auth-messages.ts).
 */
async function sendToServiceWorker(
  type: AuthMessageType,
  data: AuthMessageData = {}
): Promise<WorkerReply> {
  const controller = navigator.serviceWorker?.controller
  if (!controller) {
    try {
      return await answerAuthMessage(type, data)
    } catch (error) {
      return { success: false, error: errorMessage(error) }
    }
  }

  return new Promise<WorkerReply>((resolve, reject) => {
    const messageChannel = new MessageChannel()
    const messageId = crypto.randomUUID()
    const timeout = setTimeout(() => {
      reject(new Error('Service Worker timeout'))
    }, 10000)

    messageChannel.port1.onmessage = (event: MessageEvent<WorkerReply>) => {
      clearTimeout(timeout)
      if (event.data.messageId === messageId) {
        resolve(event.data)
      }
    }

    controller.postMessage({ type, data, messageId }, [messageChannel.port2])
  })
}
