// Printing a setlist (docs/PRINTING.md): the print button opens the choices, printing puts the songs on paper (each on its own
// page, in light colours whatever the theme), and the rest of the app is not on the paper.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test.describe('Printing a setlist', () => {
  test('puts each song on a page of its own, in light colours, and nothing else', async ({
    page,
    browserName,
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

    // (a reader's tints and colours are for the screen: none is on the paper)
    await page.evaluate(() => {
      const style = document.documentElement.style
      for (const name of [
        'chord-tint-bg',
        'chord-tint-ink',
        'annotation-tint-bg',
        'annotation-tint-ink',
      ])
        style.setProperty(`--${name}`, 'yellow')
      style.setProperty('--chord-color', 'red')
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
    // (a short song's notice is at the foot of its page, not just under its last line)
    const foot = await paper.evaluate(element => {
      const song = element.shadowRoot?.querySelector('section[data-song-index="1"]')
      const notice = song?.querySelector('.notice')?.getBoundingClientRect()
      return { bottom: notice?.bottom ?? 0, page: window.innerHeight }
    })
    expect(foot.page - foot.bottom).toBeLessThan(40)
    const tints = await paper.evaluate(element => {
      const style = getComputedStyle(element)
      return [
        '--chord-tint-bg',
        '--chord-tint-ink',
        '--annotation-tint-bg',
        '--annotation-tint-ink',
      ].map(name => style.getPropertyValue(name).trim())
    })
    expect(tints).toEqual(['', '', '', ''])
    const chord = (element: Element) =>
      getComputedStyle(element).getPropertyValue('--chord-color').trim()
    expect(await paper.evaluate(chord)).not.toBe('red')
    expect(await paper.evaluate(chord)).not.toBe('#000')
    // (the app, its header and the dialog are not on the paper)
    await expect(page.locator('#app-header')).toBeHidden()
    await expect(page.locator('.app-container')).toBeHidden()

    // (only Chromium can make a PDF: the layout checks above are the ones the other engines run)
    if (browserName === 'chromium') {
      const pdf = await page.pdf({ preferCSSPageSize: true })
      const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []
      expect(pages.length).toBeGreaterThanOrEqual(3)
    }
  })

  test('black and white makes every colour black, and is asked for in the dialog', async ({
    page,
  }) => {
    await openApp(page, '/')
    await seedSetlist(page)
    await page.goto('/setlist/seeded-setlist')
    await page.evaluate(() => {
      window.print = () => {}
    })
    await page.locator('#print-button').click()
    await page.locator('setlist-print-dialog input[type=checkbox]').check()
    await page.locator('setlist-print-dialog button.primary').click()
    await expect(page.locator('setlist-print')).toHaveAttribute('black-and-white', '')
    await page.emulateMedia({ media: 'print' })
    const colours = await page.locator('setlist-print').evaluate(element => {
      const style = getComputedStyle(element)
      return ['--chord-color', '--annotation-private-color', '--text-secondary'].map(name =>
        style.getPropertyValue(name).trim()
      )
    })
    expect(colours).toEqual(['#000', '#000', '#000'])
  })
})
