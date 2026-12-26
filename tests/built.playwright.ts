// The production build (npm run build, served by vite preview): what the dev server can't show.

import { readdirSync, readFileSync } from 'node:fs'
import { redact } from '../worker/src/telemetry.ts'
import { makeSong } from './builders.ts'
import { expect, openApp, test, waitForServiceWorker } from './fixtures.ts'
import { openHeldImport } from './held-import.ts'
import { email } from './make-email.ts'
import { must } from './must.ts'
import { sampleRecord } from './score-sample.ts'

// Every view the router has, by the URL that shows it
const VIEWS = [
  ['/songs', 'library-view'],
  ['/account', 'account-view'],
  ['/preferences', 'preferences-view'],
  ['/import-song', 'import-song-view'],
  ['/import-setlist', 'import-setlist-view'],
  ['/about', 'about-view'],
  ['/device', 'device-view'],
  ['/contact', 'contact-view'],
  ['/speed-test', 'speed-test-view'],
  ['/downloads-test', 'downloads-test-view'],
  ['/sign-in', 'sign-in-view'],
  ['/account/space/none', 'space-view'],
  ['/media', 'media-view'],
  ['/no/such/page', 'not-found-view'],
]

/** How long a lead sheet may take to be engraved: Verovio (WebAssembly) starts and works on the page's own CPU, which a busy machine gives little of */
const ENGRAVE_MS = 20_000

test('the service worker is a classic script, which older browsers can run', async ({ page }) => {
  const source = await (await page.request.get('/service-worker.js')).text()
  expect(source).not.toMatch(/^\s*(import|export)\s/m)
  await page.goto('/')
  const type = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    return registration.active?.scriptURL
  })
  expect(type).toMatch(/\/service-worker\.js$/)
})

test('after one visit, every view opens with no network', async ({ page, context }) => {
  // A single 30s timeout expired on Windows Edge. Bound the first visit and
  // each offline route separately so a timeout identifies the slow step.
  test.setTimeout(60_000)
  await test.step(
    'Install from the home page alone',
    async () => {
      await page.goto('/')
      await waitForServiceWorker(page)
    },
    { timeout: 30_000 }
  )

  const { client } = await (await page.request.get('/version.json')).json()
  expect(client.version).toMatch(/^\d{4}\.\d{2}\.\d{2}\.\d+$/)
  await context.setOffline(true)
  try {
    for (const [path, view] of VIEWS) {
      await test.step(
        `Open ${path} offline`,
        async () => {
          await page.goto(path)
          await expect(page.locator(view), path).toBeVisible()
          if (path === '/device') {
            await expect(page.locator('#app-version')).toContainText(client.version)
            await page.getByText('Technical details', { exact: true }).click()
            await expect(page.getByText('Build ' + client.buildId.slice(0, 12))).toBeVisible()
          }
        },
        { timeout: 10_000 }
      )
    }
  } finally {
    await context.setOffline(false)
  }
})

test('an update takes over at once while the app is syncing', async ({ page, context }) => {
  await page.goto('/')
  await waitForServiceWorker(page)
  // The same worker under another address is a new version to the browser: it installs, and waits
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/service-worker.js?next')
  })
  const header = page.locator('app-header').first()
  await expect(header.locator('.update-dot')).toBeVisible({ timeout: 20_000 })
  // Requests one after another that each take a while, as a sync makes
  await context.route('**/api/compatibility?slow', async route => {
    await new Promise(resolve => setTimeout(resolve, 700))
    await route.fulfill({ json: {} }).catch(() => {})
  })
  await page.evaluate(() => {
    const ask = async (): Promise<void> => {
      await fetch('/api/compatibility?slow').catch(() => {})
      return ask()
    }
    void ask()
    setTimeout(ask, 350)
  })
  await header.getByRole('button', { name: /Navigation menu/ }).click()
  const reloaded = page.waitForEvent('load')
  await page
    .locator('nav-menu')
    .getByRole('button', { name: /Update ready/ })
    .click()
  await reloaded
  const running = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)
  expect(running).toMatch(/\?next$/)
})

