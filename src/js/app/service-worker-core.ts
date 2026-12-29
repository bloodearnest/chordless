/**
 * The service worker's behaviour: precaching, routing and the auth blob messages. The entry
 * (src/service-worker.ts) gives it the worker's globals, so a test can give it fakes. It declares
 * the little it needs of them itself: the DOM and WebWorker type libraries do not mix.
 */
import { type AuthMessageData, answerAuthMessage, isAuthMessage } from '../account/auth-messages.ts'
import { SHARED_CACHE_NAME, storeShared } from '../import/shared-incoming.ts'
import { PAD_CACHE_NAME } from '../media/pad-keys.ts'
import { errorMessage } from '../utils/errors.ts'

interface WaitEvent {
  waitUntil(promise: Promise<unknown>): void
}

/** Requests that need not come to the worker at all (Chrome 123 and later; not in TypeScript's library) */
interface InstallEvent extends WaitEvent {
  addRoutes?(
    routes: { condition: { urlPattern: { pathname: string } }; source: 'network' }[]
  ): Promise<void>
}

interface WorkerMessage {
  waitUntil(promise: Promise<unknown>): void
  data?: { type?: string; data?: AuthMessageData; messageId?: string } | null
  ports?: readonly MessagePort[]
}

interface WorkerFetch extends WaitEvent {
  request: Request
  respondWith(response: Response | Promise<Response>): void
}

/** What the worker needs of its global scope (the ServiceWorkerGlobalScope) */
export interface WorkerScope {
  registration: { active: unknown }
  location: { origin: string }
  clients: {
    claim(): Promise<void>
  }
  skipWaiting(): Promise<void>
  addEventListener(type: 'install', listener: (event: InstallEvent) => void): void
  addEventListener(type: 'activate', listener: (event: WaitEvent) => void): void
  addEventListener(type: 'message', listener: (event: WorkerMessage) => void): void
  addEventListener(type: 'fetch', listener: (event: WorkerFetch) => void): void
}

/**
 * What the build gives the worker: the files to precache, and the version they make; and the
 * heavy files to fetch later, when the page asks, each with a hash of its contents
 */
export interface WorkerConfig {
  precache: string[]
  cacheVersion: string
  deferred: Record<string, string>
  releasedAt: string
}

/**
 * The Worker's own requests (the API and the sign-in), which are the browser's to make: a service worker is not replaced
 * while requests are coming to it, so a sync held up an update (docs/RECOVERY.md, "When a downloaded update does not take over")
 */
const NETWORK_ONLY = ['/api/', '/oauth/', '/session/']

/** A copy that could not be kept (the storage is full, or a browser without static routes) costs speed, and never the answer it is a copy of */
const notKept = () => undefined

