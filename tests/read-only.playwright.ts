// A user who can only read the space's Drive folder (sync found it so) is never blocked
// from changing what they see: a last-minute key change, a late song, a new setlist all work,
// and stay on this device. Only what needs Drive is not offered: sharing by link.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test.describe('A space the user can only read', () => {
  test('still creates, imports and edits, and offers no share link', { tag: '@logic' }, async ({
    page,
  }) => {
    const url = await seedSetlist(page)
    await openApp(page, '/')
    await page.evaluate(async () => {
      const { listSpaces, updateSpace } = await import('/js/spaces/space.ts')
      for (const space of await listSpaces()) await updateSpace(space.id, { readOnly: true })
    })

    await page.goto('/')
    await expect(page.locator('home-view, setlist-group').first()).toBeVisible()
    await expect(page.locator('#create-setlist-button')).toHaveCount(1)

    // The overview has its edit mode (songs, keys)
    await page.goto(url)
    await expect(page.locator('setlist-overview')).toContainText('Alpha')
    await expect(page.locator('#app-header .edit-toggle')).toHaveCount(1)
    // Sharing by link needs Drive, but the song list to paste is still there
    const share = page.locator('#share-button')
    // Open from the keyboard so the dialog has a focused control to return to.
    await share.press('Enter')
    await expect(page.locator('setlist-share #copy-song-list')).toBeVisible()
    await expect(page.locator('setlist-share #mode-link')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.locator('setlist-share app-modal[open]')).toHaveCount(0)
    await expect(share).toBeFocused()

    // A song: edit mode can be entered (what is changed there stays on this device)
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL(/\/song\/0$/)
    await page.locator('#app-header .edit-toggle').click()
    await expect(page.locator('body')).toHaveClass(/edit-mode/)
    await page.locator('#app-header .edit-toggle').click()

    await page.goto('/import-song')
    await expect(page.locator('import-queue')).toHaveCount(1)
  })
})
