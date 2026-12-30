// The This device page: the version and updates, offline use, installing, and the device's storage
import { expect, openApp, test } from './fixtures.ts'

/** A registration the app can be told about an update through, and a storage that can be asked */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const registration = new EventTarget() as EventTarget & Record<string, unknown>
    registration.waiting = null
    registration.installing = null
    const calls = { updates: 0, persist: 0 }
    registration.update = async () => {
      calls.updates++
    }
    const worker = new EventTarget() as EventTarget & { state: string }
    worker.state = 'installing'
    ;(window as unknown as { fake: object }).fake = {
      registration,
      worker,
      calls,
      persisted: false,
      // Whether the browser grants a request to keep the data: not at first, as Chrome for an app
      // that is not installed (the app asks for itself whenever it opens a database)
      grants: false,
    }
    ServiceWorkerContainer.prototype.getRegistration = async () =>
      registration as unknown as ServiceWorkerRegistration

    const state = (
      window as unknown as { fake: { persisted: boolean; grants: boolean; calls: typeof calls } }
    ).fake
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: async () => state.persisted,
        persist: async () => {
          state.calls.persist++
          if (state.grants) state.persisted = true
          return state.persisted
        },
        estimate: async () => ({ usage: 3_200_000, quota: 24_000_000_000 }),
      },
    })
  })
})

test('the This device page has a row for each thing it says of the app, and the version that is running', async ({
  page,
}) => {
  await openApp(page, '/device')
  const about = page.locator('device-status')
  for (const heading of [
    'Version',
    'Background sync',
    'Offline',
    'Install',
    'Storage on this device',
  ]) {
    await expect(about.getByRole('heading', { name: heading })).toBeVisible()
  }
  await expect(about.locator('#app-version')).toContainText(/Version [0-9a-z]+/)
  await expect(about.locator('#app-version')).not.toContainText('unknown')
  // And when its files last changed (the date of the last commit to the app)
  await expect(about.locator('#app-version')).toContainText(/released \d{1,2} \w+ \d{4}/)
})

test('the release and its technical details fit a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.route('**/device', async route => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        '</head>',
        `<meta name="chordless-release" content="2026.12.23.3 ${'a'.repeat(64)}"></head>`
      ),
    })
  })
  await openApp(page, '/device')
  const about = page.locator('device-status')
  await expect(about.locator('#app-version')).toContainText('Version 2026.12.23.3')
  await about.getByText('Technical details').click()
  await expect(about.getByText('Build aaaaaaaaaaaa')).toBeVisible()
  await expect(about.getByText(/Local schema \d+ · API v\d+/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('checking for updates, and an update that arrives', async ({ page }) => {
  await openApp(page, '/device')
  const about = page.locator('device-status')
  const status = about.locator('#update-status')
  await expect(status).toHaveAttribute('data-state', 'current')

  await about.getByRole('button', { name: 'Check for updates' }).click()
  await expect(status).toContainText('Checked just now')
  expect(
    await page.evaluate(
      () => (window as unknown as { fake: { calls: { updates: number } } }).fake.calls.updates
    )
  ).toBe(1)

  // A new version installs: the page says so, and reloading takes it
  await page.evaluate(() => {
    const { registration, worker } = (
      window as unknown as { fake: { registration: any; worker: any } }
    ).fake
    registration.installing = worker
    registration.waiting = {
      postMessage: (message: { type: string }) => {
        sessionStorage.setItem('asked', message.type)
        navigator.serviceWorker.dispatchEvent(new Event('controllerchange'))
      },
    }
    registration.dispatchEvent(new Event('updatefound'))
    worker.state = 'installed'
    worker.dispatchEvent(new Event('statechange'))
  })
  await expect(status).toHaveAttribute('data-state', 'ready')
  await expect(status).toHaveAttribute('data-look', 'warn')

  const reloaded = page.waitForEvent('load')
  await about.getByRole('button', { name: 'Reload now' }).click()
  await reloaded
  expect(await page.evaluate(() => sessionStorage.getItem('asked'))).toBe('SKIP_WAITING')
})

test('the install panel offers the browser prompt when there is one', async ({
  page,
  browserName,
}) => {
  // (Safari has no install prompt: it is told to add the app to the Dock, tested in install.test.ts)
  test.skip(browserName === 'webkit', 'Safari has no install prompt')
  await openApp(page, '/device')
  const about = page.locator('device-status')
  await expect(about.locator('#install-status')).toHaveAttribute('data-state', 'none')

  await page.evaluate(() => {
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {
          sessionStorage.setItem('prompted', 'yes')
        },
        userChoice: Promise.resolve({ outcome: 'accepted' }),
      })
    )
  })
  await expect(about.locator('#install-status')).toHaveAttribute('data-state', 'prompt')
  await about.getByRole('button', { name: 'Install Chordless' }).click()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('prompted'))).toBe('yes')
})

test('the storage panel says whether the browser will keep the data, and can ask it to', async ({
  page,
}) => {
  await openApp(page, '/device')
  const about = page.locator('device-status')
  const status = about.locator('#storage-status')
  await expect(status).toHaveAttribute('data-state', 'best-effort')
  await expect(status).toContainText('Using 3.2 MB')
  // Not the quota, which a browser reports as it likes
  await expect(status).not.toContainText('24 GB')

  // (the browser would now say yes)
  await page.evaluate(() => {
    ;(window as unknown as { fake: { grants: boolean } }).fake.grants = true
  })
  await about.getByRole('button', { name: 'Ask the browser to keep it' }).click()
  await expect(status).toHaveAttribute('data-state', 'persistent')
  await expect(status).toHaveAttribute('data-look', 'good')
  await expect(about.getByRole('button', { name: 'Ask the browser to keep it' })).toHaveCount(0)
})

test("the menu's This device item opens the page", async ({ page }) => {
  await openApp(page, '/')
  await page.getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('link', { name: 'This device' }).click()
  await expect(page).toHaveURL(/\/device$/)
  await expect(page.locator('device-view')).toBeVisible()
})

test('the install panel says why installing is worth it', { tag: '@logic' }, async ({ page }) => {
  await openApp(page, '/device')
  const about = page.locator('device-status')
  await about.getByRole('button', { name: 'Why install?' }).click()
  await expect(about.getByRole('dialog', { name: 'Why install Chordless?' })).toBeVisible()
  await expect(about.locator('why-install .why')).toContainText('Your songs stay put')
})

test('the dev server names the app so it is not mistaken for the real one', {
  tag: '@logic',
}, async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest.name).toBe('Chordless (dev)')
  expect(manifest.theme_color).not.toBe('#2c3e50')
  // The rest is the real manifest's: the features that are tried out on the dev install
  expect(manifest.share_target.action).toBe('/share-target')
  expect(manifest.file_handlers).toHaveLength(1)
})
