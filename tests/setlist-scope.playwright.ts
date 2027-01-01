// A worship leader opens a setlist another leader of the team leads: they are asked before a change that everyone would have, and not for edit mode
import type { Locator } from '@playwright/test'
import { enterEditMode, expect, seedSetlist, test } from './fixtures.ts'
import { must } from './must.ts'

/** The seeded setlist, in a church team the person using the device is a worship leader on, led by Ruth */
async function openRuths(page) {
  const url = await seedSetlist(page)
  await page.evaluate(async () => {
    const { listSpaces, updateSpace } = await import('/js/spaces/space.ts')
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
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
  test(`another leader’s setlist is changed only once you say that you mean to, at ${width}px`, async ({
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
    const key = page.locator('song-card key-selector .picker-button').first()
    // Pressed with the mouse where it is: just after a dialog closes, click() can scroll the page to a song (docs/TESTING.md)
    const press = async (target: Locator) => {
      // (a view transition covers the page while it runs, and takes a press: wait until the target would have it)
      await expect
        .poll(() =>
          target.evaluate(el => {
            const { left, top, width, height } = el.getBoundingClientRect()
            const root = el.getRootNode() as ShadowRoot
            const hit = root.elementFromPoint(left + width / 2, top + height / 2)
            return hit !== null && el.contains(hit)
          })
        )
        .toBe(true)
      const box = must(await target.boundingBox())
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    }
    const setKey = async () => {
      await press(key)
      const other = page
        .locator('song-card key-selector dialog[open] [role="option"]:not(.selected)')
        .first()
      await expect(other).toBeVisible()
      await press(other)
    }

    // Edit mode is anyone's, and asks nothing
    await toggle()
    await expect(header).toHaveAttribute('edit-mode', '')
    await expect(question.getByText('This is Ruth’s setlist')).toBeHidden()
    await expect(page.locator('song-card .delete-button').first()).toBeVisible()

    // A key is everyone's: closing the question leaves it as it was
    const before = must(await key.textContent())
    await setKey()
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
    await expect(page.getByRole('button', { name: 'Just for me' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(question.getByText('This is Ruth’s setlist')).toBeHidden()
    await expect(key).toHaveText(before)

    // For everyone: it is changed, and it is not asked again
    await setKey()
    await page.getByRole('button', { name: 'Change it for everyone' }).click()
    await expect(key).not.toHaveText(before)
    const changed = must(await key.textContent())
    await setKey()
    await expect(key).not.toHaveText(changed)
    await expect(question.getByText('This is Ruth’s setlist')).toBeHidden()
  })

test('your own setlist asks nothing', { tag: '@logic' }, async ({ page }) => {
  await page.goto(await seedSetlist(page))
  await expect(page.locator('setlist-overview')).toContainText('Alpha')
  await enterEditMode(page)
  await expect(page.locator('song-card .delete-button').first()).toBeVisible()
})

for (const [width, height] of [
  [375, 667],
  [900, 700],
])
  test(`the song’s controls say which are for everyone, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => localStorage.setItem('enable_capo', 'true'))
    await openRuths(page)
    await page.keyboard.press('ArrowRight')
    const key = page.locator('#musical-metadata .meta-item', { hasText: 'Key' })
    await expect(key).toBeVisible()
    await expect(key).not.toHaveClass(/for-everyone/)
    await enterEditMode(page)
    await expect(key).toHaveClass(/for-everyone/)
    const bar = page.locator('#song-bar')
    await expect(bar.getByRole('button', { name: /^Choose the version/ })).toHaveClass(
      /for-everyone/
    )
    await expect(bar.getByRole('button', { name: /note on the whole song/ })).toHaveClass(
      /for-everyone/
    )
    // (one row, on a phone and beside the buttons' words)
    expect((await bar.boundingBox())?.height).toBeLessThan(70)
    const shot = async (name: string) => {
      if (process.env.SCOPE_SHOTS)
        await page.screenshot({ path: `${process.env.SCOPE_SHOTS}/${name}-${width}.png` })
    }
    await shot('bar')

    const capo = page.locator('#musical-metadata').getByRole('button', { name: /^Capo/ })
    await expect(capo).not.toHaveClass(/for-everyone/)
    await capo.click()
    await expect(page.locator('#capo-selector').getByText('Just you')).toBeVisible()
    await shot('capo')
    await page.keyboard.press('Escape')

    await key.click()
    await expect(page.locator('#key-selector').getByText('For everyone')).toBeVisible()
    await shot('key')
  })
