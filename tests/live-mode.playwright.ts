// A setlist's room is joined by opening it: there is nothing to switch on, and what stays awake
import { expect, seedSetlist, test } from './fixtures.ts'

/** A wake lock that counts what is asked of it */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const log = { locks: 0, released: 0 }
    ;(window as unknown as { liveLog: typeof log }).liveLog = log
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          log.locks++
          const lock = new EventTarget() as EventTarget & { release: () => Promise<void> }
          lock.release = async () => {
            log.released++
            lock.dispatchEvent(new Event('release'))
          }
          return lock
        },
      },
    })
  })
})

const log = page => page.evaluate(() => (window as unknown as { liveLog: object }).liveLog)

test('a setlist has no live button, and keeps the screen awake while it is open', async ({
  page,
}) => {
  await seedSetlist(page)
  await page.goto('/setlist/seeded-setlist')
  await expect(page.locator('setlist-overview song-card').first()).toBeVisible()
  await expect(page.locator('#live-button')).toHaveCount(0)
  // (a personal space has no room, so no dot either)
  await expect(page.locator('#live-status')).toBeHidden()
  await expect.poll(() => log(page)).toMatchObject({ locks: 1, released: 0 })
  expect(await page.evaluate(() => localStorage.getItem('live_state'))).toBeNull()

  // The library is another page: the screen is let go
  await page.locator('#app-header').getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('link', { name: 'Song Library' }).click()
  await expect(page).toHaveURL(/\/songs$/)
  await expect.poll(() => log(page)).toMatchObject({ released: 1 })
})
