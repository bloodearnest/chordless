// The bottom of the screen (docs/THEME_SYSTEM.md): on Android the page is drawn behind the bar that is swiped to go home, and what is
// tapped or read keeps clear of it. Chromium can say there is such a bar; that Android draws the page behind it is for a phone to show
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

const BAR = 24
const HEIGHT = 780
const ANDROID =
  'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

const viewport = page => page.locator('meta[name="viewport"]').getAttribute('content')

test.describe('on Android', () => {
  test.use({ userAgent: ANDROID, viewport: { width: 360, height: HEIGHT } })

  test('the page runs behind the bar, with the player and the end of a song clear of it', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'only Chromium can simulate the bar')
    const cdp = await page.context().newCDPSession(page)
    // (0 at the moment, as an installed app can be told until it is first scrolled)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { bottom: 0, bottomMax: BAR },
    })
    await page.goto(await seedSetlist(page))
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    expect(await viewport(page)).toContain('viewport-fit=cover')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText('Alpha Song')

    const bottom = async locator => {
      const { y, height } = await locator.boundingBox()
      return y + height
    }
    const player = page.locator('media-player')
    expect(await bottom(player.locator('.tab'))).toBeCloseTo(HEIGHT, 0)
    for (const name of ['Expand player', 'Start song', 'Stop'])
      expect(await bottom(player.getByRole('button', { name }))).toBeLessThanOrEqual(HEIGHT - BAR)

    const song = page.locator('#song-0')
    expect(await bottom(song)).toBeCloseTo(HEIGHT, 0)
    await song.evaluate(el => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }))
    await expect
      .poll(() => bottom(song.locator('song-section').last()))
      .toBeLessThanOrEqual(HEIGHT - BAR)

    await player.getByRole('button', { name: 'Expand player' }).click()
    await expect.poll(() => bottom(player.locator('.player'))).toBeCloseTo(HEIGHT, 0)
    expect(await bottom(player.getByRole('button', { name: 'Stop (Escape)' }))).toBeLessThanOrEqual(
      HEIGHT - BAR
    )
  })
})

test.describe('on an iPhone', () => {
  test.use({ userAgent: IPHONE })

  test('the page is left where the system puts it', async ({ page }) => {
    await openApp(page, '/')
    expect(await viewport(page)).not.toContain('viewport-fit')
  })
})
