/**
 * Routing for the Worker's HTTP requests: the auth API, share links, the dev pages, and
 * everything else from the static assets. A function of the request and the Worker's bindings, so
 * it runs in Node as well as in the Worker (`index.ts` passes in what only the Worker has).
 */

import { ACCOUNT_PATH, handleAccount } from './account.ts'
import { handleChurch, isChurchPath } from './church.ts'
import { handleChurchActivity, isChurchActivityPath } from './church-activity.ts'
import { churchLivePath, handleChurchLive } from './church-team-live.ts'
import { handleEmailImports, isEmailImportPath } from './email-imports.ts'
import {
  handleEmailLink,
  handleEmailLinkPeek,
  handleEmailStart,
  handleEmailVerify,
} from './email-login.ts'
import type { Env } from './env.ts'
import type { GoogleApi } from './google-auth.ts'
import { isCrossOrigin, jsonResponse, message } from './http.ts'
import { handleLibraryHistory, isLibraryHistoryPath } from './library-history.ts'
import { handleLibraryPads, isLibraryPadPath } from './library-pads.ts'
import { handleLibraryPdf, isLibraryPdfPath } from './library-pdf.ts'
import { handleLibrarySongs, isLibrarySongPath } from './library-songs.ts'
import { handleOverlays, isOverlayPath } from './overlays.ts'
import { handlePersonalSetlists, isPersonalSetlistPath } from './personal-setlists.ts'
import { handlePrintPdf, PRINT_PDF_PATH } from './print-pdf.ts'
import {
  handleOAuthCallback,
  handleSessionCookie,
  handleSessionLogout,
  handleSessionToken,
  handleSessionUpgrade,
} from './session.ts'
import { setlistAccess } from './setlist-access.ts'
import { handleShareLive, shareLiveId } from './share-live.ts'
import { withSharePreview } from './share-page.ts'
import { handleShares, isSharePath } from './shares.ts'
import { handleTeamSetlists, isTeamSetlistPath } from './team-setlists.ts'
import { handleTelemetry, TELEMETRY_PATH, type TelemetryDeps } from './telemetry.ts'
import { recordError, withWorkerSpan } from './trace.ts'

/** The Worker's API, which only the app's own pages may call */
const API_PATHS = /^\/(oauth|session|api)(\/|$)/

