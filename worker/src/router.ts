/**
 * Routing for the Worker's HTTP requests: the auth API, share links, the dev pages, and
 * everything else from the static assets. A function of the request and the Worker's bindings, so
 * it runs in Node as well as in the Worker (`index.ts` passes in what only the Worker has).
 */

import { ACCOUNT_PATH, handleAccount } from './account.ts'
import { DRIVE_PATH, handleDrive } from './account-drive.ts'
import { handleChurch, isChurchPath } from './church.ts'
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
import { handleLibraryPads, isLibraryPadPath } from './library-pads.ts'
import { handleLibraryPdf, isLibraryPdfPath } from './library-pdf.ts'
import { handleLibrarySongs, isLibrarySongPath } from './library-songs.ts'
import { handleOverlays, isOverlayPath } from './overlays.ts'
import { handlePersonalSetlists, isPersonalSetlistPath } from './personal-setlists.ts'
import {
  handleOAuthCallback,
  handleSessionCookie,
  handleSessionLogout,
  handleSessionToken,
  handleSessionUpgrade,
} from './session.ts'
import { handleShareDownload, type ShareCache, shareFileId } from './share.ts'
import { handleShareLive, shareLiveId } from './share-live.ts'
import { withSharePreview } from './share-page.ts'
import { handleShares, isSharePath } from './shares.ts'
import type { TeamDeps } from './team-context.ts'
import { handleTeamRoutes, isTeamPath } from './team-routes.ts'
import { handleTeamSetlists, isTeamSetlistPath } from './team-setlists.ts'
import { handleTelemetry, TELEMETRY_PATH, type TelemetryDeps } from './telemetry.ts'
import { withWorkerSpan } from './trace.ts'

/** The Worker's API, which only the app's own pages may call */
const API_PATHS = /^\/(oauth|session|api)(\/|$)/

async function route(
  request: Request,
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  cache: ShareCache,
  google?: GoogleApi,
  team?: TeamDeps,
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

    // What the page needs that is set on the server (not secret: see Env)
    if (path === '/api/config' && request.method === 'GET') {
      return jsonResponse({ pickerApiKey: env.PICKER_API_KEY ?? null })
    }

    // The page's traces, on their way to Honeycomb (docs/OBSERVABILITY.md)
    if (path === TELEMETRY_PATH) return await handleTelemetry(request, env, ctx, telemetry)

    // The signed-in person's own account: their name and addresses
    if (path === ACCOUNT_PATH && (request.method === 'GET' || request.method === 'PUT')) {
      return await handleAccount(request, env)
    }

    // The account's Google Drive: a token for it, adopting a device's old blob, and disconnecting
    if (path === DRIVE_PATH || path.startsWith(`${DRIVE_PATH}/`)) {
      return await handleDrive(request, env, google)
    }

    if (isChurchPath(path)) return await handleChurch(request, env)

    if (isLibrarySongPath(path)) return await handleLibrarySongs(request, env)

    if (isLibraryPadPath(path)) return await handleLibraryPads(request, env)

    if (isLibraryPdfPath(path)) return await handleLibraryPdf(request, env)

    // The signed-in person's own library and setlists (the personal space on the server)
    if (isPersonalSetlistPath(path)) return await handlePersonalSetlists(request, env)

    // Setlists read from forwarded emails, waiting for the account that sent them
    if (isEmailImportPath(path)) return await handleEmailImports(request, env)

    if (isSharePath(path)) return await handleShares(request, env)

    if (isOverlayPath(path)) return await handleOverlays(request, env)

    if (isTeamSetlistPath(path)) return await handleTeamSetlists(request, env)

    // A device joining a church team's live room (docs/LIVE_SYNC.md)
    const liveTeam = churchLivePath(path)
    if (liveTeam !== null) return await handleChurchLive(request, liveTeam, env)

    // Team spaces (docs/SPACES.md): making one, joining, its people, and its files
    if (isTeamPath(path)) return await handleTeamRoutes(request, env, team)

    // A device joining a share's live room (docs/LIVE_SYNC.md)
    const liveShareId = shareLiveId(path)
    if (liveShareId !== null) return await handleShareLive(request, liveShareId, env)

    // A share link's download (public, encrypted; see docs/SHARING.md)
    const shareId = shareFileId(path)
    if (shareId !== null) {
      return await handleShareDownload(request, shareId, env, {
        cache,
        waitUntil: promise => ctx.waitUntil(promise),
      })
    }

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

    // Not an API route — delegate to static assets (SPA fallback handles unknown paths)
    return env.ASSETS.fetch(request)
  } catch (error) {
    console.error('Worker error:', message(error), error)
    return jsonResponse({ error: 'Internal server error', message: message(error) }, 500)
  }
}

/** The Worker's response to a request, with its own span if the page sent its trace context (trace.ts) */
export function handleRequest(
  request: Request,
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  cache: ShareCache,
  google?: GoogleApi,
  team?: TeamDeps,
  telemetry?: TelemetryDeps
): Promise<Response> {
  return withWorkerSpan(request, env, ctx, telemetry, () =>
    route(request, env, ctx, cache, google, team, telemetry)
  )
}
