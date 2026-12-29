/** The This device page's account of what the device keeps (device-data.ts): a song put on the device shows in its library, at the widths it is used at */
import { expect, openApp, test } from './fixtures.ts'

for (const width of [320, 768]) {
  test.describe(`the This device page's data section at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('shows the total, the app’s files, and the library with the song that was put on the device', async ({
      page,
    }) => {
      // (a song added as the app adds one, with the hash of its content: what an import compares by)
      await openApp(page, '/')
      await page.evaluate(async () => {
        const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
        const { addChart } = await import('/js/library/song-add.ts')
        const db = await openDefaultSpace()
        await addChart(db, '{title: One Song}\n{key: G}\n[G]Words', {
          variantLabel: 'x',
          importSource: 'test',
          makeDefault: 'first',
        })
        db.db?.close()
      })
      // (the start that follows moves the space into the Personal library)
      await openApp(page, '/device')
      const section = page.locator('device-status device-data')
      await expect(section).toContainText('Your data on this device')
      await expect(section.locator('#data-total')).toBeVisible()
      await expect(section.locator('#data-storage')).toContainText('The app')
      await expect(section.locator('[data-library="personal"]')).toContainText('1 song')
      await expect(section.locator('[data-library="personal"]')).toContainText('0 setlists')
      // (and the library can be taken out: the browser is given a zip, named for it)
      const download = page.waitForEvent('download')
      await section.locator('[data-library="personal"] .export').click()
      const file = await download
      expect(file.suggestedFilename()).toMatch(/^chordless-export-Personal-\d{4}-\d\d-\d\d\.zip$/)
      await expect(section.locator('[data-library="personal"] [role="status"]')).toContainText(
        'Exported to chordless-export-Personal'
      )
      // (and the same file goes back in: what is there is left as it is, and it says so)
      await section
        .locator('[data-library="personal"] input[type="file"]')
        .setInputFiles(await file.path())
      await expect(section.locator('[data-library="personal"] .pending')).toContainText(
        'Add what is missing to Personal'
      )
      await section.locator('[data-library="personal"] .import-go').click()
      await expect(section.locator('[data-library="personal"] [role="status"]')).toContainText(
        'Imported into Personal: 0 charts and 0 setlists added, 1 charts and 0 setlists were already there'
      )
      await expect(section.locator('[data-library="personal"]')).toContainText('1 song')
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth
        )
      ).toBe(false)
    })
  })
}
