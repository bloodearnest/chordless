// The share button in a setlist's header: on the overview only, and it opens the share dialog. (That it is lit while the
// setlist is shared is in setlist-page-header.test.ts: it needs the Worker's answer.)
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test.describe('The share button', () => {
  test('is on the overview, not on a song, and opens the share dialog', async ({ page }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    const button = page.locator('#share-button')
    await expect(button).toBeVisible()
    await expect(button).not.toHaveClass(/shared/)

    await button.click()
    await expect(page.locator('setlist-share')).toContainText(
      'Move this Personal Space to Chordless'
    )
    await page.keyboard.press('Escape')

    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText('Alpha')
    await expect(button).not.toBeInViewport()
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    await expect(button).toBeInViewport()
  })
})