test('the files it caches are the files the build made', { tag: '@logic' }, async ({ page }) => {
  await page.goto('/')
  await waitForServiceWorker(page)
  const { cached, shell } = await page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => /^cache-[0-9a-f]{12}$/.test(name))
    const cache = await caches.open(names[0])
    const keys = await cache.keys()
    return {
      cached: keys.map(request => new URL(request.url).pathname),
      shell: !!(await cache.match('/')),
    }
  })
  expect(shell).toBe(true)
  expect(cached).toContain('/manifest.webmanifest')
  // The lazily loaded views and their code
  expect(cached.filter(path => /\/assets\/.*-view-.*\.js$/.test(path)).length).toBeGreaterThan(5)
  expect(cached).not.toContain('/service-worker.js')
  // (the repair page is for when what the worker kept is wrong: it is always the network's)
  expect(cached).not.toContain('/repair.html')
  expect(cached).not.toContain('/repair.js')
  // The heavy files (the PDF reader, Verovio, the Help pictures) are not part of the first
  // visit's download: the page asks for them once it is idle (the test below)
  expect(cached.filter(path => /pdfjs|verovio/.test(path))).toEqual([])
  expect(cached.filter(path => path.startsWith('/help/'))).toEqual([])
})

test('the heavy files are fetched after the page has loaded, and work with no network', async ({
  page,
  context,
}) => {
  // (the files are fetched in the background and work with no network: more than the default time when the machine is busy)
  test.setTimeout(90_000)
  await page.goto('/')
  await waitForServiceWorker(page)
  const expected = readdirSync('dist/client/assets').filter(name => /^verovio-/.test(name)).length
  expect(expected).toBeGreaterThan(1)
  // (the app does not read PDFs: the Worker does, so pdf.js is not in the build)
  expect(readdirSync('dist/client/assets').filter(name => /pdfjs/.test(name))).toEqual([])
  // (the page asks once it is idle; asking again is what a later load does, and costs nothing)
  const progress = await page.evaluate(async () => {
    const { controller } = navigator.serviceWorker
    return new Promise<{ done: number; total: number }>(resolve => {
      const channel = new MessageChannel()
      channel.port1.onmessage = event => resolve(event.data)
      controller?.postMessage({ type: 'PRECACHE_DEFERRED', messageId: 'test' }, [channel.port2])
    })
  })
  expect(progress.done).toBe(progress.total)
  expect(progress.total).toBeGreaterThan(expected)

  const kept = await page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => name === 'deferred-v1')
    const cache = await caches.open(names[0])
    return (await cache.keys()).map(request => new URL(request.url).pathname)
  })
  expect(kept.filter(path => /verovio-/.test(path)).length).toBeGreaterThan(0)
  expect(kept.filter(path => path.startsWith('/help/')).length).toBeGreaterThan(0)

  // A kept file is served from the cache, and a Help picture opens offline
  await context.setOffline(true)
  try {
    for (const path of kept) {
      const status = await page.evaluate(async url => (await fetch(url)).status, path)
      expect(status, path).toBe(200)
    }
  } finally {
    await context.setOffline(false)
  }
})

test('the privacy, terms, licences and Google account pages are styled under the page security policy', async ({
  page,
}) => {
  // (an inline <style> is refused by style-src 'self', which left them bare)
  const refused: string[] = []
  page.on('console', message => {
    if (/Refused to/.test(message.text())) refused.push(message.text())
  })
  for (const path of [
    '/privacy.html',
    '/terms.html',
    '/licences.html',
    '/ios-debugging.html',
    '/repair.html',
  ]) {
    await page.goto(path)
    await expect(page.locator('.doc h1'), path).toBeVisible()
    // The app's own theme reached it: the header's colour, not the browser's default (transparent)
    await expect(page.locator('.doc-header'), path).not.toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    )
  }
  expect(refused).toEqual([])
})

test('the security headers are on the page, its deep links and the service worker', {
  tag: '@logic',
}, async ({ request }) => {
  for (const path of ['/', '/songs', '/service-worker.js', '/boot.js', '/floor.js']) {
    const headers = (await request.get(path)).headers()
    expect(headers['content-security-policy'], path).toContain("default-src 'self'")
    expect(headers['x-content-type-options'], path).toBe('nosniff')
  }
})

