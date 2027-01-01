// The structure viewer (docs/RECONCILE.md, "The structure viewer"): the order a song is sung in, in its corner while it scrolls, and
// the way to a section. A list on a tablet, a button that opens it on a phone
import { enterEditMode, expect, openPrintDialog, seedSetlist, test } from './fixtures.ts'

/** Alpha as a hymn of three verses and a refrain (Blessed Assurance, F. Crosby, 1873), with the structure a person gave it (its steps, by place in the chart) */
async function openHymn(page, order = [0, 1, 2, 1, 3, 1, 1]) {
  const url = await seedSetlist(page)
  await page.evaluate(
    async steps => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const parts = [
        [
          'Verse 1',
          '[G]Blessed assurance, [C]Jesus is [G]mine\n[G]O what a foretaste of [A]glory di[D]vine\n[G]Heir of salvation, [C]purchase of [G]God\n[C]Born of His Spirit, [D]washed in His [G]blood',
        ],
        [
          'Chorus',
          '[G]This is my story, [C]this is my [G]song\n[G]Praising my Saviour [A]all the day [D]long\n[G]This is my story, [C]this is my [G]song\n[C]Praising my Saviour [D]all the day [G]long',
        ],
        [
          'Verse 2',
          '[G]Perfect submission, [C]perfect de[G]light\n[G]Visions of rapture now [A]burst on my [D]sight\n[G]Angels descending [C]bring from a[G]bove\n[C]Echoes of mercy, [D]whispers of [G]love',
        ],
        [
          'Verse 3',
          '[G]Perfect submission, [C]all is at [G]rest\n[G]I in my Saviour am [A]happy and [D]blest\n[G]Watching and waiting, [C]looking a[G]bove\n[C]Filled with His goodness, [D]lost in His [G]love',
        ],
      ] as const
      await db.saveChordPro({
        id: 'chordpro-alphasong',
        content: `{title: Alpha Song}\n{key: G}\n${parts.map(([name, lines]) => `\n{comment: ${name}}\n${lines}`).join('\n')}`,
        contentHash: 'hymn',
        lastModified: Date.now(),
      })
      await db.updateSong('song-alphasong', song => {
        song.form = {
          v: 3,
          made: { chart: 'c', sheet: null, by: 8 },
          sections: parts.map(([name], at) => ({
            id: `section-${at}`,
            kind: name.toLowerCase().replace(/ \d+$/, ''),
            name,
            words: true,
            chart: [{ id: `p${at}`, label: name, at: [at], relation: 'first' }],
            sheet: [],
          })),
          unplaced: [],
          structures: {
            sheet: null,
            chart: { steps: ['p0', 'p1', 'p2', 'p3'] },
            edited: { steps },
          },
          default: { structure: 'edited', by: 'person' },
          split: null,
        }
      })
    },
    order.map(at => `p${at}`)
  )
  await page.goto(url)
  await expect(page.locator('#app-header')).toContainText(/11 Oct/)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#app-header')).toContainText('Alpha Song')
}

const labels = page =>
  page.locator('#song-0 song-section').evaluateAll(all => all.map(each => each.dataset.label))
/** The least width, and the heights, of what can be tapped to go to a section: wide enough for a finger, and close together */
const targets = viewer =>
  viewer.locator('li button').evaluateAll(all => {
    const boxes = all.map(each => each.getBoundingClientRect())
    return {
      wide: Math.min(...boxes.map(box => box.width)) >= 44,
      heights: [...new Set(boxes.map(box => Math.round(box.height)))],
    }
  })
const CLOSE = { wide: true, heights: [28] }
/** How far down the screen something is */
const top = async locator => (await locator.boundingBox())?.y as number

test('on a tablet the order is listed beside the song, stays as it scrolls, and goes to a section', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 500 })
  await openHymn(page)
  const viewer = page.locator('#song-0 structure-viewer')
  await expect(viewer.getByRole('listitem')).toHaveText(['V1', 'C', 'V2', 'C', 'V3', 'C×2'])
  await expect(viewer.getByRole('button', { name: 'Song structure' })).toBeHidden()
  expect(await labels(page)).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Verse 3'])

  expect(await targets(viewer)).toEqual(CLOSE)

  const list = viewer.getByRole('list')
  const at = await top(list)
  const song = page.locator('#song-0')
  await viewer.getByRole('button', { name: 'Verse 2' }).click()
  const verse = song.locator('song-section[data-label="Verse 2"]')
  await expect
    .poll(async () => Math.abs((await top(verse)) - (await top(song))))
    .toBeLessThanOrEqual(2)
  expect(Math.abs((await top(list)) - at)).toBeLessThanOrEqual(1)

  // (not over the controls of edit mode)
  await enterEditMode(page)
  await expect(viewer).toBeHidden()
})

