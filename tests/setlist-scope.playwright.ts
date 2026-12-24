// A worship leader opens a setlist another leader of the team leads: they are asked who a change is for before they make one
import { enterEditMode, expect, seedSetlist, test } from './fixtures.ts'

/** The seeded setlist, in a church team the person using the device is a worship leader on, led by Ruth */
async function openRuths(page) {
  const url = await seedSetlist(page)
  await page.evaluate(async () => {
    const { listSpaces, updateSpace } = await import('/js/space.ts')
    const { openDefaultSpace } = await import('/js/all-spaces.ts')
    const db = await openDefaultSpace()
    await db.savePeople([{ id: 'ruth', name: 'Ruth', emails: [], modifiedDate: '' }])
    await db.updateSetlist('seeded-setlist', setlist => {
      setlist.leaderId = 'ruth'
    })
    for (const space of await listSpaces())
      await updateSpace(space.id, {
        team: { id: 'team', churchId: 'church', role: 'writer', followed: true },
      })
  })
  await page.goto(url)
  await expect(page.locator('setlist-overview')).toContainText('Alpha')
}

for (const [width, height] of [
  [320, 568],
  [900, 1000],
])
  test(`another leader’s setlist is changed only once you say who it is for, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await openRuths(page)
    const header = page.locator('#app-header')
    const toggle = async () => {
      // (on a phone the header's buttons are behind a toggle)
      await header.evaluate(el =>
        el.shadowRoot?.querySelector<HTMLButtonElement>('.edit-toggle')?.click()
      )
    }
    const question = page.locator('edit-scope-dialog app-modal')
    await toggle()
    await expect(question.getByText('This is Ruth’s setlist')).toBeVisible()
    if (process.env.SCOPE_SHOTS)
      await page.screenshot({ path: `${process.env.SCOPE_SHOTS}/scope-${width}.png` })
    // It fits, and nothing in it scrolls
    expect(
      await page.locator('edit-scope-dialog .choices').evaluate(el => {
        const box = el.getBoundingClientRect()
        return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
      })
    ).toBe(true)

    // Just for me: edit mode, with none of what everyone has to change
    await page.getByRole('button', { name: 'Just for me' }).click()
    await expect(header).toHaveAttribute('edit-mode', '')
    await expect(page.locator('song-card .delete-button')).toHaveCount(0)
    await toggle()
    await expect(header).not.toHaveAttribute('edit-mode', '')

    // For everyone: the setlist can be changed, and it is not asked again
    await toggle()
    await page.getByRole('button', { name: 'Change it for everyone' }).click()
    await expect(page.locator('song-card .delete-button').first()).toBeVisible()
    await toggle()
    await expect(header).not.toHaveAttribute('edit-mode', '')
    await toggle()
    await expect(header).toHaveAttribute('edit-mode', '')
    await expect(question.getByText('This is Ruth’s setlist')).toBeHidden()
  })

test('your own setlist asks nothing', { tag: '@logic' }, async ({ page }) => {
  await page.goto(await seedSetlist(page))
  await expect(page.locator('setlist-overview')).toContainText('Alpha')
  await enterEditMode(page)
  await expect(page.locator('song-card .delete-button').first()).toBeVisible()
})