export function startServiceWorker(
  scope: WorkerScope,
  caches: CacheStorage,
  doFetch: typeof fetch,
  config: WorkerConfig
) {
  const PRECACHE = config.precache
  const PRECACHED = new Set(PRECACHE)
  const CACHE_NAME = `cache-${config.cacheVersion}`
  const DEFERRED_CACHE_NAME = 'deferred-v1'
  /** A deferred file is kept under its path and the hash of its contents: a changed file is a new key */
  const deferredKey = (path: string) => `${path}?v=${config.deferred[path]}`
  const isDeferred = (path: string) => Object.hasOwn(config.deferred, path)
  const RUNTIME_CACHE_NAME = 'runtime-v1'

  // Install service worker and cache assets
  scope.addEventListener('install', event => {
    // A first install takes over at once. An update waits, with its own copy of the files, until
    // the page asks for it (a SKIP_WAITING message: see app-update.ts) or the app is closed and
    // opened again, so a page that is open and playing is never changed under the user.
    const activate = !scope.registration.active
    // Where the browser can, it does not even ask this worker about them. Where it cannot, or will not, they are left
    // to it one at a time (the fetch handler)
    const routes = NETWORK_ONLY.map(prefix => ({
      condition: { urlPattern: { pathname: `${prefix}*` } },
      source: 'network' as const,
    }))
    event.waitUntil(Promise.resolve(event.addRoutes?.(routes)).catch(notKept))
    event.waitUntil(
      caches.open(CACHE_NAME).then(async cache => {
        // Not cache.addAll, which keeps any 200: the host answers a file it has not got (yet, while a
        // deploy is going out) with the app shell, and that kept under a script's name left the app
        // blank, for a whole version. A file that is not the file fails the install, which is tried again.
        await Promise.all(
          PRECACHE.map(async url => {
            // Bypass the HTTP cache: a file with no hash in its name must be this version's
            const response = await doFetch(new Request(url, { cache: 'reload' }))
            if (!(url === '/' ? response.ok : isTheFile(response, url))) {
              throw new Error(
                `Could not precache ${url}: ${response.status} ${response.headers.get('Content-Type')}`
              )
            }
            await cache.put(url, response)
          })
        )
        if (activate) await scope.skipWaiting()
      })
    )
  })

  /** Drop the deferred files that are not this version's: ones that changed or went */
  async function pruneDeferred() {
    if (!(await caches.has(DEFERRED_CACHE_NAME))) return
    const cache = await caches.open(DEFERRED_CACHE_NAME)
    const current = new Set(Object.keys(config.deferred).map(deferredKey))
    for (const request of await cache.keys()) {
      const { pathname, search } = new URL(request.url)
      if (!current.has(pathname + search)) await cache.delete(request)
    }
  }

  // Activate and clean up old caches
  scope.addEventListener('activate', event => {
    event.waitUntil(
      caches.keys().then(async cacheNames => {
        await pruneDeferred()
        await Promise.all(
          cacheNames.map(cacheName => {
            if (
              cacheName !== CACHE_NAME &&
              cacheName !== DEFERRED_CACHE_NAME &&
              cacheName !== PAD_CACHE_NAME &&
              cacheName !== RUNTIME_CACHE_NAME &&
              cacheName !== SHARED_CACHE_NAME
            ) {
              return caches.delete(cacheName)
            }
            return undefined
          })
        )
        await scope.clients.claim()
      })
    )
  })

  // Handle messages from clients
  scope.addEventListener('message', event => event.waitUntil(handleMessage(event)))

  async function handleMessage(event: WorkerMessage) {
    const { type, messageId } = event.data || {}
    // (a message that needs its data and has none fails below, and is answered as an error)
    const data: AuthMessageData = event.data?.data ?? {}

    try {
      switch (type) {
        case 'GET_VERSION':
          // Which version of the app this worker (and the files it serves) is
          respondToClient(event, messageId, {
            success: true,
            version: config.cacheVersion,
            released: config.releasedAt,
          })
          break

        case 'SKIP_WAITING':
          await scope.skipWaiting()
          break

        case 'PRECACHE_DEFERRED':
          respondToClient(event, messageId, { success: true, ...(await fetchDeferred()) })
          break

        case 'STOP_DEFERRED':
          // An update is wanted: a worker with work under way is not replaced until it is done
          stopFetching?.abort()
          break

        default:
          // The sign-in's messages (auth-messages.ts): a page it does not control answers them itself
          if (isAuthMessage(type)) {
            respondToClient(event, messageId, { ...(await answerAuthMessage(type, data)) })
          } else {
            console.warn('[SW] Unknown message type:', type)
          }
      }
    } catch (error) {
      console.error('[SW] Error handling message:', error)
      respondToClient(event, messageId, { success: false, error: errorMessage(error) })
    }
  }

  /**
   * Whether a response is the file asked for. The host answers a path it has no file for with the
   * app shell (200, HTML): that must never be kept as a script or a picture.
   */
  function isTheFile(response: Response, pathname: string) {
    if (!response.ok) return false
    const type = response.headers.get('Content-Type') ?? ''
    return pathname.endsWith('.html') || !type.startsWith('text/html')
  }

  let fetching: Promise<{ done: number; total: number }> | null = null
  let stopFetching: AbortController | null = null

  /**
   * Fetch the deferred files the device does not have yet, one at a time and at low priority, and
   * keep them. What it cannot get now (offline, a server error) it leaves for the next time the
   * page asks, which is every time the app loads. Says how many of them are kept.
   */
  function fetchDeferred() {
    if (fetching) return fetching
    const stop = new AbortController()
    const { signal } = stop
    stopFetching = stop
    fetching = (async () => {
      const cache = await caches.open(DEFERRED_CACHE_NAME)
      let done = 0
      const paths = Object.keys(config.deferred)
      for (const path of paths) {
        if (signal.aborted) break
        try {
          if (await cache.match(deferredKey(path))) {
            done++
            continue
          }
          const response = await doFetch(path, { priority: 'low', signal } as RequestInit)
          if (!isTheFile(response, path)) continue
          await cache.put(deferredKey(path), response)
          done++
        } catch {
          // Offline, no room, or told to stop: not kept, and tried again next time
        }
      }
      return { done, total: paths.length }
    })().finally(() => {
      fetching = null
    })
    return fetching
  }

  // Helper to respond to client messages
  function respondToClient(
    event: WorkerMessage,
    messageId: string | undefined,
    response: Record<string, unknown>
  ) {
    if (event.ports?.[0]) {
      event.ports[0].postMessage({ messageId, ...response })
    }
  }

  // Fetch event handler - routes requests
  scope.addEventListener('fetch', event => {
    const url = new URL(event.request.url)

    // Always pass through Google OAuth/GSI requests
    if (url.origin === 'https://accounts.google.com') {
      return
    }

    // Only handle same-origin requests
    if (url.origin !== scope.location.origin) {
      return
    }

    // Dev-only component playgrounds (src/dev/) - leave entirely to the browser.
    // Not part of the app: never cached, and not served in production.
    if (url.pathname === '/dev' || url.pathname.startsWith('/dev/')) {
      return
    }

    // Something shared to the app from another app (the manifest's share_target): keep it for the
    // import page, which takes it from the cache, and go there
    if (url.pathname === '/share-target') {
      event.respondWith(
        (async () => {
          if (event.request.method === 'POST') {
            try {
              await storeShared(await event.request.formData(), caches)
            } catch (error) {
              console.error('[SW] Could not keep what was shared:', error)
            }
          }
          return Response.redirect(new URL('/import-song', scope.location.origin).href, 303)
        })()
      )
      return
    }

    // API and auth requests, where the browser still asks: left to it, not passed on from here
    if (NETWORK_ONLY.some(prefix => url.pathname.startsWith(prefix))) {
      return
    }

    // The heavy files fetched after the app loaded (fetchDeferred): named by hash, or versioned
    // with their cache, so what is kept is right and is used without asking the network. Fetched
    // and kept now if it is not there yet (the first use came before the page asked).
    if (isDeferred(url.pathname)) {
      event.respondWith(
        caches.open(DEFERRED_CACHE_NAME).then(async cache => {
          const cached = await cache.match(deferredKey(url.pathname))
          if (cached) return cached
          const response = await doFetch(event.request)
          if (isTheFile(response, url.pathname)) {
            const copy = response.clone()
            event.waitUntil(cache.put(deferredKey(url.pathname), copy).catch(notKept))
          }
          return response
        })
      )
      return
    }

    // Built files, precached when this version installed: named by hash (or versioned with
    // the cache), so the cached copy is the right one. Everything else of the app's is below.
    if (PRECACHED.has(url.pathname) && url.pathname !== '/') {
      event.respondWith(
        caches
          .open(CACHE_NAME)
          .then(cache => cache.match(url.pathname))
          // (a copy that is not the file, such as the app shell kept as a script, is not served)
          .then(cached =>
            cached && isTheFile(cached, url.pathname) ? cached : doFetch(event.request)
          )
      )
      return
    }

    // JS/TS/CSS (modules, in dev; the build hashes them and precaches them): network-first, bypassing HTTP cache, fallback to SW cache for offline
    if (url.pathname.match(/\.(css|js|ts)$/)) {
      event.respondWith(
        doFetch(event.request, { cache: 'no-store' })
          .then(response => {
            if (isTheFile(response, url.pathname)) {
              const clone = response.clone()
              event.waitUntil(
                caches
                  .open(CACHE_NAME)
                  .then(cache => cache.put(event.request, clone))
                  .catch(notKept)
              )
            }
            return response
          })
          // (with nothing cached, respondWith(undefined) was a network error: so is this)
          .catch(async () => (await caches.match(event.request)) ?? Response.error())
      )
      return
    }

    // Direct HTML file requests - pass through to network
    if (url.pathname.endsWith('.html')) {
      event.respondWith(doFetch(event.request))
      return
    }

    // HTML navigation requests - route-based page generation
    const acceptHeader = event.request.headers.get('Accept') || ''
    if (event.request.mode === 'navigate' || acceptHeader.includes('text/html')) {
      event.respondWith(handleRoute(event))
      return
    }

    // The pads of a pad set the user uploaded: only what the app kept
    if (url.pathname.startsWith('/pad-sets/')) {
      event.respondWith(
        caches.open(PAD_CACHE_NAME).then(async cache => {
          const cached = await cache.match(event.request)
          if (cached) {
            return cached
          }
          return new Response('Pad set asset not available offline', { status: 404 })
        })
      )
      return
    }

    // Static assets (icons, images, fonts) - network first, cache as fallback only
    // Store without query string so cache-busted URLs (e.g. ?t=...) can find the entry
    if (url.pathname.match(/\.(svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot)$/)) {
      event.respondWith(
        doFetch(event.request)
          .then(response => {
            if (isTheFile(response, url.pathname)) {
              const clone = response.clone()
              event.waitUntil(
                caches
                  .open(RUNTIME_CACHE_NAME)
                  .then(cache => cache.put(new Request(url.origin + url.pathname), clone))
                  .catch(notKept)
              )
            }
            return response
          })
          .catch(() =>
            caches
              .open(RUNTIME_CACHE_NAME)
              .then(cache => cache.match(event.request, { ignoreSearch: true }))
              .then(cached => cached || new Response('', { status: 404 }))
          )
      )
      return
    }

    // Manifest - network first, fall back to install cache
    if (url.pathname.endsWith('manifest.webmanifest')) {
      event.respondWith(
        doFetch(event.request).catch(() =>
          caches.match(event.request).then(cached => cached || new Response('', { status: 404 }))
        )
      )
      return
    }

    event.respondWith(doFetch(event.request))
  })

  async function handleRoute(event: WorkerFetch) {
    // Every URL is served by the app shell, index.html, which shows the view for it
    // (and a not-found view for a URL that is no page). Always fetch the clean URL:
    // wrangler strips .html, so /index.html redirects to /, and browser navigations
    // have redirect: 'manual', so a redirected SW response causes an error.
    const htmlFile = '/'

    // With a precache the cached shell is the one that goes with the cached files, so it is
    // served at once: waiting for the network first made a slow or hung connection (a venue's
    // wifi) hold up an app that was already on the device. A new version arrives as a new worker.
    if (PRECACHE.length > 0) {
      const cached = await (await caches.open(CACHE_NAME)).match(htmlFile)
      if (cached) return cached
    }

    try {
      const response = await doFetch(htmlFile)
      if (response.ok) {
        // Clone now: once the page is returned its body is being read, and can't be cloned
        // With a precache the cached shell stays the one that goes with the cached files: a
        // newer shell would name files this version has not got, which fails offline.
        if (PRECACHE.length === 0) {
          const copy = response.clone()
          event.waitUntil(
            caches
              .open(CACHE_NAME)
              .then(cache => cache.put(htmlFile, copy))
              .catch(notKept)
          )
        }
      }
      return response
    } catch {
      const cache = await caches.open(CACHE_NAME)
      return (await cache.match(htmlFile)) ?? new Response('Offline', { status: 503 })
    }
  }
}
