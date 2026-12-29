/**
 * The service worker's behaviour (js/app/service-worker-core.ts), run in a page with a fake worker
 * scope, a fake fetch, and the page's own Cache API under names of the test's own. The real
 * worker, installed in a browser, is in service-worker.playwright.ts.
 */
import { expect } from '@open-wc/testing'
import type * as AuthDB from '../src/js/account/auth-db.ts'
import {
  startServiceWorker,
  type WorkerConfig,
  type WorkerScope,
} from '../src/js/app/service-worker-core.ts'
import { SHARED_CACHE_NAME, takeShared } from '../src/js/import/shared-incoming.ts'
import { deleteDatabase, nothingFor, suppressConsoleLogs, waitUntil } from './test-helpers.ts'

const { describe, it, beforeEach, afterEach } = window

suppressConsoleLogs()

/** The page's CacheStorage with every name given a prefix of the test's own, so nothing else is touched */
function isolated(
  real: CacheStorage,
  prefix: string
): CacheStorage & { names(): Promise<string[]> } {
  const mine = async () => (await real.keys()).filter(name => name.startsWith(prefix))
  return {
    open: name => real.open(prefix + name),
    delete: name => real.delete(prefix + name),
    has: name => real.has(prefix + name),
    keys: async () => (await mine()).map(name => name.slice(prefix.length)),
    names: async () => (await mine()).map(name => name.slice(prefix.length)),
    async match(request, options) {
      for (const name of await mine()) {
        const found = await (await real.open(name)).match(request, options)
        if (found) return found
      }
      return undefined
    },
  } as CacheStorage & { names(): Promise<string[]> }
}

type Listener = (event: never) => void

/** A worker scope that keeps its listeners for the test to call */
function fakeScope() {
  const listeners: Record<string, Listener> = {}
  const log: string[] = []
  const scope = {
    registration: { active: null as unknown },
    location: { origin: 'https://app.test' },
    clients: {
      claim: async () => {
        log.push('claim')
      },
    },
    skipWaiting: async () => {
      log.push('skipWaiting')
    },
    addEventListener: (type: string, listener: Listener) => {
      listeners[type] = listener
    },
  } satisfies Record<string, unknown> as unknown as WorkerScope
  return { scope, listeners, log }
}

