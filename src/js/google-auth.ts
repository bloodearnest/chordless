/**
 * Google Auth Integration using Google Identity Services (GSI)
 *
 * Vanilla JS implementation, no npm dependencies.
 * Uses GSI from CDN: https://accounts.google.com/gsi/client
 *
 * ## OAuth Authorization Flow
 *
 * 1. User clicks "Continue with Google" (the sign-in form)
 * 2. GSI OAuth code client opens popup with scopes: openid, email, profile (who the person is, and no more)
 * 3. User authorizes, popup returns authorization code
 * 4. POST code to auth proxy /oauth/callback
 * 5. Auth proxy exchanges code for tokens (including ID token), joins the Google login to the person's account, and issues a
 *    Chordless session as the session cookie
 * 6. Store who signed in in Service Worker IndexedDB (the session is the cookie: the page holds no token of Chordless's;
 *    `confirmSession`)
 */

import { cachedAccount, forgetAccount, loadAccount } from './account-info.ts'
import type { AuthMetadata, StoredBlob, StoredUser } from './auth-db.ts'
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

/** Order cookie changes and their matching local writes across tabs. */
function sessionChange<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks.request('chordless-session', work)
}

/** What the worker sends back once it has exchanged the authorization code */
export interface AuthorizeResult {
  access_token: string
  expires_in: number
  user: StoredUser | null
}

/**
 * Ask Google for an authorization code with these scopes, have the Worker exchange it for the
 * encrypted blob, and keep the sign-in. The consent screen is forced every time, so what is
 * granted is always what the person just chose (Google otherwise reuses an earlier consent).
 */
function signInWith(operation: 'callback' | 'link'): Promise<AuthorizeResult> {
  return new Promise<AuthorizeResult>((resolve, reject) => {
    // access_type and prompt are not in Google's typed config, but are sent
    const config: google.accounts.oauth2.CodeClientConfig & {
      access_type: 'offline'
      prompt: 'consent'
    } = {
      client_id: GOOGLE_CLIENT_ID,
      scope: IDENTITY_SCOPES,
      ux_mode: 'popup',
      access_type: 'offline',
      prompt: 'consent',
      callback: response => {
        void sessionChange(async () => {
          if (response.error) {
            throw new Error(response.error)
          }

          const blobResponse = await fetch(`${AUTH_PROXY_URL}/oauth/${operation}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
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

          return { access_token, expires_in, user: normalizedUser || user }
        }).then(resolve, reject)
      },
    }
    google.accounts.oauth2.initCodeClient(config).requestCode()
  })
}

/** Sign in to the account of the selected Google identity. */
export async function authorizeWithGoogle(): Promise<AuthorizeResult> {
  await initGoogleAuth()
  return signInWith('callback')
}

/** Attach the selected Google login to the current Chordless account. */
export async function linkGoogle(): Promise<AuthorizeResult> {
  await initGoogleAuth()
  return signInWith('link')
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
 * blob, so no Drive): `getDriveState()` says 'not-connected' until Google is connected.
 */
export async function signInWithEmail(address: string, code: string): Promise<void> {
  return sessionChange(async () => {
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
  })
}

/**
 * Sign in with the link in the email (/sign-in/<id>): the same sign-in as typing the code, for the address the
 * link was sent to. Resolves to the page the person asked for the link from.
 */
export async function signInWithLink(id: string): Promise<string> {
  return sessionChange(async () => {
    const response = await fetch(`${AUTH_PROXY_URL}/session/email/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new EmailCodeError('expired', body.error || 'The link was not accepted')
    await keepEmailSession(body, String(body.email))
    return typeof body.next === 'string' ? body.next : '/'
  })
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
  // (the teams this person is in are looked for in the background)
  followUp(
    import('./team-memberships.ts').then(({ checkTeamMemberships }) =>
      checkTeamMemberships({ force: true })
    )
  )
  askForName()
}

/** Whether this device is signed in to Chordless: only the Worker ends it (`confirmSession`), never Google */
export type SignInState = 'signed-out' | 'signed-in'

export async function getSignInState(): Promise<SignInState> {
  return (await isAuthenticated()) ? 'signed-in' : 'signed-out'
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
 * Whether this device is still signed in, asked of the Worker (docs/SPACES.md, "Sign-in model"): the app asks
 * each time it starts, and again when the Worker refuses a call as from no one. The answer sets the session
 * cookie again for another 400 days. A device signed in from before the cookie sends its refresh token, which the
 * cookie then holds, and the device stops keeping it; one from before sessions sends its Google blob to
 * `/session/upgrade`, which proves who it is. `signed-out` only when the Worker says so: the device then
 * forgets the sign-in, and says so. Offline, or a failure of the Worker's, is `unknown`, and changes nothing.
 */
export async function confirmSession(): Promise<'signed-in' | 'signed-out' | 'unknown'> {
  return sessionChange(async () => {
    const stored = await getStoredBlob()
    if (!stored) return 'signed-out'
    const refresh_token = stored.metadata.session?.refresh_token
    let status: number
    try {
      status = await traced('chordless.auth.cookie', {}, async span => {
        const send = timedFetch('worker', undefined, () => span)
        const response = await send(`${AUTH_PROXY_URL}/session/cookie`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(refresh_token ? { refresh_token } : {}),
        })
        span.setAttribute('chordless.auth.cookie_status', response.status)
        return response.status
      })
    } catch {
      return 'unknown'
    }
    // (a device signed in before sessions holds only its Google blob, which still proves who it is: the session it gets
    // from it is set as the cookie)
    if (status === 401 && stored.blob) {
      try {
        status = (
          await fetch(`${AUTH_PROXY_URL}/session/upgrade`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blob: stored.blob }),
          })
        ).status
      } catch {
        return 'unknown'
      }
    }
    if (status === 401) {
      await signedOutHere()
      return 'signed-out'
    }
    if (status !== 200) return 'unknown'
    // (the cookie holds it now: the device keeps no token of its own)
    const latest = await getStoredBlob()
    if (latest?.metadata.session) {
      const { session: _kept, ...metadata } = latest.metadata
      await storeSignIn(latest.blob, metadata)
    }
    return 'signed-in'
  })
}

/** Whether the Worker says the session has ended (it refused a call as from no one): see `confirmSession` */
export async function sessionHasEnded(): Promise<boolean> {
  return (await confirmSession()) === 'signed-out'
}

/** The Worker has ended the session: the device forgets the sign-in, and says so, with the way to sign in again */
async function signedOutHere(): Promise<void> {
  forgetAccount()
  await sendToServiceWorker('DELETE_BLOB')
  const [{ toast }, { goTo }] = await Promise.all([import('./toast.ts'), import('./navigation.ts')])
  toast(t('session-ended'), {
    action: { label: t('session-ended-sign-in'), run: () => void goTo('/sign-in') },
  })
}

/** A token this close to its end is replaced before it is used */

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
  return sessionChange(async () => {
    forgetAccount()
    // (the session ends at the Worker too, by its cookie, if it can be reached; the device is signed out whatever happens)
    const session = (await getStoredBlob())?.metadata.session
    if (navigator.onLine)
      await fetch(`${AUTH_PROXY_URL}/session/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(session ? { refresh_token: session.refresh_token } : {}),
        signal: AbortSignal.timeout(10_000),
      }).catch(
        /* v8 ignore next -- offline: the session ends by itself, after 400 days unused */
        () => {}
      )
    const response = await sendToServiceWorker('DELETE_BLOB')
    if (!response.success) throw new Error(response.error || 'Failed to delete the sign-in')
  })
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