async function route(
  request: Request,
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  google?: GoogleApi,
  telemetry?: TelemetryDeps
) {
  const url = new URL(request.url)
  const path = url.pathname

  // (the API only: a share link's page, /s/<id>, is opened from other sites)
  if (API_PATHS.test(path) && isCrossOrigin(request, url)) {
    return jsonResponse({ error: 'Cross-origin requests are not allowed' }, 403)
  }

  try {
    // OAuth endpoints
    if ((path === '/oauth/callback' || path === '/oauth/link') && request.method === 'POST') {
      return await handleOAuthCallback(request, env, google)
    }

    // A Chordless session: the next tokens for a refresh token, and a first one for a blob from before
    if (path === '/session/token' && request.method === 'POST') {
      return await handleSessionToken(request, env)
    }
    if (path === '/session/email/start' && request.method === 'POST') {
      return await handleEmailStart(request, env)
    }
    if (path === '/session/email/verify' && request.method === 'POST') {
      return await handleEmailVerify(request, env)
    }
    if (path === '/session/email/link' && request.method === 'POST') {
      return await handleEmailLink(request, env)
    }
    if (path === '/session/email/link/peek' && request.method === 'POST') {
      return await handleEmailLinkPeek(request, env)
    }
    if (path === '/session/upgrade' && request.method === 'POST') {
      return await handleSessionUpgrade(request, env)
    }
    // The session cookie, set again each time the app starts (or swapped for a refresh token from before)
    if (path === '/session/cookie' && request.method === 'POST') {
      return await handleSessionCookie(request, env)
    }

    // Signing out: the session ends
    if (path === '/session/logout' && request.method === 'POST') {
      return await handleSessionLogout(request, env)
    }

    // The page's traces, on their way to Honeycomb (docs/OBSERVABILITY.md)
    if (path === TELEMETRY_PATH) return await handleTelemetry(request, env, ctx, telemetry)

    // The signed-in person's own account: their name and addresses
    if (path === ACCOUNT_PATH && (request.method === 'GET' || request.method === 'PUT')) {
      return await handleAccount(request, env)
    }

    // A setlist as a PDF, for a device that cannot print (docs/PRINTING.md)
    if (path === PRINT_PDF_PATH) return await handlePrintPdf(request, env)

    if (isChurchActivityPath(path)) return await handleChurchActivity(request, env)

    if (isChurchPath(path)) return await handleChurch(request, env)

    if (isLibrarySongPath(path)) return await handleLibrarySongs(request, env)

    if (isLibraryHistoryPath(path)) return await handleLibraryHistory(request, env)

    if (isLibraryPadPath(path)) return await handleLibraryPads(request, env)

    if (isLibraryPdfPath(path)) return await handleLibraryPdf(request, env)

    // The signed-in person's own library and setlists (the personal space on the server)
    if (isPersonalSetlistPath(path)) return await handlePersonalSetlists(request, env)

    // Setlists read from forwarded emails, waiting for the account that sent them
    if (isEmailImportPath(path)) return await handleEmailImports(request, env)

    if (isSharePath(path)) return await handleShares(request, env)

    const setlist = setlistAccess(request, env, path)
    if (setlist) return await setlist

    if (isOverlayPath(path)) return await handleOverlays(request, env)

    if (isTeamSetlistPath(path)) return await handleTeamSetlists(request, env)

    // A device joining a church team's live room (docs/LIVE_SYNC.md)
    const liveTeam = churchLivePath(path)
    if (liveTeam !== null) return await handleChurchLive(request, liveTeam, env)

    // A device joining a share's live room (docs/LIVE_SYNC.md)
    const liveShareId = shareLiveId(path)
    if (liveShareId !== null) return await handleShareLive(request, liveShareId, env)

    // A share link opened as a page: the app, with a preview for whatever fetched it
    if (path.startsWith('/s/') && request.method === 'GET') {
      const page = await env.ASSETS.fetch(request)
      if (!page.headers.get('Content-Type')?.includes('text/html')) return page
      const headers = new Headers(page.headers)
      headers.set('X-Robots-Tag', 'noindex, nofollow')
      headers.delete('Content-Length')
      return new Response(withSharePreview(await page.text(), url.origin), {
        status: page.status,
        headers,
      })
    }

    // Dev-only component playgrounds (src/dev/). DEV_PAGES is set only in [env.dev]
    // in wrangler.toml (`npm run dev`). Routed here first via run_worker_first.
    if (path === '/dev' || path.startsWith('/dev/')) {
      if (!env.DEV_PAGES) {
        return new Response('Not Found', { status: 404 })
      }
      // The bare /dev (and /dev/) is the index of the pages: assets are served at the URL they
      // have (html_handling = "none"), so it would otherwise fall through to the app
      if (path === '/dev' || path === '/dev/') {
        return env.ASSETS.fetch(new Request(new URL('/dev/index.html', url), request))
      }
      return env.ASSETS.fetch(request)
    }

    // A built file (hashed, so cached for good: public/_headers). One that is not there is not the app shell: the
    // host answers it with the shell (200, HTML), and the headers for /assets/ made that "immutable", so a browser
    // that asked for a file before it was there (a deploy going out) kept the shell under a script's name for a
    // year, and the app was blank until its site data was cleared. It is a 404, and never kept.
    if (path.startsWith('/assets/') && !path.endsWith('.html')) {
      const file = await env.ASSETS.fetch(request)
      if (!file.headers.get('Content-Type')?.includes('text/html')) return file
      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
      })
    }

    // An API path nothing above answered is not the app's page: a socket asking for one (the assets cannot take it) or a call is told so
    if (API_PATHS.test(path) && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      return jsonResponse({ error: 'Not found' }, 404)
    }

    // Not an API route — delegate to static assets (SPA fallback handles unknown paths)
    return env.ASSETS.fetch(request)
  } catch (error) {
    console.error('Worker error:', message(error), error)
    recordError(error)
    return jsonResponse({ error: 'Internal server error', message: message(error) }, 500)
  }
}

/** The Worker's response to a request, with its own span if the page sent its trace context (trace.ts) */
export function handleRequest(
  request: Request,
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  google?: GoogleApi,
  telemetry?: TelemetryDeps
): Promise<Response> {
  return withWorkerSpan(request, env, ctx, telemetry, () =>
    route(request, env, ctx, google, telemetry)
  )
}