/** Collect the Content-Security-Policy violations the page reports (the browser also reports them while enforcing) */
async function collectViolations(page) {
  const violations: string[] = []
  await page.exposeFunction('reportViolation', (text: string) => violations.push(text))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', event => {
      // @ts-expect-error: the function exposed by the test
      window.reportViolation(
        `${event.violatedDirective} blocked ${event.blockedURI} at ${event.sourceFile}:${event.lineNumber}`
      )
    })
  })
  return violations
}

test('the page has something to paint before any script runs', { tag: '@logic' }, async ({
  request,
}) => {
  const html = await (await request.get('/')).text()
  expect(html).toContain('class="boot-shell"')
})

test('the first visit is controlled by the service worker without a reload, where it can be', async ({
  page,
}) => {
  let loads = 0
  page.on('load', () => loads++)
  await page.goto('/')
  await waitForServiceWorker(page)
  // A reload would come after the worker is active: give it time to happen
  await page.waitForTimeout(500)
  expect(loads).toBe(1)
})

test('hashed files can be cached for good, the page and the worker are revalidated', {
  tag: '@logic',
}, async ({ request }) => {
  const html = await (await request.get('/')).text()
  const asset = must(html.match(/\/assets\/index-[\w-]+\.js/))[0]
  expect((await request.get(asset)).headers()['cache-control']).toContain('immutable')
  expect((await request.get('/service-worker.js')).headers()['cache-control']).not.toContain(
    'immutable'
  )
})

test('a built file that is not there is a 404 that is never kept, not the app shell', {
  tag: '@logic',
}, async ({ request }) => {
  // The host answers a path it has no file for with the app shell, and the headers for /assets/ made that
  // "immutable": a browser that asked for a file before a deploy had it kept the shell as the script
  for (const path of ['/assets/gone-abc123.js', '/assets/gone-abc123.css']) {
    const response = await request.get(path, {
      headers: { 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'script' },
    })
    expect(response.status(), path).toBe(404)
    expect(response.headers()['cache-control'], path).toBe('no-store')
    expect(response.headers()['content-type'], path).not.toContain('html')
  }
  // (and the deep link of a page is still the app)
  const page = await request.get('/setlist/abc', { headers: { 'Sec-Fetch-Mode': 'navigate' } })
  expect(page.status()).toBe(200)
  expect(page.headers()['content-type']).toContain('html')
})

// ---- The app that does not start, and the repair page (docs/RECOVERY.md) ----

/** What the app keeps for the person, so a test can see a repair leave it alone */
async function keepSomething(page: import('@playwright/test').Page) {
  await page.evaluate(async () => {
    localStorage.setItem('repair-test-setting', 'mine')
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('repair-test-db', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('kept')
      open.onsuccess = () => {
        const tx = open.result.transaction('kept', 'readwrite')
        tx.objectStore('kept').put('mine', 'song')
        tx.oncomplete = () => {
          open.result.close()
          resolve()
        }
      }
      open.onerror = () => reject(open.error)
    })
    await (await caches.open('padsets-cache-v1')).put('/pad-sets/x', new Response('a pad'))
  })
}

type Reported = { name: string; attributes: Record<string, unknown> }

/**
 * The reports the page sends to the Worker's telemetry route with `sendBeacon`, as the Worker keeps them
 * (`redact`). Taken in the page, as the body of a beacon's request cannot always be read, and it holds across the
 * repair page loading itself again (the function is the test's, and stays). Call it before the first page.
 */
async function captureReports(page: import('@playwright/test').Page): Promise<Reported[]> {
  const reports: Reported[] = []
  await page.exposeFunction('chordlessTestReport', (text: string) => {
    const kept = must(redact(JSON.parse(text))) as {
      resourceSpans: {
        scopeSpans: {
          spans: { name: string; attributes: { key: string; value: Record<string, unknown> }[] }[]
        }[]
      }[]
    }
    const span = kept.resourceSpans[0].scopeSpans[0].spans[0]
    reports.push({
      name: span.name,
      attributes: Object.fromEntries(
        span.attributes.map(each => [each.key, Object.values(each.value)[0]])
      ),
    })
  })
  await page.addInitScript(() => {
    const send = navigator.sendBeacon.bind(navigator)
    navigator.sendBeacon = (url, data) => {
      if (String(url).endsWith('/api/otlp/v1/traces') && data instanceof Blob) {
        void data
          .text()
          .then(text =>
            (window as never as Record<string, (text: string) => void>).chordlessTestReport(text)
          )
      }
      return send(url, data)
    }
  })
  return reports
}

