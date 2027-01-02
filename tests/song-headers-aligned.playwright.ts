// A song's header and margins are the same in a setlist and in the library (the owner, 2026-12-30: docs/SETLIST_PAGE_LIT.md)
import type { ChordProRecord } from '../src/js/data-types.ts'
import { enterEditMode, expect, openSeededSong, seedSetlist, seedSong, test } from './fixtures.ts'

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

for (const width of [375, 768, 820, 1024, 1366])
  test(`what a song is played in has one line, in the same place in edit mode, and a long title is cut short for it, ${width}px wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await seedSong(page, { setlistId: 'long-title' })
    await page.evaluate(async () => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const chart = (await db.getChordPro('chordpro-info-test')) as ChordProRecord
      await db.saveChordPro({
        ...chart,
        content: chart.content
          .replace(
            'Info Test Song',
            'Info Test Song (With Far More Words in Its Title Than There Is Ever Room for Here)'
          )
          .replace('{key: G}', '{key: G}\n{tempo: 124}\n{time: 4/4}'),
      })
    })
    await page.evaluate(() => localStorage.setItem('enable_capo', 'true'))
    await openSeededSong(page, 'long-title')
    const shown = page.locator('#musical-metadata')
    await enterEditMode(page)
    await shown.getByRole('button', { name: /^Capo/ }).click()
    await page.locator('#capo-selector').getByRole('option', { name: /^5\b/ }).click()
    /** Where each thing said is: the same, to read and in edit mode (but on a phone the row is taller with buttons in it, so lower) */
    const places = () =>
      shown.locator('.meta-value').evaluateAll(
        (values, isPhone) =>
          values.map(each => {
            const { x, y } = each.getBoundingClientRect()
            return [
              each.parentElement?.textContent?.replace(/\s+/g, ' ').trim(),
              Math.round(x),
              isPhone || Math.round(y),
            ]
          }),
        width < 768
      )
    const check = async () => {
      const tops = await shown
        .locator('.meta-item')
        .evaluateAll(items =>
          items.map(each =>
            Math.round(each.getBoundingClientRect().y + each.getBoundingClientRect().height / 2)
          )
        )
      expect(tops.length).toBeGreaterThan(2)
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(3)
      const title = page.locator('#app-header .title')
      expect((await title.boundingBox())?.width).toBeGreaterThan(90)
      // (a phone has a shorter title)
      const words = title.locator('.wide')
      if (width >= 768)
        expect(await words.evaluate(each => each.scrollWidth - each.clientWidth)).toBeGreaterThan(0)
    }
    await check()
    const editing = await places()
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    await expect(shown.getByRole('button')).toHaveCount(0)
    await check()
    expect(await places()).toEqual(editing)
  })
