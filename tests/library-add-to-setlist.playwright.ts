// "Add to setlist" on a song of the library (docs/PERSONAL_LAYER.md, "Looking through the library"): tried there, it is in the setlist the same
import { enterEditMode, expect, seedSetlist, test } from './fixtures.ts'

/** A song of the library open, with a setlist to come that has none of it */
async function openSong(page) {
  await seedSetlist(page)
  await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { createSetlist } = await import('/js/setlist/new-setlist.ts')
    const db = await openDefaultSpace()
    await db.addSetlist({ ...createSetlist({ date: '2099-01-04', name: 'A name for a setlist that runs on for longer than a phone is wide' }), id: 'to-come' }) // biome-ignore format: one line
  })
  await page.goto('/songs/song-alphasong')
  await expect(page.locator('#library-app-header')).toContainText('Alpha Song')
}
const add = page => page.getByRole('button', { name: 'Add to Setlist' })
// (what is in it is slotted into the modal: it is found in the component)
const dialog = page => page.locator('add-to-setlist-dialog')
const opened = page => page.getByRole('dialog', { name: 'Add to Setlist' })

test('a song goes in a setlist in the key and with the sections it was tried with, and the library stays open', async ({
  page,
}) => {
  await openSong(page)
  await enterEditMode(page, '#library-app-header')
  await page.locator('#library-key-selector').getByRole('button', { name: /^Key/ }).click()
  await page.locator('#library-key-selector').getByRole('option', { name: /^A\s/ }).click()
  await page.getByRole('button', { name: 'Show Lyrics in Chorus' }).click()

  await add(page).click()
  await expect(dialog(page)).toContainText('Alpha Song goes in at the end, in A.')
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click()
  await expect(opened(page)).toBeHidden()
  await expect(page.locator('app-toast')).toContainText('Added to')
  await expect(page).toHaveURL(/\/songs\/song-alphasong$/)

  await page.locator('app-toast').getByRole('button', { name: 'Open' }).click()
  await expect(page).toHaveURL(/\/setlist\/to-come\/song\/0$/)
  await expect(page.locator('#musical-metadata')).toContainText('A')
  const chorus = page.locator('#song-0 song-section[data-label="Chorus"]')
  await expect(chorus).toBeVisible()
  await expect(chorus.locator('chord-display').first()).toBeHidden()
  await expect(
    page.locator('#song-0 song-section[data-label="Verse 1"] chord-display').first()
  ).toBeVisible()
  // (and in the library it is as it was)
  await page.goto('/songs/song-alphasong')
  await expect(page.locator('#library-song-content song-section chord-display').first()).toHaveText(
    'G'
  )
})

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
])
  test(`the question fits a phone ${viewport.width}px wide, with a long name in it`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await openSong(page)
    await add(page).click()
    await expect(opened(page)).toBeVisible()
    await expect(dialog(page).getByRole('combobox')).toBeVisible()
    const room = await page.evaluate(() => {
      const modal = document
        .querySelector('add-to-setlist-dialog')
        ?.shadowRoot?.querySelector('app-modal')
      const body = modal?.shadowRoot?.querySelector('[part="body"]') as HTMLElement
      return {
        sideways: body.scrollWidth - body.clientWidth,
        down: body.scrollHeight - body.clientHeight,
        page: document.documentElement.scrollWidth - innerWidth,
      }
    })
    expect(room).toEqual({ sideways: 0, down: 0, page: 0 })
  })
