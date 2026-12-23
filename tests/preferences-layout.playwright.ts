// Preferences at the largest text on the narrowest phone, where a row or a button would overflow first
// (tests/mobile-layout.playwright.ts has the page at the usual text size).
import { expect, openApp, test } from './fixtures.ts'

test('Preferences fits the narrowest phone at the largest text, with every row big enough to tap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openApp(page, '/')
  await page.evaluate(() => localStorage.setItem('font-scale', '1.5'))
  await page.goto('/preferences')
  const preferences = page.locator('app-preferences')
  // Custom has the most rows
  await preferences.locator('input[value="custom"]').click()
  await expect(preferences.locator('#toggle-pitch')).toBeVisible()

  const rows = await preferences.evaluate(element => {
    const found: { what: string; height: number; over: number }[] = []
    const walk = (root: ParentNode) => {
      for (const each of root.querySelectorAll<HTMLElement>('*')) {
        if (each.matches('.setting, .radio-option, button') && each.offsetWidth > 0)
          found.push({
            what: `${each.className} "${(each.textContent ?? '').trim().slice(0, 30)}"`,
            height: each.offsetHeight,
            over: each.scrollWidth - each.clientWidth,
          })
        if (each.shadowRoot) walk(each.shadowRoot)
      }
    }
    if (element.shadowRoot) walk(element.shadowRoot)
    return found
  })
  expect(rows.length).toBeGreaterThan(20)
  expect(rows.filter(row => row.over > 0)).toEqual([])
  expect(rows.filter(row => row.height < 44)).toEqual([])
})