const isReport = (request: import('@playwright/test').Request) =>
  request.method() === 'POST' && request.url().endsWith('/api/otlp/v1/traces')

test('the repair page fetches the app again and keeps what the person has', async ({ page }) => {
  const reports = await captureReports(page)
  await openApp(page)
  await keepSomething(page)

  await page.goto('/repair.html')
  await page.click('#repair-start')
  await expect(page.locator('#repair-result')).not.toHaveText('', { timeout: 30_000 })
  // How it went is reported (the Worker keeps all of it)
  await expect
    .poll(() => reports.find(each => each.name === 'chordless.repair.finished')?.attributes)
    .toMatchObject({ 'chordless.repair.outcome': 'repaired', 'chordless.repair.problems': 0 })
  // (every file the worker precaches was the file: the list it reads is the worker's own)
  await expect(page.locator('#repair-problems')).toHaveText('')
  await expect(page.locator('#repair-result')).toContainText('Repaired')
  for (const name of ['network', 'worker', 'caches', 'files']) {
    await expect(page.locator(`[data-step="${name}"]`), name).toHaveAttribute('data-state', 'done')
  }

  const after = await page.evaluate(async () => ({
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    caches: await caches.keys(),
    setting: localStorage.getItem('repair-test-setting'),
    song: await new Promise(resolve => {
      const open = indexedDB.open('repair-test-db')
      open.onsuccess = () => {
        const get = open.result.transaction('kept').objectStore('kept').get('song')
        get.onsuccess = () => resolve(get.result)
      }
    }),
  }))
  expect(after.workers).toBe(0)
  expect(after.caches.filter(name => /^cache-/.test(name))).toEqual([])
  expect(after.caches).toContain('padsets-cache-v1')
  expect(after.setting).toBe('mine')
  expect(after.song).toBe('mine')

  // and the app starts again from it
  await page.goto('/')
  await expect(page.locator('home-view')).toBeVisible()
})

test('the repair page changes nothing when there is no connection', async ({ page, context }) => {
  await openApp(page)
  await page.goto('/repair.html')
  await context.setOffline(true)
  try {
    await page.click('#repair-start')
    await expect(page.locator('[data-step="network"]')).toHaveAttribute('data-state', 'failed')
    await expect(page.locator('#repair-result')).toContainText('nothing was changed')
  } finally {
    await context.setOffline(false)
  }
  const kept = await page.evaluate(async () => ({
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    caches: (await caches.keys()).filter(name => /^cache-/.test(name)).length,
  }))
  expect(kept.workers).toBe(1)
  expect(kept.caches).toBe(1)
})

test('the This device page offers the repair page', async ({ page }) => {
  await page.goto('/device')
  await expect(page.locator('#repair-link')).toHaveAttribute('href', '/repair.html')
})

/** A visit with no service worker, whose first script of the app is whatever `answer` says */
async function visitWithBrokenEntry(
  browser: import('@playwright/test').Browser,
  baseURL: string,
  answer: (count: number) => 'html' | 'slow' | 'real',
  before?: () => void
) {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' })
  const page = await context.newPage()
  if (before) await page.addInitScript(before)
  let count = 0
  await context.route('**/assets/index-*.js', async route => {
    const what = answer(count++)
    if (what === 'html') {
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' })
    } else {
      if (what === 'slow') await new Promise(resolve => setTimeout(resolve, 3000))
      await route.continue()
    }
  })
  return { context, page }
}

test('an app whose script did not load is repaired by itself, once, and starts', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await visitWithBrokenEntry(browser, baseURL as string, n =>
    n === 0 ? 'html' : 'real'
  )
  await page.goto('/')
  await page.waitForURL('**/repair.html?auto=1', { timeout: 15_000 })
  // (it goes back by itself, and the app starts)
  await page.waitForFunction(() => window.chordlessBooted === true, undefined, {
    timeout: 45_000,
  })
  expect(new URL(page.url()).pathname).toBe('/')
  await expect(page.locator('#boot-failed')).toBeHidden()
  await context.close()
})

