// Annotations on a chart (docs/ANNOTATIONS.md): made in edit mode by pressing and holding a word, kept as the
// editor says (this setlist or the song, just the user or the team), and drawn when not editing.
// How they are laid out is in chart-annotations-display.test.ts; where they are kept in annotation-store.node.test.ts.

import type { Page } from '@playwright/test'
import { enterEditMode, expect, fromDB, seedSong, test } from './fixtures.ts'
import { must } from './must.ts'

const SETLIST = 'annotations-setlist'

async function openSong(page: Page) {
  await seedSong(page, { setlistId: SETLIST })
  await page.goto(`/setlist/${SETLIST}`)
  await page.locator('setlist-overview song-card').first().click()
  await expect(page.locator('#app-header')).toContainText('Info Test Song')
}

const word = (page: Page, text: string) =>
  page.locator('song-section .chord-segment', { hasText: text }).first()

/**
 * Press and hold in the middle of a word, as a finger or a held mouse button would, until the editor opens. The app opens the
 * editor after HOLD_MS (500) by a timer in the page, which a page busy under a full run can fire late, after the button is up,
 * and then nothing opens; and a layout still fitting the text to the screen (a resized window) moves the word after it is
 * measured, so the press lands where it was. So the word is measured once it has stopped moving, the hold is well past the
 * timer, and a hold that opens nothing is made again (it failed both ways in full runs, and never alone).
 */
async function hold(page: Page, text: string, expectOpen = true) {
  for (let attempt = 0; attempt < 4; attempt++) {
    let before = ''
    await expect
      .poll(
        async () => {
          const now = JSON.stringify(await word(page, text).boundingBox())
          const still = now === before
          before = now
          return still
        },
        { intervals: [150], message: `${text} to stop moving` }
      )
      .toBe(true)
    const box = await word(page, text).boundingBox()
    if (!box) throw new Error(`No ${text}`)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 4)
    await page.mouse.down()
    await page.waitForTimeout(1500)
    await page.mouse.up()
    if (!expectOpen) return
    try {
      await expect(editor(page)).toBeVisible({ timeout: 1500 })
      return
    } catch {
      // (nothing opened: measure the word again, and hold it again)
    }
  }
}

const editor = (page: Page) => page.locator('annotation-editor dialog')
const shownAnnotations = (page: Page) => page.locator('song-section .annotation')

async function writeAnnotation(page: Page, words: string) {
  await expect(editor(page)).toBeVisible()
  await editor(page).getByLabel('Annotation text').fill(words)
}

