// The leader's note on a whole setlist (docs/ANNOTATIONS.md): written in edit mode, on the narrowest phone we hold to, and there
// for everyone, out of edit mode and after a reload.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test.describe('A note on a setlist', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  test('is written in edit mode, stays, and fits a small phone', async ({ page }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    await expect(page.locator('setlist-overview song-card').first()).toBeVisible()
    const button = page.locator('.overview-note-button')
    await expect(button).toHaveCount(0)

    await page.locator('app-header').getByRole('button', { name: 'Edit' }).click()
    await button.click()
    const text =
      'Practice at 9, and keep it simple.\nhttps://example.com/averylongaddresswithnospacesinitatall'
    await page.locator('setlist-note-dialog textarea').fill(text)
    await page.locator('setlist-note-dialog #save').click()
    await expect(page.locator('.overview-note')).toHaveText(text)

    await page.reload()
    await expect(page.locator('.overview-note')).toHaveText(text)
    await expect(button).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })
})
