// Service Worker for offline-first operation
// Built as a classic script by vite-plugins/service-worker.js, which defines the three
// constants below: the files to precache, a version (a hash of them), and when they were released.
// The behaviour is in js/app/service-worker-core.ts, which a test can run with fakes.
/* v8 ignore start -- the worker's own start-up: the Playwright tests run it, and service-worker-core.ts is what the unit tests cover */

import { startServiceWorker, type WorkerScope } from './js/app/service-worker-core.ts'
import { readDelivery } from './js/sync/background-setlists.ts'
import { deliverSetlists } from './js/sync/background-upload.ts'

import { observeBackground } from './js/telemetry/background.ts'

declare const self: ServiceWorkerGlobalScope

self.addEventListener('sync', event => {
  const sync = event as ExtendableEvent & { tag: string; lastChance: boolean }
  const delivery = readDelivery(sync.tag)
  if (delivery)
    sync.waitUntil(
      observeBackground('upload', !!delivery.teamId, sync.lastChance === true, stats =>
        deliverSetlists(delivery, fetch, name => indexedDB.open(name), 'upload', stats)
      )
    )
})

self.addEventListener('periodicsync', event => {
  const sync = event as ExtendableEvent & { tag: string }
  const delivery = readDelivery(sync.tag)
  if (!delivery) return
  sync.waitUntil(
    observeBackground('refresh', !!delivery.teamId, false, stats =>
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
        if (windows.some(client => client.visibilityState === 'visible'))
          return stats.skip('visible')
        return deliverSetlists(delivery, fetch, name => indexedDB.open(name), 'refresh', stats)
      })
    )
  )
})

startServiceWorker(self as unknown as WorkerScope, caches, (input, init) => fetch(input, init), {
  precache: __PRECACHE__,
  cacheVersion: __CACHE_VERSION__,
  deferred: __DEFERRED__,
  releasedAt: __RELEASE_DATE__,
})
/* v8 ignore stop */
