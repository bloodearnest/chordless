/**
 * Routing for the Worker's HTTP requests: the auth API, share links, the dev pages, and
 * everything else from the static assets. A function of the request and the Worker's bindings, so
 * it runs in Node as well as in the Worker (`index.ts` passes in what only the Worker has).
 */

import { type ApiEnv, retiredBusinessApi, routeApi } from './api.ts'
import { churchLivePath, handleChurchLive } from './church-team-live.ts'
import type { GoogleApi } from './google-auth.ts'
import { internalError, isCrossOrigin, jsonResponse, message, privateResponse } from './http.ts'
import { isShareDownload } from './share-api.ts'
import { handleShareLive, shareLiveId } from './share-live.ts'
import { withSharePreview } from './share-page.ts'
import { handleTelemetry, TELEMETRY_PATH, type TelemetryDeps } from './telemetry.ts'
import { recordError, withWorkerSpan } from './trace.ts'

/** The Worker's API, which only the app's own pages may call */
const API_PATHS = /^\/(oauth|session|api)(\/|$)/

async function route(
  request: Request,
  env: ApiEnv,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  google?: GoogleApi,
  telemetry?: TelemetryDeps
) {
  const url = new URL(request.url)
  const path = url.pathname

  // (the API only: a share link's page, /s/<id>, is opened from other sites)
  if (API_PATHS.test(path) && isCrossOrigin(request, url)) {
    return privateResponse(jsonResponse({ error: 'Cross-origin requests are not allowed' }, 403))
  }

  try {
    if (API_PATHS.test(path)) {
      // Check before Hono, legacy aliases and live upgrades. An old build can
      // send a queued write without ever asking about compatibility.
      if (path !== TELEMETRY_PATH && retiredBusinessApi(path, env)) {
        // Older recipients erase the cached setlist on any 404 or 410, before
        // reading the error code. An update must leave its local expiry intact.
        const status = request.method === 'GET' && isShareDownload(path) ? 403 : 410
        const response =
          request.method === 'HEAD'
            ? new Response(null, { status })
            : jsonResponse({ error: 'CLIENT_UPDATE_REQUIRED' }, status)
        return privateResponse(response)
      }
      const response = await routeApi(request, env, path, google ? { google } : undefined)
      if (response) return response
    }

    // The page's traces, on their way to Honeycomb (docs/OBSERVABILITY.md)
    if (path === TELEMETRY_PATH) return await handleTelemetry(request, env, ctx, telemetry)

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
    return internalError()
  }
}

/** The Worker's response to a request, with its own span if the page sent its trace context (trace.ts) */
export function handleRequest(
  request: Request,
  env: ApiEnv,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  google?: GoogleApi,
  telemetry?: TelemetryDeps
): Promise<Response> {
  return withWorkerSpan(request, env, ctx, telemetry, bindings =>
    route(request, bindings, ctx, google, telemetry)
  )
}