test('an app that still does not start says so and offers the repair, and is not sent again', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await visitWithBrokenEntry(
    browser,
    baseURL as string,
    () => 'html',
    // (the repair was done: as the repair page leaves it)
    () => sessionStorage.setItem('chordless-auto-repair', '1')
  )
  const reports = await captureReports(page)
  await page.goto('/')
  await expect(page.locator('#boot-failed')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('#boot-failed a')).toHaveAttribute('href', '/repair.html')
  expect(new URL(page.url()).pathname).toBe('/')
  // It is said that it happened, and what did not load (the Worker keeps all of it)
  await expect.poll(() => reports.length).toBe(1)
  expect(reports[0].name).toBe('chordless.boot.failed')
  expect(reports[0].attributes).toMatchObject({
    'chordless.boot.reason': 'script-error',
    'chordless.boot.repair': 'already-done',
    'chordless.boot.online': true,
  })
  expect(reports[0].attributes['chordless.boot.failed_path']).toMatch(
    /^\/assets\/index-[\w-]+\.js$/
  )
  await context.close()
})

test('an app that did not start says nothing when reports are turned off', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await visitWithBrokenEntry(
    browser,
    baseURL as string,
    () => 'html',
    () => {
      sessionStorage.setItem('chordless-auto-repair', '1')
      localStorage.setItem('telemetry', 'false')
    }
  )
  const reports: string[] = []
  page.on('request', request => {
    if (isReport(request)) reports.push(request.url())
  })
  await page.goto('/')
  await expect(page.locator('#boot-failed')).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(1000)
  expect(reports).toEqual([])
  await context.close()
})

test('an app that is only slow to start is not sent anywhere, and the message goes when it starts', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await visitWithBrokenEntry(
    browser,
    baseURL as string,
    () => 'slow',
    () => {
      ;(window as unknown as { chordlessBootWaitMs: number }).chordlessBootWaitMs = 500
    }
  )
  await page.goto('/')
  await expect(page.locator('#boot-failed')).toBeVisible({ timeout: 5000 })
  expect(new URL(page.url()).pathname).toBe('/')
  await page.waitForFunction(() => window.chordlessBooted === true, undefined, {
    timeout: 30_000,
  })
  await expect(page.locator('#boot-failed')).toBeHidden({ timeout: 5000 })
  await context.close()
})

test('robots.txt is a text file, not the app shell', { tag: '@logic' }, async ({ request }) => {
  const response = await request.get('/robots.txt')
  expect(response.headers()['content-type']).toContain('text/plain')
  expect(await response.text()).toContain('Disallow: /')
})

test('every view runs with no Content-Security-Policy violations', async ({ page }) => {
  const violations = await collectViolations(page)
  await openApp(page)
  for (const [path, view] of VIEWS) {
    await page.goto(path)
    await expect(page.locator(view), path).toBeVisible()
  }
  expect(violations).toEqual([])
})

