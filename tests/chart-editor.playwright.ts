// Editing a song's chart as text (docs/CHART_EDITOR.md), from its details in the library: it is a variant from then on, and can be undone.
// The editor only has its content once a chart is opened, so its fit on a phone is tested here.
import { expect, fromDB, seedSetlist, test } from './fixtures.ts'

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [1100, 800],
])
  test(`a chart is edited as text, shown, and put back, at ${width} x ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await seedSetlist(page)
    await page.goto('/songs/song-bravosong?versions')
    const song = page.locator('song-display')
    await expect(song).toContainText('Bravo')
    await page.getByRole('button', { name: 'Edit chart' }).click()
    const question = page.locator('song-editor app-modal[open]')
    await question.getByRole('radio', { name: 'Making a new version' }).check()
    await question.getByRole('button', { name: 'Next' }).click()

    const editor = page.locator('chart-editor')
    const text = editor.getByRole('textbox', { name: 'The chart, in ChordPro' })
    await expect(text).toHaveValue(/\{title: Bravo Song\}/)
    // It fits: nothing runs off the side, and Save can be got to
    const body = editor.locator('.modal-body')
    expect(await body.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    const button = editor.getByRole('button', { name: 'Save as a new version' })
    // (nor does it scroll, on the smallest phone that runs iOS 17)
    if (width >= 375)
      expect(await body.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
    await button.scrollIntoViewIfNeeded()
    await expect(button).toBeInViewport()
    if (process.env.EDITOR_SHOTS)
      await page.screenshot({ path: `${process.env.EDITOR_SHOTS}/editor-${width}.png` })

    await text.fill((await text.inputValue()).replace('Bravo [G]verse', 'Bravo [Em7]refrain'))
    await editor.getByRole('textbox', { name: 'Version name' }).fill('Evening')
    await button.click()

    // The library shows the new variant, and the one it was made from is as it was
    await expect(page).toHaveURL(/\/songs\/(?!song-bravosong)[0-9A-Z]+$/)
    await expect(song).toContainText('refrain')
    const variants = await fromDB(page, 'getSongVariants', 'title-bravosong')
    expect(variants.map(({ variantLabel }) => variantLabel)).toContain('Evening')

    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page).toHaveURL(/\/songs\/song-bravosong$/)
    await expect(song).not.toContainText('refrain')
  })
