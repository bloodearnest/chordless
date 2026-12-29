// The share button in a setlist's header: on the overview only, and it opens the share dialog. (That it has a dot while the
// setlist is shared is in setlist-page-header.test.ts: it needs the Worker's answer.)
import type { AppHeader } from '../src/components/app-header.ts'
import type { SetlistSyncMark } from '../src/components/setlist-sync-mark.ts'
import { expect, openPrintDialog, seedSetlist, test } from './fixtures.ts'

test.describe('The share button', () => {
  test('is on the overview, not on a song, and opens the share dialog', async ({ page }) => {
    const url = await seedSetlist(page)
    await page.goto(url)
    const overview = page.locator('#overview')
    await expect(overview).toBeInViewport({ ratio: 0.99 })
    const button = page.locator('#share-button')
    await expect(button).toBeVisible()
    await expect(button.locator('.shared-dot')).toHaveCount(0)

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
    await expect(button).toHaveCount(0)
    await page.keyboard.press('ArrowLeft')
    await expect(page).toHaveURL(url)
    await expect(overview).toBeInViewport({ ratio: 0.99 })
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    await expect(button).toBeInViewport()
  })
  test('has printing in its dialog, which gives the focus back to the button', async ({ page }) => {
    await page.goto(await seedSetlist(page))
    await openPrintDialog(page)
    const print = page.locator('setlist-print-dialog').getByRole('dialog')
    await expect(print).toBeVisible()
    await expect(page.locator('setlist-share app-modal[open]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(print).toBeHidden()
    await expect(page.locator('#share-button')).toBeFocused()
  })

  test('leaves room for the date on the narrowest phone, beside a team’s live icon', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(await seedSetlist(page))
    await expect(page.locator('#share-button')).toBeVisible()
    // (the live icon is there on a team's setlist: this one is not, and the page hides it, so it is shown by its style)
    await page.locator('#live-status').evaluate((icon: HTMLElement) => {
      icon.style.display = 'flex'
    })
    const header = page.locator('#app-header')
    for (const date of ['11 Oct', '30 Nov', '28 Aug']) {
      await header.evaluate((el: AppHeader, heading) => {
        el.phoneHeading = heading
        el.setTitleInstant(heading)
      }, date)
      await expect(page.locator('#live-status')).toBeVisible()
      const title = header.locator('.title .narrow')
      await expect(title).toHaveText(date)
      const cut = await title.evaluate(el => {
        const box = (el.parentElement as HTMLElement).getBoundingClientRect()
        return el.getBoundingClientRect().right - box.right
      })
      expect(cut, `${date} is cut off by this much`).toBeLessThanOrEqual(0)
    }
  })

  test('leaves room for the date on the narrowest phone where the setlist is not synced, which is said in place of the live icon', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(await seedSetlist(page))
    await expect(page.locator('#share-button')).toBeVisible()
    // (the page, which may still be starting, says of this setlist that it is synced and has no live icon: what is set here stays as it is)
    await page.locator('#setlist-sync').evaluate((mark: SetlistSyncMark) => {
      const sync = { state: 'refused', reason: 'x' }
      Object.defineProperty(mark, 'sync', { get: () => sync, set: () => {} })
      mark.requestUpdate()
    })
    const live = page.locator('#live-status')
    await live.evaluate((icon: HTMLElement) => {
      icon.hidden = false
      Object.defineProperty(icon, 'hidden', { get: () => false, set: () => {} })
    })
    const header = page.locator('#app-header')
    await header.evaluate((el: AppHeader) => {
      el.phoneHeading = '30 Nov'
      el.setTitleInstant('30 Nov')
    })
    await expect(page.locator('#setlist-sync')).toBeVisible()
    await expect(live).toBeHidden()
    const title = header.locator('.title .narrow')
    await expect(title).toHaveText('30 Nov')
    const cut = await title.evaluate(el => {
      const box = (el.parentElement as HTMLElement).getBoundingClientRect()
      return el.getBoundingClientRect().right - box.right
    })
    expect(cut, 'the date is cut off by this much').toBeLessThanOrEqual(0)

    // With room for both, both are there
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(live).toBeVisible()
  })
})
