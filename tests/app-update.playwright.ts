// The menu button's dot and the menu's first item, when a new version of the app is ready
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

/** Give the app a registration it can be told about an update through, and a worker to ask */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const registration = new EventTarget() as EventTarget & {
      waiting: null | { postMessage: (message: unknown) => void }
      installing: null | (EventTarget & { state: string })
      update: () => Promise<void>
    }
    registration.waiting = null
    registration.installing = null
    registration.update = async () => {}
    const worker = new EventTarget() as EventTarget & { state: string }
    worker.state = 'installing'
    ;(window as unknown as { fakeUpdate: object }).fakeUpdate = { registration, worker }
    ServiceWorkerContainer.prototype.getRegistration = async () =>
      registration as unknown as ServiceWorkerRegistration
  })
})

/** A new version installs while the app is open */
const installNewVersion = page =>
  page.evaluate(() => {
    const { registration, worker } = (
      window as unknown as { fakeUpdate: { registration: any; worker: any } }
    ).fakeUpdate
    registration.installing = worker
    registration.waiting = {
      postMessage: (message: { type: string }) => {
        sessionStorage.setItem('asked', message.type)
        if (!sessionStorage.getItem('stall-update'))
          navigator.serviceWorker.dispatchEvent(new Event('controllerchange'))
      },
    }
    registration.dispatchEvent(new Event('updatefound'))
    worker.state = 'installed'
    worker.dispatchEvent(new Event('statechange'))
  })

test('there is no dot or update item until a new version is ready', { tag: '@logic' }, async ({
  page,
}) => {
  await openApp(page, '/')
  const header = page.locator('app-header').first()
  await expect(header.locator('.update-dot')).toHaveCount(0)
  await header.getByRole('button', { name: 'Navigation menu' }).click()
  await expect(page.locator('nav-menu').getByRole('button', { name: /Update ready/ })).toHaveCount(
    0
  )
})

test('a ready update puts a dot on the menu button and the first item in the menu', {
  tag: '@logic',
}, async ({ page }) => {
  await openApp(page, '/')
  await installNewVersion(page)

  const header = page.locator('app-header').first()
  await expect(header.locator('.update-dot')).toBeVisible()
  const button = header.getByRole('button', { name: 'Navigation menu, update ready' })
  await button.click()

  const items = page.locator('nav-menu .nav-menu-item')
  await expect(items.first()).toContainText('Update ready: reload')
})

test('choosing the item asks the new worker to take over, and reloads the page', async ({
  page,
}) => {
  await openApp(page, '/')
  await installNewVersion(page)
  await page
    .locator('app-header')
    .first()
    .getByRole('button', { name: /Navigation menu/ })
    .click()

  const reloaded = page.waitForEvent('load')
  await page
    .locator('nav-menu')
    .getByRole('button', { name: /Update ready/ })
    .click()
  await reloaded
  expect(await page.evaluate(() => sessionStorage.getItem('asked'))).toBe('SKIP_WAITING')
})

test('a stalled update leaves the page open offline and can be retried', async ({
  page,
  context,
}) => {
  await openApp(page, '/')
  await installNewVersion(page)
  await page.evaluate(() => sessionStorage.setItem('stall-update', 'yes'))
  await page
    .locator('app-header')
    .first()
    .getByRole('button', { name: /Navigation menu/ })
    .click()
  const item = page.locator('nav-menu').getByRole('button', { name: /Update ready/ })
  await expect(item).toBeVisible()
  // The dev server has no precache. The menu can appear before the background
  // sync modules finish loading, especially on Windows Edge.
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  try {
    await item.click()
    await expect(item).toBeHidden()
    const retry = page.locator('app-toast').getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible({ timeout: 8000 })
    await page.evaluate(() => {
      sessionStorage.removeItem('stall-update')
      sessionStorage.removeItem('asked')
    })
  } finally {
    await context.setOffline(false)
  }
  const reloaded = page.waitForEvent('load')
  await page.locator('app-toast').getByRole('button', { name: 'Try again' }).click()
  await reloaded
  expect(await page.evaluate(() => sessionStorage.getItem('asked'))).toBe('SKIP_WAITING')
})

test('retirement on reconnect leaves the setlist open and offers update and repair', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await seedSetlist(page, { setlistId: 'old-client' })
  await openApp(page, '/setlist/old-client')
  const overview = page.locator('setlist-overview')
  await expect(overview).toBeVisible()
  await page.evaluate(() => {
    const real = window.fetch
    window.fetch = async (input, init) =>
      String(input) === '/api/compatibility'
        ? Response.json({ supported: [2], retired: [1] })
        : real(input, init)
    window.dispatchEvent(new Event('online'))
  })
  const toast = page.locator('app-toast')
  await expect(toast).toContainText('Update required to sync')
  await expect(overview).toBeVisible()
  await expect(page).toHaveURL(/\/setlist\/old-client$/)
  await toast.getByRole('button', { name: 'Update options' }).click()
  const about = page.locator('device-status')
  await expect(about.locator('#update-status')).toHaveAttribute('data-state', 'retired')
  await expect(about.locator('#repair-link')).toHaveAttribute('href', '/repair.html')
  await expect(about.getByRole('button', { name: 'Check for updates' })).toBeEnabled()
  await installNewVersion(page)
  await expect(about.getByRole('button', { name: 'Reload now' })).toBeEnabled()
})