test('the melody sheet is engraved under the page policy, by a worker with a policy of its own', async ({
  page,
  request,
}) => {
  const violations = await collectViolations(page)
  await openApp(page)
  // (the built app has no module paths to import, so the records go straight into its database)
  const chordpro = {
    id: 'chordpro-built-melody',
    content: '{title: Built Melody Song}\n{key: G}\n\n[G]Amazing [C]grace',
    contentHash: 'built',
    lastModified: Date.now(),
  }
  const song = makeSong({
    uuid: 'built-melody-song',
    id: 'title-built-melody-song',
    title: 'Built Melody Song',
    titleNormalized: 'builtmelodysong',
    chordproFileId: chordpro.id,
  })
  const melody = sampleRecord(song.uuid, 'G')
  await page.evaluate(
    async ({ chordpro, song, melody }) => {
      // (the Personal library, once the start has moved the device onto libraries, else the space's own database: whichever the
      // app has made, which it has not at once, and a database opened before it is made is made empty)
      // (the first space of the device's own: its metadata is in the 'spaces' database, once the app has made it)
      const firstSpace = () =>
        new Promise<string>(resolve => {
          const open = indexedDB.open('spaces')
          open.onsuccess = () => {
            const all = open.result.transaction('spaces').objectStore('spaces').getAll()
            all.onsuccess = () => {
              open.result.close()
              resolve(all.result.find(each => !each.team)?.id ?? '')
            }
          }
        })
      let space = ''
      for (let tries = 0; tries < 100 && !space; tries++) {
        const names = (await indexedDB.databases()).map(each => each.name)
        const own = names.includes('spaces') ? await firstSpace() : ''
        space = names.includes('personal') ? 'personal' : names.includes(own) ? own : ''
        if (!space) await new Promise(resolve => setTimeout(resolve, 100))
      }
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(space)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const tx = db.transaction(['chordpro', 'songs', 'scores'], 'readwrite')
      tx.objectStore('chordpro').put(chordpro)
      tx.objectStore('songs').put(song)
      tx.objectStore('scores').put(melody)
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { chordpro, song, melody }
  )

  await page.goto(`/songs/${song.uuid}?melody`)
  // (Verovio is WebAssembly, which the page's own policy does not allow: the worker has its own)
  await expect(page.locator('score-view .notehead')).toHaveCount(3, { timeout: ENGRAVE_MS })
  expect(violations).toEqual([])

  // The page's policy has no wasm-unsafe-eval; the worker's files have only the tight one
  const page_ = (await request.get('/')).headers()['content-security-policy']
  expect(page_).not.toContain('wasm-unsafe-eval')
  const worker = readdirSync('dist/client/assets').find(name => /^verovio-worker-/.test(name))
  expect(worker).toBeDefined()
  const policy = (await request.get(`/assets/${worker}`)).headers()['content-security-policy']
  expect(policy).toBe("default-src 'none'; script-src 'self' 'wasm-unsafe-eval'")
})

test('the real app is named Chordless, not the dev name', { tag: '@logic' }, async ({
  request,
}) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest.name).toBe('Chordless')
  expect(manifest.short_name).toBe('Chordless')
  expect(manifest.theme_color).toBe('#2c3e50')
})

test('opening a setlist waiting from an email works under the Content-Security-Policy', async ({
  page,
}) => {
  const violations = await collectViolations(page)
  await openApp(page)
  await openHeldImport(
    page,
    email(
      'Sunday 25th October',
      ['1. Made Up Song in D'],
      [
        {
          name: 'Made Up Song-chords-D.pdf',
          lines: ['Made Up Song', 'Key - D | Tempo - 90', 'CCLI Song # 1234567'],
        },
      ]
    )
  )
  // The CCLI number in the email makes the link to SongSelect the song's own page, not a search
  await expect(page.getByRole('link', { name: 'Open it on SongSelect' })).toHaveAttribute(
    'href',
    'https://songselect.ccli.com/songs/1234567'
  )
  expect(violations).toEqual([])
})

test('the build is for the production Google project, and carries nothing of the development one', {
  tag: '@logic',
}, () => {
  const ids = (file: string) =>
    Object.fromEntries(
      readFileSync(file, 'utf8')
        .split('\n')
        .filter(line => /^VITE_/.test(line))
        .map(line => line.split(/=(.*)/s).slice(0, 2))
    ) as Record<string, string>
  const prod = ids('.env.production')
  const dev = ids('.env.development')
  const built = readdirSync('dist/client/assets', { recursive: true })
    .filter(file => String(file).endsWith('.js'))
    .map(file => readFileSync(`dist/client/assets/${file}`, 'utf8'))
    .join('\n')
  expect(built).toContain(prod.VITE_GOOGLE_CLIENT_ID)
  expect(built).not.toContain(dev.VITE_GOOGLE_CLIENT_ID)
})

test('a browser without scrollend can open the app', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'onscrollend', { value: undefined, configurable: true })
    delete (window as unknown as Record<string, unknown>).onscrollend
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('#view-outlet .boot-shell')).toHaveCount(0)
})

test.describe('below the browser floor', () => {
  // A browser without structuredClone is below the feature check. The page stops
  // loading (window.stop()), so it never reaches `load`
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'structuredClone', { value: undefined, configurable: true })
    })
  })

  test('says to update the device, and does not load the app', async ({ page }) => {
    await page.goto('/', { waitUntil: 'commit' })
    await expect(page.getByRole('alert')).toContainText('update your device')
    await expect(page.locator('app-header, nav-menu:not(:empty)')).toHaveCount(0)
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
  })

  test('"Try it anyway" opens the app, and is remembered', async ({ page }) => {
    await page.goto('/', { waitUntil: 'commit' })
    await page.getByRole('button', { name: 'Try it anyway' }).click()
    await expect(page.locator('#view-outlet .boot-shell')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
