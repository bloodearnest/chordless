/**
 * The report of a launch (docs/OBSERVABILITY.md, `chordless.storage.launch`): whether what the app
 * keeps on the device (src/js/app/storage-survival.ts) was there when it started. Made once the SDK has
 * started, so one for each page load while reports are on.
 */
import type { Attributes } from '@opentelemetry/api'
import { getBlob } from '../account/auth-db.ts'
import { type LaunchReport, launchReport } from '../app/storage-survival.ts'
import { fetchInTime } from '../utils/fetch-in-time.ts'
import { recordSpan } from './telemetry.ts'

/** Whether the sign-in's record is in the device's storage; null where it cannot be read */
async function signedInRecord(): Promise<boolean | null> {
  try {
    return (await getBlob()) !== undefined
    /* v8 ignore start -- a database that will not open: the test browser's does */
  } catch {
    return null
  }
  /* v8 ignore stop */
}

/**
 * Whether the browser still holds a valid session cookie, asked of the Worker. The cookie is `HttpOnly` and the
 * browser's own, so it can outlive what script wrote (docs/OFFLINE_STORAGE.md). It is asked in the way the app asks
 * each time it starts (`POST /session/cookie`: a valid cookie is set again for another 400 days, a refused one removed),
 * so it changes nothing that the next start would not. `null` where the Worker cannot be reached, or the browser says it is offline.
 */
export async function sessionCookieValid(
  online: boolean = navigator.onLine
): Promise<boolean | null> {
  // (not asked offline: nothing could answer, and WebKit reports the failed request as an uncaught error of the page)
  if (!online) return null
  try {
    const response = await fetchInTime('/session/cookie', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    if (response.status === 200) return true
    if (response.status === 401) return false
    return null
  } catch {
    return null
  }
}

/**
 * Whether the launch should ask about the cookie: the device holds no sign-in, and a store has lost the marker the last
 * launch left (or never had one). A person who is signed out with every store kept is not asked, nor is a signed in one.
 */
export function shouldAskCookie(report: LaunchReport, signedIn: boolean | null): boolean {
  return signedIn === false && (report.localStorage === 'new' || report.indexedDb === 'new')
}

/**
 * The span's attributes for a launch: only counts, times and yes or no (never anything of the person's).
 * `cookieValid` is the answer of `sessionCookieValid`, or `null` where it was not asked or not answered.
 */
export function launchAttributes(
  report: LaunchReport,
  signedIn: boolean | null,
  now: Date = new Date(),
  cookieValid: boolean | null = null
): Attributes {
  const attributes: Attributes = {
    'chordless.storage.local': report.localStorage,
    'chordless.storage.indexeddb': report.indexedDb,
    'chordless.storage.launches': report.launches,
    'chordless.storage.first_seen_days': Math.floor(
      (now.getTime() - Date.parse(report.firstSeen)) / 86_400_000
    ),
    // Neither store remembered an earlier launch: the first launch, or everything was cleared (a
    // device that does it at every launch shows this on all its reports, each with a new device id)
    'chordless.storage.fresh': report.launches === 1,
    'chordless.storage.controlled': report.controlled,
  }
  if (report.previous) {
    attributes['chordless.storage.previous_s'] = Math.round(
      (now.getTime() - Date.parse(report.previous)) / 1000
    )
  }
  if (report.persisted !== null) attributes['chordless.storage.persisted'] = report.persisted
  if (report.caches !== null) attributes['chordless.storage.caches'] = report.caches
  if (signedIn !== null) attributes['chordless.storage.signed_in_record'] = signedIn
  if (cookieValid !== null) attributes['chordless.storage.cookie_valid'] = cookieValid
  // The device was signed in and lost it, while the browser kept the session cookie: what the browser cleared (or what
  // was evicted) and the person can still be signed in again from. Always present, so a trigger can name the column.
  attributes['chordless.storage.evicted'] = cookieValid === true && signedIn === false
  return attributes
}

/** Send this launch's report (once the SDK is started); `reportOf` is what a test replaces */
export async function reportLaunch(
  reportOf: () => Promise<LaunchReport> = launchReport
): Promise<void> {
  const [report, signedIn] = await Promise.all([reportOf(), signedInRecord()])
  const cookieValid = shouldAskCookie(report, signedIn) ? await sessionCookieValid() : null
  recordSpan(
    'chordless.storage.launch',
    launchAttributes(report, signedIn, new Date(), cookieValid)
  )
}