test('its text keeps its proportion to the lyrics, on a phone, on a tablet and at a larger text size', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openHymn(page)
  const size = (selector: string) =>
    page
      .locator(`#song-0 ${selector}`)
      .first()
      .evaluate(each => Number.parseFloat(getComputedStyle(each).fontSize))
  const proportion = async () =>
    (await size('structure-viewer li button')) / (await size('song-section .lyrics'))
  expect(await proportion()).toBeCloseTo(0.7, 2)
  const onPhone = await size('structure-viewer li button')

  await page.setViewportSize({ width: 1180, height: 820 })
  expect(await proportion()).toBeCloseTo(0.7, 2)
  const onTablet = await size('structure-viewer li button')
  // (less than on a real one: with a mouse, the app is in a frame as wide as a tablet held upright)
  expect(onTablet).toBeGreaterThan(onPhone * 1.2)

  await page.evaluate(() => document.documentElement.style.setProperty('--font-scale', '1.3'))
  expect(await proportion()).toBeCloseTo(0.7, 2)
  expect(await size('structure-viewer li button')).toBeCloseTo(onTablet * 1.3, 1)
})

test('on a 320px phone a button in the corner opens the order, which stays open until it closes it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openHymn(page)
  const viewer = page.locator('#song-0 structure-viewer')
  const list = viewer.getByRole('list')
  await expect(list).toBeHidden()
  const button = viewer.getByRole('button', { name: 'Song structure' })
  const header = page.locator('#app-header')
  // (under the header, not behind it)
  const under = async () =>
    (await top(button)) - (await top(header)) - ((await header.boundingBox())?.height ?? 0)
  await expect.poll(under).toBeGreaterThanOrEqual(0)
  expect(await under()).toBeLessThan(16)

  // (narrower than a finger, but touched a little beside it too)
  const box = await button.boundingBox()
  await page.mouse.click((box?.x ?? 0) - 6, (box?.y ?? 0) + 20)
  await expect(list).toBeVisible()
  expect(await targets(viewer)).toEqual(CLOSE)
  // (a touch on the words, a scroll and a tap on a section leave it open, and so does opening the page again)
  await page
    .locator('#song-0 song-section')
    .first()
    .click({ position: { x: 5, y: 60 } })
  await page.locator('#song-0').evaluate(song => song.scrollBy(0, 200))
  await list.getByRole('button', { name: 'Verse 3' }).click()
  await expect(page.locator('#song-0 song-section[data-label="Verse 3"]')).toBeInViewport({
    ratio: 0.9,
  })
  // (it has moved up with the header, as far as the top of the screen, and moves down with it)
  await expect(header).toHaveAttribute('tucked', '')
  await expect.poll(() => top(button)).toBeLessThan(16)
  expect(await top(button)).toBeGreaterThanOrEqual(0)
  await expect(list).toBeInViewport({ ratio: 1 })
  await page.locator('#song-0').evaluate(song => song.scrollTo({ top: 0, behavior: 'instant' }))
  await expect.poll(under).toBeGreaterThanOrEqual(0)
  expect(await under()).toBeLessThan(16)
  await expect(list).toBeInViewport({ ratio: 1 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBeLessThanOrEqual(0)

  await page.reload()
  await expect(list).toBeVisible()
  await button.click()
  await expect(list).toBeHidden()
})

test('on a phone on its side a long order scrolls by itself, and fades where there is more', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 340 })
  await openHymn(page, [0, 1, 2, 1, 3, 1, 0, 1, 2, 1, 3, 1])
  const list = page.locator('#song-0 structure-viewer').getByRole('list')
  await expect(list).toHaveClass('below')
  // (clear of the media player, and as tall as that leaves room for)
  const box = await list.boundingBox()
  const gap = (await top(page.locator('media-player'))) - (box?.y ?? 0) - (box?.height ?? 0)
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThan(24)

  await list.hover()
  // (hovering can move the song a little, to bring the list all into view: it is the wheel that must not)
  const scrolled = () => page.locator('#song-0').evaluate(song => song.scrollTop)
  const before = await scrolled()
  // (further than it goes: the song does not take the rest)
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 200)
  await expect(list).toHaveClass('above')
  await expect(list.getByRole('listitem').last()).toBeInViewport({ ratio: 1 })
  expect(await scrolled()).toBe(before)
})