describe('the service worker', () => {
  let prefix: string
  let caches: ReturnType<typeof isolated>
  let scope: ReturnType<typeof fakeScope>
  let fetched: string[]
  let fetchImpl: (request: Request | string, init?: RequestInit) => Promise<Response>

  const config = (overrides: Partial<WorkerConfig> = {}): WorkerConfig => ({
    precache: [],
    cacheVersion: 'v1',
    deferred: {},
    releasedAt: '2026-10-01',
    ...overrides,
  })

  function start(overrides: Partial<WorkerConfig> = {}) {
    startServiceWorker(
      scope.scope,
      caches,
      (async (input: Request | string, init?: RequestInit) => {
        fetched.push(typeof input === 'string' ? input : new URL(input.url).pathname)
        return fetchImpl(input, init)
      }) as typeof fetch,
      config(overrides)
    )
  }

  beforeEach(async () => {
    prefix = `sw-test-${crypto.randomUUID()}-`
    caches = isolated(window.caches, prefix)
    scope = fakeScope()
    fetched = []
    fetchImpl = async () => new Response('from the network')
  })

  afterEach(async () => {
    for (const name of await caches.names()) await caches.delete(name)
    await deleteDatabase('auth')
  })

  /** Send the worker a fetch event; the response it gave, or null if it left the request alone */
  async function fetchEvent(
    url: string,
    init: RequestInit & { mode?: string } = {}
  ): Promise<Response | null> {
    const full = new URL(url, 'https://app.test').href
    const request =
      init.mode === 'navigate'
        ? ({ url: full, method: 'GET', mode: 'navigate', headers: new Headers() } as Request)
        : new Request(full, init)
    let given: Response | Promise<Response> | null = null
    const writes: Promise<unknown>[] = []
    scope.listeners.fetch({
      waitUntil: (promise: Promise<unknown>) => writes.push(promise),
      request,
      respondWith: (r: Response | Promise<Response>) => (given = r),
    } as never)
    const response = await given
    await Promise.all(writes)
    return response
  }

  const textOf = async (response: Response | null) => (await response?.text()) ?? null

  /** Wait for something that happens after the response, such as a cache write */
  const until = (condition: () => Promise<boolean>) =>
    waitUntil(condition, 'Timed out waiting', { interval: 10 })

  describe('installing and activating', () => {
    it('precaches its files, and takes over at once the first time', async () => {
      start({ precache: ['/package.json'] })
      let waited: Promise<unknown> = Promise.resolve()
      scope.listeners.install({ waitUntil: (p: Promise<unknown>) => (waited = p) } as never)
      await waited
      expect(await (await caches.open('cache-v1')).match('/package.json')).to.not.equal(undefined)
      expect(scope.log).to.deep.equal(['skipWaiting'])
    })

    it('has the browser keep the Worker’s requests from it, and installs where the browser will not', async () => {
      const asked: unknown[] = []
      for (const refuses of [false, true]) {
        start()
        const waited: Promise<unknown>[] = []
        scope.listeners.install({
          waitUntil: (p: Promise<unknown>) => waited.push(p),
          addRoutes: async (routes: unknown) => {
            asked.push(routes)
            if (refuses) throw new TypeError('No routes here')
          },
        } as never)
        await Promise.all(waited)
      }
      const routes = ['/api/*', '/oauth/*', '/session/*'].map(pathname => ({
        condition: { urlPattern: { pathname } },
        source: 'network',
      }))
      expect(asked).to.deep.equal([routes, routes])
    })

    it('fails the install when a file is the app shell, not the file (the host has not got it yet)', async () => {
      start({ precache: ['/assets/a.js', '/'] })
      fetchImpl = async request => {
        const path = new URL(
          typeof request === 'string' ? request : request.url,
          'https://app.test'
        ).pathname
        return path === '/' || path === '/assets/a.js'
          ? new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
          : new Response('')
      }
      let waited: Promise<unknown> = Promise.resolve()
      scope.listeners.install({ waitUntil: (p: Promise<unknown>) => (waited = p) } as never)
      let failure = ''
      await waited.catch(error => {
        failure = String(error)
      })
      expect(failure).to.contain('/assets/a.js')
      expect(await (await caches.open('cache-v1')).match('/assets/a.js')).to.equal(undefined)
    })

    it('keeps the app shell as the shell, and a script as a script', async () => {
      start({ precache: ['/assets/a.js', '/'] })
      fetchImpl = async request => {
        const path = new URL(
          typeof request === 'string' ? request : request.url,
          'https://app.test'
        ).pathname
        return path === '/'
          ? new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
          : new Response('1', { headers: { 'Content-Type': 'text/javascript' } })
      }
      let waited: Promise<unknown> = Promise.resolve()
      scope.listeners.install({ waitUntil: (p: Promise<unknown>) => (waited = p) } as never)
      await waited
      const cache = await caches.open('cache-v1')
      expect(await (await cache.match('/'))?.text()).to.equal('<!doctype html>')
      expect(await (await cache.match('/assets/a.js'))?.text()).to.equal('1')
    })

    it('waits for the page to ask when it replaces a worker that is active', async () => {
      scope.scope.registration.active = {}
      start()
      scope.listeners.install({ waitUntil: () => {} } as never)
      expect(scope.log).to.deep.equal([])
    })

    it('removes the caches of other versions when it activates, and keeps its own', async () => {
      for (const name of [
        'cache-v1',
        'cache-old',
        'padsets-cache-v1',
        'runtime-v1',
        SHARED_CACHE_NAME,
        'stray',
      ]) {
        await caches.open(name)
      }
      start()
      let waited: Promise<unknown> = Promise.resolve()
      scope.listeners.activate({ waitUntil: (p: Promise<unknown>) => (waited = p) } as never)
      await waited
      expect((await caches.names()).sort()).to.deep.equal(
        ['cache-v1', 'padsets-cache-v1', 'runtime-v1', SHARED_CACHE_NAME].sort()
      )
      expect(scope.log).to.deep.equal(['claim'])
    })
  })

  describe('messages', () => {
    /** Send a message with a port, and the reply on it (null if it never replies) */
    /**
     * Send a message, and the reply, or null if none comes. A reply that does come may wait on IndexedDB (the auth
     * blob), which takes more than a moment on a busy machine, so it is waited for; only a message that should have no
     * reply is given up on quickly (`expectNone`)
     */
    function send(
      message: unknown,
      withPort = true,
      expectNone = false
    ): Promise<Record<string, unknown> | null> {
      const channel = new MessageChannel()
      const reply = new Promise<Record<string, unknown> | null>(resolve => {
        channel.port1.onmessage = event => resolve(event.data)
        setTimeout(() => resolve(null), expectNone ? 150 : 3000)
      })
      scope.listeners.message({
        data: message,
        ports: withPort ? [channel.port2] : [],
        waitUntil: () => {},
      } as never)
      return reply
    }

    beforeEach(() => start())

    it('says which version it is', async () => {
      expect(await send({ type: 'GET_VERSION', messageId: 'm1' })).to.deep.equal({
        messageId: 'm1',
        success: true,
        version: 'v1',
        released: '2026-10-01',
      })
    })

    it('skips waiting when asked', async () => {
      await send({ type: 'SKIP_WAITING' }, true, true)
      expect(scope.log).to.deep.equal(['skipWaiting'])
    })

    describe('fetching the deferred files', () => {
      const hashes = { '/assets/verovio-a.js': 'aaa', '/help/one.png': 'bbb' }
      const files = Object.keys(hashes)
      const keyed = ['/assets/verovio-a.js?v=aaa', '/help/one.png?v=bbb']
      const deferredCache = () => caches.open('deferred-v1')
      const kept = async () =>
        (await (await deferredCache()).keys()).map(request => {
          const { pathname, search } = new URL(request.url)
          return pathname + search
        })
      beforeEach(() => {
        scope = fakeScope()
        start({ deferred: hashes })
        fetchImpl = async request =>
          new Response('file', {
            headers: {
              'Content-Type': String(typeof request === 'string' ? request : request).endsWith(
                '.png'
              )
                ? 'image/png'
                : 'text/javascript',
            },
          })
      })

      it('fetches and keeps them, and says how many it has', async () => {
        expect(await send({ type: 'PRECACHE_DEFERRED', messageId: 'p' })).to.deep.equal({
          messageId: 'p',
          success: true,
          done: 2,
          total: 2,
        })
        expect(await kept()).to.deep.equal(keyed)
      })

      it('fetches only what it does not have', async () => {
        await (await deferredCache()).put(keyed[0] as string, new Response('kept'))
        await send({ type: 'PRECACHE_DEFERRED' })
        expect(fetched).to.deep.equal(['/help/one.png'])
      })

      it('fetches each once when two pages ask at the same time', async () => {
        const answers = await Promise.all([
          send({ type: 'PRECACHE_DEFERRED' }),
          send({ type: 'PRECACHE_DEFERRED' }),
        ])
        for (const answer of answers) expect(answer).to.include({ done: 2, total: 2 })
        expect(fetched).to.deep.equal(files)
      })

      it('keeps nothing from an answer that is not the file, and says so', async () => {
        // (the host answers a path it has no file for with the app shell)
        fetchImpl = async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
        expect(await send({ type: 'PRECACHE_DEFERRED' })).to.include({ done: 0, total: 2 })
        fetchImpl = async () => new Response('gone', { status: 404 })
        expect(await send({ type: 'PRECACHE_DEFERRED' })).to.include({ done: 0, total: 2 })
        expect(await kept()).to.deep.equal([])
      })

      it('keeps a file the host gave no type for', async () => {
        fetchImpl = async () => new Response(new Uint8Array([1, 2, 3]))
        expect(await send({ type: 'PRECACHE_DEFERRED' })).to.include({ done: 2, total: 2 })
      })

      it('keeps what it got when the network fails part way, and tries the rest next time', async () => {
        const good = fetchImpl
        fetchImpl = async request => {
          if (String(typeof request === 'string' ? request : request.url).endsWith('.png')) {
            throw new TypeError('offline')
          }
          return good(request)
        }
        expect(await send({ type: 'PRECACHE_DEFERRED' })).to.include({ done: 1, total: 2 })
        fetchImpl = good
        expect(await send({ type: 'PRECACHE_DEFERRED' })).to.include({ done: 2, total: 2 })
        expect(await kept()).to.deep.equal(keyed)
      })

      it('stops when told to, which lets an update take over, and fetches the rest next time', async () => {
        await send({ type: 'STOP_DEFERRED' }, true, true)
        const good = fetchImpl
        const asked = new Promise<void>(resolve => {
          fetchImpl = (_request, init) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
              resolve()
            })
        })
        const answer = send({ type: 'PRECACHE_DEFERRED' })
        await asked
        await send({ type: 'STOP_DEFERRED' }, true, true)
        expect(await answer).to.include({ done: 0, total: 2 })
        expect(fetched).to.deep.equal([files[0]])
        fetchImpl = good
        expect(await send({ type: 'PRECACHE_DEFERRED' })).to.include({ done: 2, total: 2 })
      })

      it('serves a kept file without the network, and fetches and keeps one that is not there yet', async () => {
        await (await deferredCache()).put(keyed[0] as string, new Response('kept'))
        expect(await textOf(await fetchEvent(files[0] as string))).to.equal('kept')
        expect(fetched).to.deep.equal([])
        expect(await textOf(await fetchEvent('/help/one.png?t=1'))).to.equal('file')
        await until(async () => (await kept()).includes(keyed[1] as string))
      })

      it('keeps the cache when it activates, dropping the files that changed or went', async () => {
        const cache = await deferredCache()
        for (const key of [...keyed, '/help/one.png?v=old', '/assets/verovio-gone.js?v=zzz']) {
          await cache.put(key, new Response('x'))
        }
        let waited: Promise<unknown> = Promise.resolve()
        scope.listeners.activate({ waitUntil: (p: Promise<unknown>) => (waited = p) } as never)
        await waited
        expect(await caches.names()).to.deep.equal(['deferred-v1'])
        expect((await kept()).sort()).to.deep.equal(keyed)
      })
    })

    it('keeps, gives back and deletes the blob', async () => {
      expect(
        (await send({ type: 'STORE_BLOB', data: { blob: 'b', metadata: { id_token: 't' } } }))
          ?.success
      ).to.equal(true)
      const got = await send({ type: 'GET_BLOB' })
      expect((got?.data as AuthDB.StoredBlob | undefined)?.blob).to.equal('b')
      expect((await send({ type: 'DELETE_BLOB' }))?.success).to.equal(true)
      expect((await send({ type: 'GET_BLOB' }))?.data).to.equal(undefined)
    })

    it('answers a message that fails with its error', async () => {
      const noData = await send({ type: 'STORE_BLOB' })
      expect(noData?.success).to.equal(false)
    })

    it('answers nothing to a message without a port, or of a kind it does not know', async () => {
      expect(await send({ type: 'GET_VERSION' }, false, true)).to.equal(null)
      expect(await send({ type: 'NO_SUCH_THING', messageId: 'x' }, true, true)).to.equal(null)
      expect(await send(null, true, true)).to.equal(null)
    })
  })

  describe('requests', () => {
    it('leaves alone what is not the app: Google sign-in, other sites, the dev pages', async () => {
      start()
      for (const url of [
        'https://accounts.google.com/gsi/client',
        'https://elsewhere.test/x.js',
        '/dev',
        '/dev/page',
      ]) {
        expect(await fetchEvent(url), url).to.equal(null)
      }
      expect(fetched).to.deep.equal([])
    })

    it('redirects what is shared to the app to the import page, keeping it', async () => {
      start()
      const form = new FormData()
      form.append('files', new File(['{title: Shared}'], 'shared.cho', { type: 'text/plain' }))
      form.append('text', 'some words')
      const response = await fetchEvent('/share-target', { method: 'POST', body: form })
      const done = await response
      expect(done?.status).to.equal(303)
      expect(done?.headers.get('Location')).to.equal('https://app.test/import-song')
      const shared = await takeShared(caches)
      expect(shared?.text).to.equal('some words')
      expect(shared?.files.map(file => file.name)).to.deep.equal(['shared.cho'])
    })

    it('still redirects when what was shared cannot be read, or when it is only a visit', async () => {
      start()
      const broken = await await fetchEvent('/share-target', { method: 'POST', body: 'not a form' })
      expect(broken?.status).to.equal(303)
      const visit = await await fetchEvent('/share-target')
      expect(visit?.status).to.equal(303)
      expect(await takeShared(caches)).to.equal(null)
    })

    it('leaves the Worker’s requests to the browser, so that a sync does not hold up an update', async () => {
      start()
      for (const url of ['/api/songs', '/oauth/callback', '/session/refresh']) {
        expect(await fetchEvent(url)).to.equal(null)
      }
      expect(fetched).to.deep.equal([])
    })

    it('serves the precached files from the cache, or the network when one is missing', async () => {
      start({ precache: ['/assets/app.js', '/assets/other.js', '/'] })
      await (await caches.open('cache-v1')).put('/assets/app.js', new Response('cached app'))
      expect(await textOf(await fetchEvent('/assets/app.js'))).to.equal('cached app')
      expect(fetched).to.deep.equal([])
      expect(await textOf(await fetchEvent('/assets/other.js'))).to.equal('from the network')
    })

    it('does not serve the app shell kept as a script, and asks the network instead', async () => {
      start({ precache: ['/assets/app.js'] })
      await (await caches.open('cache-v1')).put(
        '/assets/app.js',
        new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
      )
      expect(await textOf(await fetchEvent('/assets/app.js'))).to.equal('from the network')
    })

    describe('scripts and styles (network first)', () => {
      it('does not keep the app shell it is given for a script', async () => {
        start()
        fetchImpl = async () =>
          new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
        await fetchEvent('/js/a.js')
        await nothingFor(30)
        expect((await (await caches.open('cache-v1')).keys()).length).to.equal(0)
      })

      it('serves them from the network and keeps a copy', async () => {
        start()
        expect(await textOf(await fetchEvent('/js/a.js'))).to.equal('from the network')
        await until(async () => (await (await caches.open('cache-v1')).keys()).length === 1)
      })

      it('does not keep a failure', async () => {
        start()
        fetchImpl = async () => new Response('nope', { status: 500 })
        expect((await fetchEvent('/css/a.css'))?.status).to.equal(500)
        await nothingFor(30)
        expect((await (await caches.open('cache-v1')).keys()).length).to.equal(0)
      })

      it('serves the copy it has when the network is down, or fails if it has none', async () => {
        start()
        await (await caches.open('cache-v1')).put(
          new Request('https://app.test/js/a.js'),
          new Response('old copy')
        )
        fetchImpl = async () => {
          throw new TypeError('offline')
        }
        expect(await textOf(await fetchEvent('/js/a.js'))).to.equal('old copy')
        expect((await fetchEvent('/js/missing.js'))?.type).to.equal('error')
      })
    })

    it('does not keep the app shell it is given for a picture', async () => {
      start()
      fetchImpl = async () =>
        new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
      await fetchEvent('/icons/gone.png')
      await nothingFor(30)
      expect((await (await caches.open('runtime-v1')).keys()).length).to.equal(0)
    })

    it('passes html files through', async () => {
      start()
      expect(await textOf(await fetchEvent('/page.html'))).to.equal('from the network')
    })

    describe('pages', () => {
      it('serves the app shell for every page, and keeps it when there is no precache', async () => {
        start()
        fetchImpl = async () => new Response('the shell')
        expect(await textOf(await fetchEvent('/setlist/1', { mode: 'navigate' }))).to.equal(
          'the shell'
        )
        expect(fetched).to.deep.equal(['/'])
        await until(async () => (await (await caches.open('cache-v1')).match('/')) !== undefined)
      })

      it('also serves it to a request that accepts html', async () => {
        start()
        const response = await fetchEvent('/somewhere', { headers: { Accept: 'text/html,*/*' } })
        expect(await textOf(response)).to.equal('from the network')
        expect(fetched).to.deep.equal(['/'])
      })

      it('does not replace the cached shell of a precached version', async () => {
        start({ precache: ['/'] })
        fetchImpl = async () => new Response('the shell')
        await textOf(await fetchEvent('/', { mode: 'navigate' }))
        await nothingFor(30)
        expect((await (await caches.open('cache-v1')).keys()).length).to.equal(0)
      })

      it('serves the cached shell of a precached version without waiting for the network', async () => {
        start({ precache: ['/'] })
        await (await caches.open('cache-v1')).put('/', new Response('cached shell'))
        fetchImpl = () => new Promise<Response>(() => {})
        expect(await textOf(await fetchEvent('/x', { mode: 'navigate' }))).to.equal('cached shell')
        expect(fetched).to.deep.equal([])
      })

      it('gives a failed shell as it is, without keeping it', async () => {
        start()
        fetchImpl = async () => new Response('bad', { status: 502 })
        expect((await fetchEvent('/x', { mode: 'navigate' }))?.status).to.equal(502)
        await nothingFor(30)
        expect((await (await caches.open('cache-v1')).keys()).length).to.equal(0)
      })

      it('serves the cached shell offline, or says it is offline', async () => {
        start()
        fetchImpl = async () => {
          throw new TypeError('offline')
        }
        const offline = await fetchEvent('/x', { mode: 'navigate' })
        expect(offline?.status).to.equal(503)
        expect(await offline?.text()).to.equal('Offline')
        await (await caches.open('cache-v1')).put('/', new Response('cached shell'))
        expect(await textOf(await fetchEvent('/x', { mode: 'navigate' }))).to.equal('cached shell')
      })
    })

    describe('pad sets', () => {
      it('serves a kept asset, or says it is not available offline', async () => {
        start()
        await (await caches.open('padsets-cache-v1')).put(
          new Request('https://app.test/pad-sets/a/1.mp3'),
          new Response('asset')
        )
        expect(await textOf(await fetchEvent('/pad-sets/a/1.mp3'))).to.equal('asset')
        const missing = await fetchEvent('/pad-sets/a/2.mp3')
        expect(missing?.status).to.equal(404)
        expect(await missing?.text()).to.equal('Pad set asset not available offline')
      })
    })

    describe('images and fonts (network first)', () => {
      it('serves them from the network and keeps a copy without the query', async () => {
        start()
        expect(await textOf(await fetchEvent('/icons/a.png?t=1'))).to.equal('from the network')
        await until(
          async () =>
            (await (await caches.open('runtime-v1')).match('https://app.test/icons/a.png')) !==
            undefined
        )
      })

      it('does not keep a failure', async () => {
        start()
        fetchImpl = async () => new Response('', { status: 500 })
        await fetchEvent('/icons/b.svg')
        await nothingFor(30)
        expect((await (await caches.open('runtime-v1')).keys()).length).to.equal(0)
      })

      it('serves the kept copy offline, whatever the query, or a 404', async () => {
        start()
        await (await caches.open('runtime-v1')).put(
          new Request('https://app.test/icons/c.png'),
          new Response('kept')
        )
        fetchImpl = async () => {
          throw new TypeError('offline')
        }
        expect(await textOf(await fetchEvent('/icons/c.png?t=2'))).to.equal('kept')
        expect((await fetchEvent('/icons/none.png'))?.status).to.equal(404)
      })
    })

    describe('the manifest', () => {
      it('comes from the network, or the cache offline, or a 404', async () => {
        start()
        expect(await textOf(await fetchEvent('/manifest.webmanifest'))).to.equal('from the network')
        fetchImpl = async () => {
          throw new TypeError('offline')
        }
        expect((await fetchEvent('/manifest.webmanifest'))?.status).to.equal(404)
        await (await caches.open('cache-v1')).put(
          new Request('https://app.test/manifest.webmanifest'),
          new Response('{}')
        )
        expect(await textOf(await fetchEvent('/manifest.webmanifest'))).to.equal('{}')
      })
    })

    it('fetches anything else from the network', async () => {
      start()
      expect(await textOf(await fetchEvent('/data.bin'))).to.equal('from the network')
    })
  })
})