test.describe('Annotations on a chart', () => {
  test('an annotation is made by holding a word in edit mode, and is just the user’s, for this setlist', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)
    await hold(page, 'grace')
    await writeAnnotation(page, 'softly')
    await expect(editor(page).getByLabel('Just me')).toBeChecked()
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(editor(page)).toBeHidden()

    await expect(shownAnnotations(page)).toHaveText(['softly'])
    // On the chord row, level with the chord at its word and just after it, over the word, and not in the setlist that is shared
    // (it is placed a frame after it is drawn)
    await expect(async () => {
      const wordBox = must(await word(page, 'grace').locator('.lyrics').boundingBox())
      const chordBox = must(await word(page, 'grace').locator('.chord chord-display').boundingBox())
      const annotationBox = must(await shownAnnotations(page).first().boundingBox())
      expect(annotationBox.y).toBeLessThan(wordBox.y)
      expect(annotationBox.y).toBeGreaterThanOrEqual(chordBox.y - 4)
      expect(annotationBox.y + annotationBox.height).toBeLessThanOrEqual(wordBox.y + 4)
      expect(annotationBox.x).toBeGreaterThanOrEqual(chordBox.x + chordBox.width - 8)
    }).toPass()
    const setlist = await fromDB(page, 'getSetlist', SETLIST)
    expect(JSON.stringify(setlist)).not.toContain('softly')
    expect(await page.evaluate(id => localStorage.getItem(`state-${id}`), SETLIST)).toContain(
      'softly'
    )

    // It is there after leaving edit mode and after a reload
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    await expect(page.locator('#app-header')).not.toHaveAttribute('edit-mode', '')
    await expect(shownAnnotations(page)).toHaveText(['softly'])
    await page.reload()
    await expect(shownAnnotations(page)).toHaveText(['softly'])
  })

  test('holding a word does nothing outside edit mode', async ({ page }) => {
    await openSong(page)
    await hold(page, 'grace', false)
    await expect(editor(page)).toBeHidden()
  })

  test('an annotation for everyone is in the setlist, and one just for the user is not', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)

    await hold(page, 'Amazing')
    await writeAnnotation(page, 'every time')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    let setlist = await fromDB(page, 'getSetlist', SETLIST)
    expect(setlist.songs[0].annotations).toBe(undefined)

    await hold(page, 'grace')
    await writeAnnotation(page, 'band drops')
    await editor(page).getByText('Everyone', { exact: true }).click()
    await editor(page).getByRole('button', { name: 'Done' }).click()
    setlist = await fromDB(page, 'getSetlist', SETLIST)
    expect(setlist.songs[0].annotations).toHaveLength(1)
    expect(setlist.songs[0].annotations[0].body.text).toBe('band drops')
    await expect(shownAnnotations(page)).toHaveText(['every time', 'band drops'])
    // (the one for everyone is drawn as shared)
    await expect(shownAnnotations(page).nth(1)).toHaveClass(/shared/)
    await expect(shownAnnotations(page).nth(0)).not.toHaveClass(/shared/)
  })

  test('an annotation is changed by tapping it, and deleting it can be undone', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)
    await hold(page, 'grace')
    await writeAnnotation(page, 'softly')
    await editor(page).getByRole('button', { name: 'Done' }).click()

    await shownAnnotations(page).first().click()
    await expect(editor(page).getByLabel('Annotation text')).toHaveValue('softly')
    await editor(page).getByLabel('Annotation text').fill('very softly')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(shownAnnotations(page)).toHaveText(['very softly'])

    await shownAnnotations(page).first().click()
    await editor(page).getByRole('button', { name: 'Delete' }).click()
    await expect(shownAnnotations(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(shownAnnotations(page)).toHaveText(['very softly'])
  })

  for (const width of [320, 360, 390]) {
    test(`the editor fits a ${width}px wide phone, with Delete showing`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 })
      await openSong(page)
      await enterEditMode(page)
      await hold(page, 'grace')
      await writeAnnotation(page, 'softly')
      await editor(page).getByRole('button', { name: 'Done' }).click()
      await shownAnnotations(page).first().click()
      const dialog = editor(page)
      await expect(dialog.getByRole('button', { name: 'Delete' })).toBeVisible()

      const box = must(await dialog.boundingBox())
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      for (const name of ['Delete', 'Cancel', 'Done']) {
        const at = must(await dialog.getByRole('button', { name }).boundingBox())
        expect(at.x, name).toBeGreaterThanOrEqual(box.x)
        expect(at.x + at.width, name).toBeLessThanOrEqual(box.x + box.width)
        expect(at.y + at.height, name).toBeLessThanOrEqual(box.y + box.height)
      }
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    })
  }

  test('an annotation stays on its word when the chart is fixed, even after several fixes', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)
    await hold(page, 'grace')
    await writeAnnotation(page, 'softly')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(shownAnnotations(page)).toHaveText(['softly'])

    const fix = (change: string) =>
      page.evaluate(
        async change => {
          const { openDefaultSpace } = await import('/js/all-spaces.ts')
          const db = await openDefaultSpace()
          const chart = await db.getChordPro('chordpro-info-test')
          if (!chart) throw new Error('no chart')
          const [from, to] = JSON.parse(change)
          await db.saveChordPro({ ...chart, content: chart.content.replace(from, to) })
        },
        JSON.stringify(change.split('=>'))
      )

    // a line goes in above, then the line is reworded, then another goes above: each is a fix of the chart
    await fix('[G]Amazing =>[D]Something first\n[G]Amazing ')
    await page.reload()
    await expect(shownAnnotations(page)).toHaveText(['softly'])
    await fix('grace=>grace, oh grace')
    await page.reload()
    await fix('[D]Something first=>[D]Something first\n[C]And one more')
    await page.reload()

    // (on the chord row, so over the word's lyrics, which are below it)
    await expect(async () => {
      const annotation = must(await shownAnnotations(page).first().boundingBox())
      const segment = page.locator('song-section .chord-segment', { hasText: 'grace,' }).first()
      const word = must(await segment.boundingBox())
      const lyrics = must(await segment.locator('.lyrics').boundingBox())
      expect(Math.abs(annotation.x - word.x)).toBeLessThan(60)
      // (its middle is above the lyrics: its box can end a pixel below theirs top, as the handwriting's line box differs by browser)
      expect(annotation.y + annotation.height / 2).toBeLessThan(lyrics.y)
    }).toPass()
  })

  test('an annotation that runs over the words after it is tapped anywhere along it to change it', async ({
    page,
  }) => {
    await openSong(page)
    await page.evaluate(async () => {
      const { openDefaultSpace } = await import('/js/all-spaces.ts')
      const db = await openDefaultSpace()
      const chart = await db.getChordPro('chordpro-info-test')
      if (!chart) throw new Error('no chart')
      await db.saveChordPro({
        ...chart,
        content: chart.content.replace(
          '[G]Amazing [C]grace',
          '[G]Amazing grace how sweet the sound'
        ),
      })
    })
    await page.reload()
    await enterEditMode(page)
    await hold(page, 'Amazing')
    await writeAnnotation(page, 'runs over the words after it')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(editor(page)).toBeHidden()
    await page.waitForTimeout(300)

    // its right end is over the words that come after "Amazing", which are later in the page
    const box = must(await shownAnnotations(page).first().boundingBox())
    await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2)
    await expect(editor(page).getByLabel('Annotation text')).toHaveValue(
      'runs over the words after it'
    )
    await editor(page).getByRole('button', { name: 'Delete' }).click()
    await expect(shownAnnotations(page)).toHaveCount(0)
  })
})
