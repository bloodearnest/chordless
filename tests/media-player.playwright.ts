// The media player's place on the page (docs/ROUTING.md, "The media player"): a tab of keys in the bottom right corner, and the deck,
// which slides up from the bottom behind them. (What its settings do is in song-settings.playwright.ts, and playing across pages in views.playwright.ts)
import type { MediaPlayer } from '../src/components/media-player.ts'
import type { PadSet } from '../src/js/media/pad-set-service.ts'
import { expect, seedSetlist, test } from './fixtures.ts'

const SCREENS = {
  'the smallest phone': { width: 320, height: 568 },
  'a phone': { width: 375, height: 667 },
  'a phone on its side': { width: 667, height: 375 },
  'a tablet': { width: 820, height: 1180 },
  'a desktop': { width: 1400, height: 900 },
}

/** The player has slid to where it is going */
const settled = player =>
  player.evaluate(el =>
    Promise.all(el.shadowRoot.getAnimations().map(each => each.finished)).then(() => undefined)
  )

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
    await settled(player)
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

for (const { width, height } of [SCREENS['the smallest phone'], SCREENS['a desktop']])
  test(`the pads for a song are chosen in the player, from a list that is on the screen, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await page.goto(await seedSetlist(page))
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText('Alpha Song')
    const player = page.locator('media-player')
    await player.getByRole('button', { name: 'Expand player' }).click()
    await settled(player)
    const pads = player.getByRole('button', { name: /^Pads for this song/ })
    // (there are no pad sets here: it is there all the same)
    await expect.poll(() => player.evaluate((el: MediaPlayer) => el._padSets)).toEqual([])
    await expect(pads).toHaveAccessibleName(/None \(the default\)/)
    await player.evaluate((el: MediaPlayer) => {
      el._padSets = [
        { id: 'warm', name: 'Warm Pads - Churchfront, the long name of one' },
        { id: 'cool', name: 'Cool' },
      ] as PadSet[]
    })
    // (in the bottom row: the settings, the pads, and then the arrow beside play)
    const gear = await player.getByRole('button', { name: 'Settings' }).boundingBox()
    const at = await pads.boundingBox()
    const collapse = await player.getByRole('button', { name: 'Collapse player' }).boundingBox()
    const play = await player
      .locator('.tab')
      .getByRole('button', { name: 'Start song' })
      .boundingBox()
    const row = [gear, at, collapse, play].map(each => each ?? { x: 0, width: 0 })
    for (const each of row) expect(each.width).toBeGreaterThanOrEqual(44)
    for (const [i, each] of row.slice(1).entries())
      expect(each.x).toBeGreaterThanOrEqual(row[i].x + row[i].width - 1)
    expect(at?.width).toBeGreaterThan(90)
    await pads.click()
    const list = player.getByRole('listbox')
    await expect(list).toBeInViewport({ ratio: 1 })
    const shot = async (name: string) => {
      if (process.env.PLAYER_SHOTS)
        await page.screenshot({ path: `${process.env.PLAYER_SHOTS}/pads-${name}-${width}.png` })
    }
    await shot('list')
    await list.getByRole('option', { name: /^Warm/ }).click()
    await expect(pads).toHaveAccessibleName(/Warm Pads/)
    // (what it says of whose choice it is has room, on the smallest phone too)
    const small = player.locator('.small')
    expect(await small.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await shot('chosen')
    const deck = player.locator('.deck')
    expect(await deck.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    // (the arrows still go through the setlist, and the next song has its own)
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText('Bravo Song')
    await expect(pads).toHaveAccessibleName(/the default/)
    // The default is every song's: the list goes to where it is
    await pads.click()
    await list.getByRole('option', { name: 'Change the default…' }).click()
    await expect(player.getByRole('combobox', { name: 'Pad Sound Set' })).toBeInViewport()
    await shot('default')
  })

test('the word that says which pads are the default is whole, beside a long name', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const url = await seedSetlist(page)
  const long = { id: 'long', name: 'ReawakenWorshipPads Foundations', spaceId: 's' }
  await page.evaluate(set => localStorage.setItem('padset-selection', JSON.stringify(set)), long)
  await page.goto(url)
  await expect(page.locator('#app-header')).toContainText(/11 Oct/)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#app-header')).toContainText('Alpha Song')
  const player = page.locator('media-player')
  await player.getByRole('button', { name: 'Expand player' }).click()
  await settled(player)
  await player.getByRole('button', { name: /^Pads for this song: Reawaken/ }).click()
  const hint = player.getByRole('listbox').locator('.hint')
  await expect(hint).toHaveText('default')
  const [word, letter] = await hint.evaluate(el => [
    el.getBoundingClientRect().height,
    Number.parseFloat(getComputedStyle(el).fontSize),
  ])
  expect(word).toBeLessThan(letter * 2)
  if (process.env.PLAYER_SHOTS)
    await page.screenshot({ path: `${process.env.PLAYER_SHOTS}/pads-long-320.png` })
})
