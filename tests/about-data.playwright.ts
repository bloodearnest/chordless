/** The About page's account of what the device keeps (device-data.ts): a song put on the device shows in its library, at the widths it is used at */
import { expect, openApp, seedSong, test } from './fixtures.ts'

for (const width of [320, 768]) {
  test.describe(`the About page's data section at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('shows the total, the app’s files, and the library with the song that was put on the device', async ({
      page,
    }) => {
      await seedSong(page)
      // (the start that follows moves the space into the Personal library)
      await openApp(page, '/about')
      const section = page.locator('app-about device-data')
      await expect(section).toContainText('Your data on this device')
      await expect(section.locator('#data-total')).toBeVisible()
      await expect(section.locator('#data-storage')).toContainText('The app')
      await expect(section.locator('[data-library="personal"]')).toContainText('1 song')
      await expect(section.locator('[data-library="personal"]')).toContainText('0 setlists')
      // (and the library can be taken out: the browser is given a zip, named for it)
      const download = page.waitForEvent('download')
      await section.locator('[data-library="personal"] .export').click()
      expect((await download).suggestedFilename()).toMatch(
        /^chordless-export-Personal-\d{4}-\d\d-\d\d\.zip$/
      )
      await expect(section.locator('[data-library="personal"] [role="status"]')).toContainText(
        'Exported to chordless-export-Personal'
      )
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth
        )
      ).toBe(false)
    })
  })
}
