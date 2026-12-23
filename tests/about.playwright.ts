// The About page: what Chordless is, for someone who has not used it
import { expect, openApp, test } from './fixtures.ts'

test('About says what Chordless is, with a way in, and leaves the state of the device to its own page', async ({
  page,
}) => {
  await openApp(page, '/about')
  const about = page.locator('about-chordless')
  await expect(about.getByRole('heading', { name: 'What is Chordless?' })).toBeVisible()
  await expect(about).toContainText('Sent a setlist?')
  await expect(page.locator('device-status')).toHaveCount(0)

  await about.getByRole('link', { name: 'Updates, storage and repair on this device' }).click()
  await expect(page).toHaveURL(/\/device$/)
  await expect(page.locator('device-status #device-summary')).toBeVisible()

  await page.getByRole('link', { name: 'About Chordless' }).click()
  await about.getByRole('link', { name: 'Open Chordless' }).click()
  await expect(page.locator('home-view')).toBeVisible()
})
