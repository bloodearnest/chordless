// The structure viewer (docs/RECONCILE.md, "The structure viewer"): the order a song is sung in, in its corner while it scrolls, and
// the way to a section. A list on a tablet, a button that opens it on a phone
import { enterEditMode, expect, seedSetlist, test } from './fixtures.ts'

/** Alpha as a hymn of three verses and a refrain (Blessed Assurance, F. Crosby, 1873), with the structure a person gave it */
async function openHymn(page) {
  const url = await seedSetlist(page)
  await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/all-spaces.ts')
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
          edited: { steps: ['p0', 'p1', 'p2', 'p1', 'p3', 'p1', 'p1'] },
        },
        default: { structure: 'edited', by: 'person' },
        split: null,
      }
    })
    localStorage.setItem('structure-viewer', '1')
  })
  await page.goto(url)
  await expect(page.locator('#app-header')).toContainText(/11 Oct/)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#app-header')).toContainText('Alpha Song')
}

const labels = page =>
  page.locator('#song-0 song-section').evaluateAll(all => all.map(each => each.dataset.label))
/** The smallest side of what can be tapped to go to a section */
const smallestTarget = viewer =>
  viewer
    .locator('li button')
    .evaluateAll(all =>
      Math.min(
        ...all.map(each => each.getBoundingClientRect()).flatMap(box => [box.width, box.height])
      )
    )
/** How far down the screen something is */
const top = async locator => (await locator.boundingBox())?.y as number

test('on a tablet the order is listed beside the song, stays as it scrolls, and goes to a section', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 500 })
  await openHymn(page)
  const viewer = page.locator('#song-0 structure-viewer')
  await expect(viewer.getByRole('listitem')).toHaveText(['V1', 'C', 'V2', 'C', 'V3', 'C ×2'])
  await expect(viewer.getByRole('button', { name: 'Song structure' })).toBeHidden()
  expect(await labels(page)).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Verse 3'])

  expect(await smallestTarget(viewer)).toBeGreaterThanOrEqual(44)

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

test('on a 320px phone a button in the corner opens the order, which closes when a section is chosen', async ({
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
  expect(await smallestTarget(viewer)).toBeGreaterThanOrEqual(44)
  await page
    .locator('#song-0 song-section')
    .first()
    .click({ position: { x: 5, y: 60 } })
  await expect(list).toBeHidden()
  await button.click()
  await list.getByRole('button', { name: 'Verse 3' }).click()
  await expect(list).toBeHidden()
  await expect(page.locator('#song-0 song-section[data-label="Verse 3"]')).toBeInViewport({
    ratio: 0.9,
  })
  await expect(button).toBeInViewport()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBeLessThanOrEqual(0)
})
