import { chromium } from '@playwright/test'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { makeSetlist } from './builders.ts'
import { expect, openApp, test } from './fixtures.ts'
import { initialSetlist } from './space-server-fake.ts'

// Playwright's temporary incognito contexts expose SyncManager but reject register().
test('a worker sends and refreshes setlists after the last Chordless tab closes', async ({
  browserName,
  channel,
  baseURL,
}) => {
  test.skip(browserName !== 'chromium', 'One-off Background Sync requires Chromium')
  // A second browser and three loads of the app: 4 seconds on Linux, but 12 to 30 on CI's Windows runners
  test.slow()
  const context = await chromium.launchPersistentContext('', {
    baseURL,
    channel: channel ?? 'chromium',
    ignoreDefaultArgs: ['--disable-background-networking'],
  })
  try {
    const runs: Record<string, unknown>[] = []
    await context.route('**/api/otlp/v1/traces', async route => {
      const request = route.request()
      if (request.serviceWorker()) {
        const span = request.postDataJSON().resourceSpans[0].scopeSpans[0].spans[0]
        if (span.name === 'chordless.background.run')
          runs.push(
            Object.fromEntries(
              span.attributes.map(
                ({ key, value }: { key: string; value: Record<string, unknown> }) => [
                  key,
                  Object.values(value)[0],
                ]
              )
            )
          )
      }
      await route.fulfill({ status: 204 })
    })
    const page = await context.newPage()
    await context.addInitScript(() => localStorage.setItem('setup-done', '1'))
    await openApp(page, '/')
    await page.evaluate(async () => {
      const { ensureDefaultSpace, updateSpace } = await import('/js/spaces/space.ts')
      const { id } = await ensureDefaultSpace()
      await updateSpace(id, { server: { libraryId: 'mine', movedAt: new Date().toISOString() } })
    })
    await page.reload()
    await page.waitForFunction(() => window.chordlessBooted)
    let release!: () => void
    const closed = new Promise<void>(resolve => {
      release = resolve
    })
    const writes: string[] = []
    await context.route('**/api/v2/account/setlists/background-batch', async route => {
      const request = route.request()
      if (request.serviceWorker() && request.headers()['x-chordless-account'] === 'owner')
        writes.push(request.postDataJSON().ops[0].record.name)
      await closed
      await route.fulfill({ json: { results: [{ status: 'ok', version: 1 }] } })
    })
    await page.waitForFunction(async () =>
      Boolean(await caches.match('/__chordless_background_reports__'))
    )
    const refreshTag = await page.evaluate(
      async list => {
        // Simulate installed-app permission and capture what the foreground schedules.
        let registered!: (tag: string) => void
        const tag = new Promise<string>(resolve => {
          registered = resolve
        })
        Object.defineProperty(ServiceWorkerRegistration.prototype, 'periodicSync', {
          value: {
            getTags: async () => [],
            register: async (value: string) => {
              registered(value)
            },
          },
        })
        Object.defineProperty(navigator.permissions, 'query', {
          value: async () => ({ state: 'granted' }),
        })
        const { storeSignIn } = await import('/js/account/google-auth.ts')
        const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
        const { syncSpaceDataFor } = await import('/js/sync/space-data-runtime.ts')
        const send = window.fetch.bind(window)
        window.fetch = async (input, init) => {
          const path = new URL(input instanceof Request ? input.url : String(input), location.href)
            .pathname
          if (path === '/api/v2/libraries/mine/songs')
            return Response.json({ songs: [] }, { headers: { 'X-Chordless-Account': 'owner' } })
          if (path === '/api/v2/account/setlists') {
            // The first song index must schedule downloads before this read completes.
            await tag
            return Response.json({ setlists: [] }, { headers: { 'X-Chordless-Account': 'owner' } })
          }
          if (path === '/api/v2/account/overlays')
            return Response.json({ body: { settings: {}, songs: {}, setlists: {} }, version: 0 })
          return send(input, init)
        }
        await storeSignIn('', {})
        const db = await openDefaultSpace()
        if (db.dbName !== 'personal') throw Error(db.dbName)
        await syncSpaceDataFor(db.spaceId)
        // Keep the page offline while Chromium can dispatch a real sync event.
        Object.defineProperty(navigator, 'onLine', { value: false })
        await db.saveSetlist(list)
        db.db?.close()
        return tag
      },
      makeSetlist({ name: 'After close' })
    )
    expect(refreshTag).toBeTruthy()
    await expect.poll(() => writes, { timeout: 10000 }).toEqual(['After close'])
    await page.close()
    release()
    const worker = context.serviceWorkers()[0]
    const readSaved = () =>
      worker.evaluate(async () => {
        const read = <T>(request: IDBRequest<T>) =>
          new Promise<T>(resolve => {
            request.onsuccess = () => resolve(request.result)
          })
        const db = await read(indexedDB.open('personal'))
        try {
          const tx = db.transaction(['space_outbox', 'setlists'])
          const [count, list] = await Promise.all([
            read(tx.objectStore('space_outbox').count()),
            read(tx.objectStore('setlists').get('setlist-1')),
          ])
          return { count, version: list.version }
        } finally {
          db.close()
        }
      })
    await expect.poll(readSaved).toEqual({ count: 0, version: 1 })

    const headers = { 'X-Chordless-Account': 'owner' }
    const bundle = { format: 1, chordpro: '{title: On the way}', musicxml: null }
    const song = {
      songUuid: 'uuid-a',
      songId: 'a',
      title: 'On the way',
      key: null,
      ccli: null,
      licence: null,
      isDefault: true,
      versionOf: null,
      versionLabel: '',
      version: 1,
      modifiedAt: '2026-12-25',
      contentHash: await sha256Hex(JSON.stringify(bundle)),
    }
    await context.route('**/api/v2/libraries/mine/songs', async route => {
      const missing = { ...song, songUuid: 'uuid-b', songId: 'b' }
      await route.fulfill({ headers, json: { songs: [song, missing] } })
    })
    let finish!: () => void
    const slowChart = new Promise<void>(resolve => {
      finish = resolve
    })
    await context.route('**/api/v2/libraries/mine/songs/uuid-b/bundle', async route => {
      await slowChart
      await route.fulfill({ status: 503, headers })
    })
    await context.route('**/api/v2/libraries/mine/songs/uuid-a/bundle', async route => {
      await route.fulfill({ headers, json: { song, bundle } })
    })
    await context.route('**/api/v2/account/setlists', async route => {
      await route.fulfill({
        headers: { 'X-Chordless-Account': 'owner' },
        json: {
          setlists: [
            {
              ...initialSetlist('setlist-1'),
              date: '2999-01-01',
              songs: initialSetlist('setlist-1').songs.slice(0, 1),
              version: 2,
            },
          ],
        },
      })
    })
    // Exercise the built worker without waiting for the browser's periodic schedule.
    const refresh = worker.evaluate(async tag => {
      let work: Promise<unknown> | undefined
      self.dispatchEvent(
        Object.assign(new Event('periodicsync'), {
          tag,
          waitUntil: (task: Promise<unknown>) => {
            work = task
          },
        })
      )
      await work
    }, refreshTag)
    // The setlist only needs A. It must become playable while B is still downloading.
    try {
      await expect.poll(readSaved, { timeout: 8000 }).toEqual({ count: 0, version: 2 })
    } finally {
      finish()
      await refresh
    }
    await expect
      .poll(() => runs)
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            'chordless.background.mode': 'upload',
            'chordless.background.accepted': 1,
            'chordless.background.outcome': 'ok',
          }),
          expect.objectContaining({
            'chordless.background.mode': 'refresh',
            'chordless.background.setlists': 1,
            'chordless.background.charts': 1,
            'chordless.background.outcome': 'partial',
          }),
        ])
      )
    expect(JSON.stringify(runs)).not.toMatch(/After close|On the way|uuid-a|owner|setlist-1/)
    // The page can recover counts without a new manifest or another worker event.
    await context.route('**/api/**', route => route.abort('internetdisconnected'))
    const reopened = await context.newPage()
    await reopened.addInitScript(() => Object.defineProperty(navigator, 'onLine', { value: false }))
    await openApp(reopened, '/')
    await expect(reopened.locator('song-sync-progress')).toContainText(
      'Chart downloads paused (1 of 2)'
    )
  } finally {
    await context.close()
  }
})
