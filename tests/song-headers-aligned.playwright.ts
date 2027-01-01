// A song's header and margins are the same in a setlist and in the library (the owner, 2026-12-30: docs/SETLIST_PAGE_LIT.md)
import { enterEditMode, expect, seedSetlist, test } from './fixtures.ts'

/** Where the parts that both have are, and how they are written; the top row's key is beside buttons that only one has */
const layout = (page, header: string, song: string) =>
  page.evaluate(
    ([header, song]) => {
      const box = (element: Element | null | undefined) => {
        const { x, y, width, height } = (element as Element).getBoundingClientRect()
        return [x, y, width, height].map(Math.round)
      }
      const bar = document.querySelector(header) as Element
      const said = bar.querySelector('musical-metadata-display') as Element
      const key = said.shadowRoot?.querySelector('.meta-value') as Element
      const { fontSize, fontWeight } = getComputedStyle(key)
      const [, y, width, height] = box(said)
      const display = document.querySelector(`${song} song-display`)
      return {
        header: box(bar),
        title: box(bar.shadowRoot?.querySelector('.title')).slice(0, 2),
        key: { text: said.shadowRoot?.textContent?.replace(/\s+/g, ' ').trim(), y, width, height, fontSize, fontWeight },
        chart: box(display?.shadowRoot?.querySelector('song-section')),
      } // biome-ignore format: one line for the key
    },
    [header, song]
  )

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 1024, height: 768 },
])
  test(`a song looks the same in a setlist and in the library, ${viewport.width}px wide`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    const url = await seedSetlist(page)
    const places = [
      { url: `${url}/song/1`, header: '#app-header', song: '#song-1' },
      {
        url: '/songs/song-bravosong',
        header: '#library-app-header',
        song: '#library-song-content',
      },
    ]
    const seen: object[] = []
    for (const { url, header, song } of places) {
      await page.goto(url)
      await expect(page.locator(`${header} musical-metadata-display`)).toContainText('Key: D')
      await expect(page.locator(`${song} song-section`).first()).toBeInViewport()
      // (the title fades in, and the library slides to its song)
      await page.waitForTimeout(700)
      const plain = await layout(page, header, song)
      await enterEditMode(page, header)
      await expect(page.locator(`${header} song-bar`)).toBeVisible()
      // (in edit mode a setlist's has the tempo to set too, which the library does not change)
      const { key, ...editing } = await layout(page, header, song)
      const { text, width, ...place } = key
      expect(text).toMatch(/^Key: D/)
      expect(width).toBeGreaterThan(0)
      seen.push({ plain, editing: { ...editing, place } })
    }
    expect(seen[1]).toEqual(seen[0])
  })
