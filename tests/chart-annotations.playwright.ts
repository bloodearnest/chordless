// Annotations on a chart (docs/ANNOTATIONS.md): made in edit mode by holding a line, kept as the
// editor says (this setlist or the song, just the user or the team), and drawn when not editing.
// How they are laid out is in chart-annotations-display.test.ts; where they are kept in annotation-store.node.test.ts.

import type { Page } from '@playwright/test'
import { enterEditMode, expect, fromDB, hold, openSeededSong, seedSong, test } from './fixtures.ts'
import { must } from './must.ts'

const SETLIST = 'annotations-setlist'

async function openSong(page: Page) {
  await seedSong(page, { setlistId: SETLIST })
  await openSeededSong(page, SETLIST)
}

/** The first line that has these words */
const line = (page: Page, text: string) =>
  page.locator('song-section .chord-line', { hasText: text }).first()
const lyrics = (page: Page, text: string) =>
  page.locator('song-section .lyrics', { hasText: text }).first()
const holdLine = (page: Page, text: string) => hold(lyrics(page, text), editor(page))

const editor = (page: Page) => page.locator('annotation-editor dialog')
const shownAnnotations = (page: Page) => page.locator('song-section .annotation')

async function writeAnnotation(page: Page, words: string) {
  await expect(editor(page)).toBeVisible()
  await editor(page).getByLabel('Annotation text').fill(words)
}

test.describe('Annotations on a chart', () => {
  test('an annotation is made by holding a line in edit mode, and is just the user’s, for this setlist', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)
    await holdLine(page, 'grace')
    await writeAnnotation(page, 'softly')
    await expect(editor(page).getByLabel('Just me')).toBeChecked()
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(editor(page)).toBeHidden()

    await expect(shownAnnotations(page)).toHaveText(['softly'])
    // Past the end of the words, level with the chords (it is placed a frame after it is drawn), and not in the setlist that is shared
    await expect(async () => {
      const words = must(await line(page, 'grace').locator('.lyrics').last().boundingBox())
      const chord = must(await line(page, 'grace').locator('chord-display').last().boundingBox())
      const annotation = must(await shownAnnotations(page).first().boundingBox())
      expect(annotation.x).toBeGreaterThanOrEqual(words.x + words.width)
      expect(
        Math.abs(annotation.y + annotation.height / 2 - (chord.y + chord.height / 2))
      ).toBeLessThan(6)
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

  test('holding a line does nothing outside edit mode, and a tap or a swipe nothing in it', async ({
    page,
  }) => {
    await openSong(page)
    const held = async (moved = 0) => {
      await lyrics(page, 'grace').hover()
      const box = must(await lyrics(page, 'grace').boundingBox())
      await page.mouse.down()
      if (moved) await page.mouse.move(box.x + box.width / 2 + moved, box.y + 4, { steps: 4 })
      await page.waitForTimeout(700)
      await page.mouse.up()
      await expect(editor(page)).toBeHidden()
    }
    await held()
    await enterEditMode(page)
    await lyrics(page, 'grace').click()
    await expect(editor(page)).toBeHidden()
    await held(60)
  })

  test('an annotation for everyone is in the setlist, and one just for the user is not', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)

    await holdLine(page, 'Amazing')
    await writeAnnotation(page, 'every time')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    let setlist = await fromDB(page, 'getSetlist', SETLIST)
    expect(setlist.songs[0].annotations).toBe(undefined)

    await holdLine(page, 'grace')
    await writeAnnotation(page, 'band drops')
    await editor(page).getByText('Everyone', { exact: true }).click()
    await editor(page).getByRole('button', { name: 'Done' }).click()
    setlist = await fromDB(page, 'getSetlist', SETLIST)
    expect(setlist.songs[0].annotations).toHaveLength(1)
    expect(setlist.songs[0].annotations[0].body.text).toBe('band drops')
    await expect(shownAnnotations(page)).toHaveText(['band drops', 'every time'])
    // (the one for everyone is drawn as shared)
    await expect(shownAnnotations(page).nth(0)).toHaveClass(/shared/)
    await expect(shownAnnotations(page).nth(1)).not.toHaveClass(/shared/)
  })

  test('an annotation is changed by tapping it, and deleting it can be undone', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)
    await holdLine(page, 'grace')
    await writeAnnotation(page, 'softly')
    await editor(page).getByRole('button', { name: 'Done' }).click()

    await hold(shownAnnotations(page).first(), editor(page))
    await expect(editor(page).getByLabel('Annotation text')).toHaveValue('softly')
    await editor(page).getByLabel('Annotation text').fill('very softly')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(shownAnnotations(page)).toHaveText(['very softly'])

    await hold(shownAnnotations(page).first(), editor(page))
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
      await holdLine(page, 'grace')
      await writeAnnotation(page, 'softly')
      await editor(page).getByRole('button', { name: 'Done' }).click()
      await hold(shownAnnotations(page).first(), editor(page))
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

  test('an annotation stays on its line when the chart is fixed, even after several fixes', async ({
    page,
  }) => {
    await openSong(page)
    await enterEditMode(page)
    await holdLine(page, 'grace')
    await writeAnnotation(page, 'softly')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(shownAnnotations(page)).toHaveText(['softly'])

    const fix = (change: string) =>
      page.evaluate(
        async change => {
          const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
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

    await expect(
      page.locator('song-section .chord-line', { has: page.locator('.annotation') })
    ).toContainText(/Amazing[\s\S]*grace,[\s\S]*oh[\s\S]*grace/)
  })

  test('an annotation that is over the words of its line is held anywhere along it to change it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 700 })
    await openSong(page)
    await page.evaluate(async () => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const chart = await db.getChordPro('chordpro-info-test')
      if (!chart) throw new Error('no chart')
      await db.saveChordPro({
        ...chart,
        content: chart.content.replace(
          '[G]Amazing [C]grace',
          '[G]Amazing grace how sweet the sound that saved'
        ),
      })
    })
    await page.reload()
    await enterEditMode(page)
    await holdLine(page, 'Amazing')
    await writeAnnotation(page, 'softly at first')
    await editor(page).getByRole('button', { name: 'Done' }).click()
    await expect(editor(page)).toBeHidden()
    await page.waitForTimeout(300)

    // there is no room for it past the words, so it is over them, after the chord
    const box = must(await shownAnnotations(page).first().boundingBox())
    await hold(shownAnnotations(page).first(), editor(page), {
      x: box.width * 0.9,
      y: box.height / 2,
    })
    await expect(editor(page).getByLabel('Annotation text')).toHaveValue('softly at first')
    await editor(page).getByRole('button', { name: 'Delete' }).click()
    await expect(shownAnnotations(page)).toHaveCount(0)
  })
})
