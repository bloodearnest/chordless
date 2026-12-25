// The media player's place on the page (docs/ROUTING.md, "The media player"): a tab of keys in the bottom right corner, and the deck,
// which slides up from the bottom behind them. (What its settings do is in song-settings.playwright.ts, and playing across pages in views.playwright.ts)
import { expect, seedSetlist, test } from './fixtures.ts'

const SCREENS = {
  'the smallest phone': { width: 320, height: 568 },
  'a phone': { width: 375, height: 667 },
  'a phone on its side': { width: 667, height: 375 },
  'a tablet': { width: 820, height: 1180 },
  'a desktop': { width: 1400, height: 900 },
}

for (const [screen, { width, height }] of Object.entries(SCREENS))
  test(`on ${screen} the player is a tab in the corner, and opens from it`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto(await seedSetlist(page))
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    // (the edge of the app: on a desktop, the frame's, not the window's)
    const edge = await page.evaluate(() => document.body.getBoundingClientRect().right)
    const player = page.locator('media-player')
    const box = async locator => {
      const { x, y, width: w, height: h } = await locator.boundingBox()
      return { left: x, right: x + w, top: y, bottom: y + h }
    }

    const play = player.locator('.tab').getByRole('button', { name: 'Start song' })
    const stop = player.locator('.tab').getByRole('button', { name: 'Stop' })
    await expect(play).toBeVisible()
    const tab = await box(player.locator('.tab'))
    expect(Math.abs(tab.right - edge)).toBeLessThanOrEqual(1)
    expect(Math.abs(tab.bottom - height)).toBeLessThanOrEqual(1)
    const [first, second] = [await box(play), await box(stop)]
    // (in a row)
    expect(second.left).toBeGreaterThanOrEqual(first.right)
    for (const { left, right, top, bottom } of [first, second]) {
      expect(right - left).toBeGreaterThanOrEqual(44)
      expect(bottom - top).toBeGreaterThanOrEqual(44)
    }

    await player.getByRole('button', { name: 'Expand player' }).click()
    const full = player.locator('.deck')
    await expect
      .poll(async () => Math.abs((await box(full)).bottom - height))
      .toBeLessThanOrEqual(1)
    const open = await box(full)
    expect(open.left).toBeGreaterThanOrEqual(0)
    expect(open.top).toBeGreaterThanOrEqual(0)
    expect(Math.abs(open.right - edge)).toBeLessThanOrEqual(1)
    // (the keys are where they were, for a thumb that knows the place)
    expect([await box(play), await box(stop)]).toEqual([first, second])
    // (nothing in it sticks out of it)
    expect(await full.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)

    await player.getByRole('button', { name: 'Collapse player' }).click()
    await expect(play).toBeVisible()
    await expect(full).toBeHidden()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )
    ).toBeLessThanOrEqual(0)
  })
