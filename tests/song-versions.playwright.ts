// A song with several versions (docs/SONG_VERSIONS.md, "Finding a song"): one card in the library and in Add Song, and the question
// which version, asked once the song is chosen. The dialog only has its content then, so its fit on a phone is tested here.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

const LONG_NAME = 'Acoustic, the short one without the second bridge, for the evening'

/** Give the seeded Bravo Song a second version, found by its name or by words only it has, that a person with a long name added */
async function addVersion(page) {
  return page.evaluate(async variantLabel => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { createVersion } = await import('/js/library/song-add.ts')
    const db = await openDefaultSpace()
    const text =
      '{title: Bravo Song}\n{key: E}\n\n{comment: Verse 1}\n[E]Another [A]line\n\n{comment: Tag}\n[E]Hallelujah'
    const { uuid } = await createVersion('song-bravosong', variantLabel, text)
    await db.updateSong(uuid, song => {
      song.created = { at: '2026-10-03T12:00:00Z', by: 'Bartholomew Featherstonehaugh' }
    })
    return uuid
  }, LONG_NAME)
}

/** How far the dialog's content runs past it */
const overflow = page =>
  page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('song-version-dialog')]
    const body = dialogs
      .map(dialog => dialog.shadowRoot?.querySelector('app-modal[open]'))
      .find(Boolean)
      ?.shadowRoot?.querySelector('.modal-body') as HTMLElement
    return {
      sideways: body.scrollWidth - body.clientWidth,
      up: body.scrollHeight - body.clientHeight,
    }
  })

test.describe('A song with several versions', () => {
  for (const { width, height } of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    test(`is one card, and asks which to open in a dialog that fits ${width} x ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await openApp(page, '/')
      await seedSetlist(page)
      const uuid = await addVersion(page)
      await page.goto('/songs')
      await expect(page.locator('song-card')).toHaveCount(3)
      const card = page.locator('song-card', { hasText: 'Bravo Song' })
      await expect(card).toContainText('2 versions')

      await page.locator('#song-search').fill('hallelujah')
      await expect(page.locator('song-card')).toHaveCount(1)
      await card.click()
      const versions = page.locator('song-version-dialog button.version')
      await expect(versions).toHaveCount(2)
      await expect(versions.first()).toContainText('Default')
      await expect(versions.last()).toContainText('Matches your search')
      await expect(versions.last()).toContainText('Added by Bartholomew Featherstonehaugh on')
      await expect(versions.last()).toContainText('Not used yet')
      await expect(versions.first()).toContainText('used ')
      expect((await overflow(page)).sideways).toBeLessThanOrEqual(0)
      if (height >= 667) expect((await overflow(page)).up).toBeLessThanOrEqual(0)

      await versions.last().click()
      await expect(page).toHaveURL(new RegExp(`/songs/${uuid}`))
      await expect(page.locator('library-view')).toContainText('Hallelujah')
    })
  }

  test('is managed in the library from the link under its versions, which a reload does not open again', async ({
    page,
  }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    await addVersion(page)
    const manage = page.getByRole('link', { name: 'Manage this song in the library' })
    const details = page.locator('song-info-dialog app-modal[open]')

    // (from a setlist: another page)
    await page.goto('/setlist/seeded-setlist')
    await page.getByRole('button', { name: 'Add Song' }).click()
    await page.locator('#add-song-search-input').fill('bravo')
    await page.locator('#add-song-results song-card').click()
    await manage.click()
    await expect(details.locator('song-versions')).toContainText(LONG_NAME)
    await expect(page).toHaveURL(/\/songs\/song-bravosong$/)
    await page.reload()
    await expect(page.locator('library-view song-section').first()).toBeVisible()
    await expect(details).toHaveCount(0)

    // (and in the library itself, where the page stays)
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('/songs')
    await page.locator('song-card', { hasText: 'Bravo Song' }).click()
    await manage.click()
    await expect(details.locator('song-versions')).toBeInViewport()
    await expect(page).toHaveURL(/\/songs\/song-bravosong$/)
  })

  test('is added to a setlist as the version chosen, over the open Add Song', async ({ page }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    const uuid = await addVersion(page)
    await page.goto('/setlist/seeded-setlist')
    await page.getByRole('button', { name: 'Add Song' }).click()
    await page.locator('#add-song-search-input').fill('acoustic')
    await page.locator('#add-song-results song-card').click()
    await page.locator('song-version-dialog button.version', { hasText: LONG_NAME }).click()
    // (the setlist has the song already, in its other version: both can be meant)
    await page.locator('song-twice-dialog').getByRole('button', { name: 'Add it again' }).click()
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
          const setlist = await (await openDefaultSpace()).getSetlist('seeded-setlist')
          return setlist?.songs.map(song => song.songUuid)
        })
      )
      .toContain(uuid)
  })
})
