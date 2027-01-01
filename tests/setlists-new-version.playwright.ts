// Moving setlists to a song's new version (docs/SONG_VERSIONS.md, "The versions list"), on a phone: from the song in the library, and from the
// setlist, over the song that was deleted. Neither is there until a version is, so the layout test does not see them.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'
import { MOBILE_VIEWPORTS } from './mobile-pages.ts'

const NAME = 'With the band, the long one with every ending'

for (const { width, height } of MOBILE_VIEWPORTS) {
  test(`a setlist is moved to the version that took a deleted one’s place, on ${width} x ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await openApp(page, '/')
    await seedSetlist(page)
    const { uuid, index } = await page.evaluate(async name => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const { createVariant } = await import('/js/library/song-add.ts')
      const { makeDefault } = await import('/js/library/song-versions.ts')
      const db = await openDefaultSpace()
      const text = '{title: Bravo Song}\n{key: E}\n\n{comment: Verse 1}\n[E]The new [A]line'
      const { uuid } = await createVariant('song-bravosong', name, text)
      await makeDefault(db, uuid)
      // (another, to choose from)
      await createVariant('song-bravosong', `${name}, arranged by somebody else`, `${text} again`)
      // (a setlist that has been is not offered)
      const setlist = await db.updateSetlist('seeded-setlist', each => {
        each.date = '2099-01-04'
      })
      return { uuid, index: setlist?.songs.findIndex(song => song.songUuid === 'song-bravosong') }
    }, NAME)
    const inSetlist = () =>
      page.evaluate(async at => {
        const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
        const setlist = await (await openDefaultSpace()).getSetlist('seeded-setlist')
        return setlist?.songs[at as number]?.songUuid
      }, index)

    // In the library: the old one is deleted, and the setlist it leaves is offered
    await page.goto(`/songs/${uuid}?versions`)
    const versions = page.locator('song-info-dialog app-modal[open] song-versions')
    const old = versions.getByRole('listitem').filter({ hasNotText: 'the long one' }).first()
    await old.getByRole('button', { name: 'Delete' }).click()
    await old.locator('.confirm-delete').click()
    const offer = versions.locator('setlists-on-another .found')
    await expect(offer).toContainText('which was deleted')
    expect(await offer.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    const which = offer.getByLabel('Play this one instead')
    await which.selectOption({ index: 1 })
    await expect(offer.getByRole('button', { name: /somebody else” in 1 setlist$/ })).toBeEnabled()
    expect(await offer.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await which.selectOption({ index: 0 })
    await offer.getByRole('button', { name: /in 1 setlist$/ }).click()
    await expect(offer).toHaveCount(0)
    expect(await inSetlist()).toBe(uuid)
    await versions.getByRole('button', { name: 'Undo' }).click()
    await expect(offer).toBeVisible()
    expect(await inSetlist()).toBe('song-bravosong')

    // In the setlist: it says so over the song, and plays the new one instead
    await page.goto(`/setlist/seeded-setlist/song/${index}`)
    const song = page.locator(`#song-${index}`)
    const note = song.locator('deleted-song-note')
    await expect(note).toContainText('This version was deleted from the library.')
    await expect(note.locator('.note')).toHaveCSS('padding-left', /^[1-9]/)
    const box = await note.boundingBox()
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(width)
    await note.getByRole('button', { name: 'Choose another version' }).click()
    const dialog = page.locator('song-version-dialog app-modal[open]')
    await expect(dialog).toContainText('arranged by somebody else')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await note.getByRole('button', { name: /instead/ }).click()
    await expect(song).toContainText('The new')
    await expect(note).toHaveCount(0)
    expect(await inSetlist()).toBe(uuid)
  })
}
