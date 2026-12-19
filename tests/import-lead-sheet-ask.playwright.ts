// The prompt for a SongSelect chart's lead sheet (src/components/song-import.ts): it only has its content once SongSelect
// ChordPro files are chosen, so tests/mobile-layout.playwright.ts cannot open it. It fits the narrowest phone, with its
// buttons and the whole of it on screen and no sideways scroll (CLAUDE.md, "UI is fluid").
import { expect, openApp, test } from './fixtures.ts'
import { MOBILE_VIEWPORTS } from './mobile-pages.ts'

const songSelectChart = (title: string, number: number) =>
  `{title: ${title}}\n\n[C]Hello\n\nCCLI Song # ${number}\n© 2020 A Publisher\nFor use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com\nCCLI License # 471102`

for (const viewport of MOBILE_VIEWPORTS) {
  test.describe(`on a ${viewport.width} x ${viewport.height} screen`, () => {
    test.use({ viewport })

    test('the lead sheet prompt fits, with a long title, and is answered', async ({ page }) => {
      await openApp(page, '/')
      await page.goto('/import-song')
      const songImport = page.locator('song-import')
      await songImport.locator('input[type="file"]').setInputFiles([
        {
          name: 'a.cho',
          mimeType: '',
          buffer: Buffer.from(
            songSelectChart('A Very Long Song Title That Goes On And On And On Forever', 8100001)
          ),
        },
      ])

      const ask = songImport.locator('.ask-sheets')
      await expect(ask).toContainText('melody')
      await expect(ask).toContainText('structure')
      await expect(ask).toContainText('accurate')
      await expect(ask.locator('.choose-sheets')).toBeVisible()
      const without = ask.locator('.import-without')
      await expect(without).toBeVisible()

      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        screen: window.innerWidth,
      }))
      expect(widths.page).toBeLessThanOrEqual(widths.screen)
      const box = await without.boundingBox()
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport.width)

      await without.click()
      await expect(songImport.locator('.ask-sheets')).toHaveCount(0)
      await expect(page.getByRole('heading', { name: /A Very Long Song Title/ })).toBeVisible()
    })
  })
}