test('a leader’s own order moves the song’s sections and hides the rest, which edit mode has, and the paper has last', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await openHymn(page)
  await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const db = await openDefaultSpace()
    await db.updateSetlist('seeded-setlist', setlist => {
      setlist.songs[0].structure = { steps: ['p2', 'p1', 'p1'], from: 'edited', edited: true }
    })
  })
  await page.reload()
  await expect(page.locator('#app-header')).toContainText('Alpha Song')
  const sections = page.locator('#song-0 song-section')
  const titles = sections.locator('.section-title')
  await expect(titles.filter({ visible: true })).toHaveText(['Verse 2', 'Chorus'])

  await enterEditMode(page)
  await expect(titles.filter({ visible: true })).toHaveText([
    'Verse 2',
    'Chorus',
    'Verse 1',
    'Verse 3',
  ])

  // (printed from the setlist's overview)
  await page.goto('/setlist/seeded-setlist')
  await page.evaluate(() => {
    window.print = () => undefined
  })
  await openPrintDialog(page)
  const dialog = page.locator('setlist-print-dialog')
  await expect(dialog.getByLabel('Include sections that are not sung')).toBeChecked()
  // (the choice is one more line: the dialog still does not scroll on the smallest phone that runs iOS 17)
  const over = await dialog.evaluate(element => {
    const body = element.shadowRoot
      ?.querySelector('app-modal')
      ?.shadowRoot?.querySelector('.modal-body') as HTMLElement
    return [body.scrollWidth - body.clientWidth, body.scrollHeight - body.clientHeight]
  })
  expect(Math.max(...over)).toBeLessThanOrEqual(0)
  await dialog.locator('button.primary').click()
  const chart = page.locator('setlist-print section[data-song-index="0"] song-display')
  await expect(chart).toBeAttached()
  await page.emulateMedia({ media: 'print' })
  await expect(chart.locator('h2')).toHaveText('Not sung')
  const look = await chart.evaluate(element =>
    [...(element.shadowRoot?.querySelectorAll<HTMLElement>('song-section') ?? [])].map(section => {
      const words = section.shadowRoot?.querySelector('.lyrics') as HTMLElement
      const { fontStyle, color } = getComputedStyle(words)
      return [section.dataset.label, fontStyle, color]
    })
  )
  expect(look).toEqual([
    ['Verse 2', 'normal', 'rgb(0, 0, 0)'],
    ['Chorus', 'normal', 'rgb(0, 0, 0)'],
    ['Verse 1', 'italic', 'rgb(85, 85, 85)'],
    ['Verse 3', 'italic', 'rgb(85, 85, 85)'],
  ])
})

for (const [device, viewport] of [
  ['tablet', { width: 768, height: 500 }],
  ['phone', { width: 320, height: 568 }],
] as const)
  test(`in the library, on a ${device}, the order is beside the song too, and goes to a section`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await openHymn(page)
    await page.goto('/songs/song-alphasong')
    const song = page.locator('#library-song-content')
    const viewer = song.locator('structure-viewer')
    const open = viewer.getByRole('button', { name: 'Song structure' })
    if (device === 'phone') await open.click()
    else await expect(open).toBeHidden()
    await expect(viewer.getByRole('listitem')).toHaveText(['V1', 'C', 'V2', 'C', 'V3', 'C×2'])

    const list = viewer.getByRole('list')
    const at = await top(list)
    await viewer.getByRole('button', { name: 'Verse 2' }).click()
    const verse = song.locator('song-section[data-label="Verse 2"]')
    await expect
      .poll(async () => Math.abs((await top(verse)) - (await top(song))))
      .toBeLessThanOrEqual(2)
    expect(Math.abs((await top(list)) - at)).toBeLessThanOrEqual(1)
    // (it is over the song, and makes nothing scroll sideways)
    expect(await song.evaluate(each => each.scrollWidth - each.clientWidth)).toBe(0)

    await enterEditMode(page, '#library-app-header')
    await expect(viewer).toBeHidden()
  })
