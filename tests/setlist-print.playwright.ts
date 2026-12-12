// Printing a setlist (docs/PRINTING.md): the print button opens the choices, printing puts the songs on paper (each on its own
// page, in light colours whatever the theme), and the rest of the app is not on the paper.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test.describe('Printing a setlist', () => {
  test('puts each song on a page of its own, in light colours, and nothing else', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    // (the browser's print window cannot be driven: it is asked for, and the paper is looked at in print)
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: a flag for the test to read
      ;(window as any).printAsked = 0
      window.print = () => {
        // biome-ignore lint/suspicious/noExplicitAny: a flag for the test to read
        ;(window as any).printAsked++
      }
    })

    await page.locator('#print-button').click()
    await expect(page.locator('setlist-print-dialog')).toContainText('Every part of every song')
    await page.locator('setlist-print-dialog button.primary').click()
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { printAsked: number }).printAsked))
      .toBe(1)

    await page.emulateMedia({ media: 'print', colorScheme: 'dark' })
    const paper = page.locator('setlist-print')
    await expect(paper.locator('section.song')).toHaveCount(3)
    await expect(paper.locator('h1')).toHaveText(['Alpha Song', 'Bravo Song', 'Charlie Song'])
    await expect(paper.locator('.meta').first()).toHaveText('Key - G')
    const look = await paper.evaluate(element => {
      const style = getComputedStyle(element)
      return { background: style.backgroundColor, color: style.color, scheme: style.colorScheme }
    })
    expect(look).toEqual({
      background: 'rgb(255, 255, 255)',
      color: 'rgb(0, 0, 0)',
      scheme: 'light',
    })
    // (the app, its header and the dialog are not on the paper)
    await expect(page.locator('#app-header')).toBeHidden()
    await expect(page.locator('.app-container')).toBeHidden()

    const pdf = await page.pdf({ preferCSSPageSize: true })
    const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []
    expect(pages.length).toBeGreaterThanOrEqual(3)
  })
})
