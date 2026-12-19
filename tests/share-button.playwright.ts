// The share button in a setlist's header: on the overview only, and it opens the share dialog. (That it is lit while the
// setlist is shared is in setlist-page-header.test.ts: it needs the Worker's answer.)
import { expect, seedSetlist, test } from './fixtures.ts'

test.describe('The share button', () => {
  test('is on the overview, not on a song, and opens the share dialog', async ({ page }) => {
    const url = await seedSetlist(page)
    await page.goto(url)
    const overview = page.locator('#overview')
    await expect(overview).toBeInViewport({ ratio: 0.99 })
    const button = page.locator('#share-button')
    await expect(button).toBeVisible()
    await expect(button).not.toHaveClass(/shared/)

    await button.click()
    const dialog = page.locator('setlist-share').getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(
      page.locator('setlist-share').getByText('Move this Personal Space to Chordless')
    ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('setlist-share app-modal[open]')).toHaveCount(0)

    // Closing the dialog restores focus to the overview. A key during that
    // scroll can leave the row and the URL on different songs.
    await expect(dialog).toBeHidden()
    await expect(overview).toBeInViewport({ ratio: 0.99 })
    await expect(page).toHaveURL(url)
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL(`${url}/song/0`)
    await expect(page.locator('#song-0')).toBeInViewport({ ratio: 0.99 })
    await expect(page.locator('#app-header')).toContainText('Alpha')
    await expect(button).not.toBeInViewport()
    await page.keyboard.press('ArrowLeft')
    await expect(page).toHaveURL(url)
    await expect(overview).toBeInViewport({ ratio: 0.99 })
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    await expect(button).toBeInViewport()
  })
})
