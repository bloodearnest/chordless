// A guitarist's tuning for a setlist: chosen on the overview in edit mode, and the chords move with it
import { enterEditMode, expect, openApp, seedSetlist, test } from './fixtures.ts'
import { must } from './must.ts'

test('a guitarist tunes down for a setlist, in edit mode, and the chords move up with it', async ({
  page,
}) => {
  await openApp(page, '/')
  await page.evaluate(() => {
    localStorage.setItem('musician_type', 'guitarist')
    localStorage.setItem('enable_capo', 'true')
  })
  const url = await seedSetlist(page)
  await page.goto(url)
  const tuning = page.locator('setlist-bar').getByRole('button', { name: /^Tuning/ })
  const said = page.locator('.overview-subheader')
  // (standard needs no saying, and it is changed in edit mode)
  await expect(said).toHaveCount(0)
  await expect(tuning).toBeHidden()

  await enterEditMode(page)
  await expect(tuning).toHaveText('Standard (E)')
  await tuning.click()
  await page.getByRole('option', { name: /^E♭ standard \(-1\)/ }).click()
  await expect(tuning).toHaveText('E♭ standard (-1)')
  // (out of edit mode it is still said, as it is not standard)
  await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
  await expect(tuning).toBeHidden()
  await expect(said).toHaveText('Tuning: E♭ standard (-1)')

  // Alpha is in G: the shapes are a half step up, in A flat
  await page.locator('song-card').first().click()
  await expect(page.locator('#musical-metadata')).toContainText('Tuning: E♭ standard (-1)')
  await expect(page.locator('#song-0 song-display').getByText('Ab').first()).toBeVisible()

  // (and it is kept on this device: reloaded, it is still there)
  await page.goto(url)
  await expect(said).toHaveText('Tuning: E♭ standard (-1)')
})

test('the overview’s bar has one row on the narrowest phone, in line with the header, and goes when a song is opened', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openApp(page, '/')
  await page.evaluate(() => {
    localStorage.setItem('enable_capo', 'true')
    localStorage.setItem('enable_pitch', 'true')
  })
  await page.goto(await seedSetlist(page))
  await enterEditMode(page)
  const bar = page.locator('setlist-bar')
  await bar.getByRole('button', { name: /^Tuning/ }).click()
  // (as long a tuning as there is)
  await page.getByRole('option', { name: /^D♭ standard \(-3\)/ }).click()
  const tuning = must(await bar.getByRole('button', { name: /^Tuning/ }).boundingBox())
  const pitch = must(await bar.getByRole('button', { name: /^Instrument/ }).boundingBox())
  const info = must(await page.locator('#app-header .info-button').boundingBox())
  expect(tuning.y).toBe(pitch.y)
  expect(tuning.x).toBeGreaterThanOrEqual(0)
  expect(Math.abs(pitch.x + pitch.width - (info.x + info.width))).toBeLessThan(1)

  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#app-header')).toContainText('Alpha')
  await expect(bar).toBeHidden()
  await expect(page.locator('song-bar')).toBeHidden()
})
