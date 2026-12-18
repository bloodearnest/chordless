/**
 * The speed test on a real setlist page (docs/SPEED_TEST.md): chosen on the speed test page, it opens the setlist, moves
 * to each song and scrolls it, and comes back with what it found. The unit tests run it on a page that only looks like
 * the setlist's; this is the setlist page itself.
 */
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test('runs through a setlist on its own page, and comes back to the speed test with the results', async ({
  page,
}) => {
  await seedSetlist(page)
  await openApp(page, '/speed-test')
  const speedTest = page.locator('app-speed-test')
  const setlists = speedTest.locator('#speed-test-setlists button')
  await expect(setlists).toHaveCount(1)
  // (once through, and a short scroll of each song: the same test, quicker)
  await speedTest.evaluate(element => {
    Object.assign(element, { passes: 1, maxScrollMs: 300 })
  })
  // Observe the route before starting. The short run can already be over by
  // the next poll. The stop test below checks the banner during a longer pass.
  await Promise.all([page.waitForURL(/\/setlist\/seeded-setlist/), setlists.first().click()])
  await expect(page).toHaveURL(/\/speed-test$/, { timeout: 30_000 })
  await expect(page.locator('speed-test-banner')).toHaveCount(0)
  const report = speedTest.locator('#speed-test-report')
  await expect(report).toContainText('A setlist of 3 songs')
  await expect(report).toContainText('Song 3:')
  await expect(report).not.toContainText('Stopped before the end')
  await expect(report).toContainText('drawn after')
  // (the setlist's pages replaced each other in the history, and the speed test page replaced them: back leaves it)
  expect(await page.evaluate(() => history.length)).toBeLessThan(5)
})

test('stops at a touch, and comes back with what it had', async ({ page }) => {
  await seedSetlist(page)
  await openApp(page, '/speed-test')
  const speedTest = page.locator('app-speed-test')
  await speedTest.evaluate(element => {
    Object.assign(element, { passes: 2, maxScrollMs: 2000 })
  })
  await speedTest.locator('#speed-test-setlists button').first().click()
  await expect(page.locator('speed-test-banner')).toContainText('song 1 of 3')
  await page.mouse.click(10, 300)
  await expect(page).toHaveURL(/\/speed-test$/, { timeout: 30_000 })
  await expect(speedTest.locator('#speed-test-report')).toContainText('Stopped before the end')
})
