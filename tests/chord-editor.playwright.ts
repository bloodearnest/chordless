// Changing chords on a song's lead sheet (docs/CHART_EDITOR.md, "Changing chords"): pressed in edit mode on the chart and in the bar grid, shown at
// once in every form, saved as a variant that the setlist plays, and undone. What is asked and the saving are measured on a phone here.
import type { Page } from '@playwright/test'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { enterEditMode, expect, fromDB, hold, openApp, test } from './fixtures.ts'
import { measure, melodyOf } from './score-build.ts'

const sheet = melodyOf(null, [
  measure(1, ['r:4'], {
    section: 'INTRO',
    chords: [
      [0, 'G'],
      [2, 'C'],
    ],
  }),
  measure(2, ['G4:1:Morn-', 'A4:1:ing', 'B4:1:light', 'G4:1:comes'], {
    section: 'VERSE 1 & 2',
    repeatStart: true,
    barline: 'repeat-end',
    chords: [
      [0, 'G'],
      [2, 'D'],
    ],
  }),
  measure(3, ['B4:2:Sing', 'A4:2:out'], { section: 'CHORUS', chords: [[0, 'C']] }),
])
for (const [i, word] of ['Eve-', 'ning', 'star', 'falls'].entries()) {
  const note = sheet.measures[1]?.voices[0]?.[i]
  if (note?.kind === 'note') note.syllables[1] = word
}

/** A song made from its lead sheet, in G, in a setlist that has it in A */
async function seedSheet(page: Page): Promise<void> {
  await openApp(page, '/songs')
  const song = makeSong({
    uuid: 'sheet-song',
    // (not the id its title would give it, as a song that was merged into another has)
    id: 'title-morning-light',
    title: 'Morning Light',
    titleNormalized: 'morninglight',
    key: 'G',
    originalKey: 'G',
    importSource: 'songselect-lead-sheet',
    chordproFileId: 'chordpro-sheet',
  })
  const setlist = makeSetlist({
    id: 'sheet-setlist',
    songs: [makeEntry({ songId: song.id, songUuid: song.uuid, key: 'A' })],
  })
  await page.evaluate(
    async ({ sheet, song, setlist }) => {
      const { openDefaultSpace } = await import('/js/all-spaces.ts')
      const { sheetChart } = await import('/js/sheet-chart.ts')
      const { writeMusicXml } = await import('/js/score-musicxml.ts')
      const { scoreRecord } = await import('/js/score-record.ts')
      const { keepForm } = await import('/js/save-waiting.ts')
      const db = await openDefaultSpace()
      await db.saveChordPro({
        id: song.chordproFileId,
        content: `{title: ${song.title}}\n{key: G}\n\n${sheetChart(sheet, null, { key: 'G' })}`,
        contentHash: 'sheet',
      })
      await db.saveSong(song)
      await db.saveScore(scoreRecord(song.uuid, writeMusicXml(sheet), 'G'))
      const [saved] = await db.getSongVariants(song.id)
      if (saved) await keepForm(db, saved, null)
      await db.saveSetlist(setlist)
    },
    { sheet, song, setlist }
  )
}

/** The chords of the chart that can be changed, as they are shown */
const chords = (page: Page) => page.locator('song-section .placed')
const lineEditor = (page: Page) => page.locator('annotation-editor dialog')
const chordBox = (page: Page) =>
  lineEditor(page).getByRole('textbox', { name: 'Chord', exact: true })
const unfold = (page: Page) => lineEditor(page).getByText('Edit chords and words').click()
const done = (page: Page) => lineEditor(page).getByRole('button', { name: 'Done' }).click()
const shot = async (page: Page, name: string) => {
  if (process.env.EDITOR_SHOTS)
    await page.screenshot({ path: `${process.env.EDITOR_SHOTS}/chords-${name}.png` })
}

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [1100, 800],
] as const)
  test(`a song is reharmonised in a setlist, saved, played and undone, at ${width} x ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await seedSheet(page)
    await openApp(page, '/setlist/sheet-setlist/song/0')
    await expect(page.locator('song-display')).toContainText('Morning')
    await expect(chords(page)).toHaveCount(0)
    await enterEditMode(page)

    // The chords are as the setlist has them (A), and one sung in two verses says so
    const verse = page.locator('song-section[data-label="VERSE 1"]')
    await hold(verse.locator('.placed').nth(1), lineEditor(page))
    await expect(lineEditor(page).getByRole('textbox', { name: 'Annotation text' })).toBeFocused()
    await shot(page, `line-${width}`)
    await unfold(page)
    await expect(lineEditor(page)).toContainText('VERSE 1 and VERSE 2')
    await shot(page, `line-chords-${width}`)
    // It fits with nothing to scroll to
    expect(
      await lineEditor(page).evaluate(
        el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth
      )
    ).toBe(true)
    const field = chordBox(page)
    await expect(field).toHaveValue('E')
    await expect(field).toBeFocused()
    await field.fill('hello')
    await field.press('Enter')
    await expect(lineEditor(page).getByRole('alert')).toBeVisible()
    await field.fill('f#m7')
    await field.press('Enter')
    await expect(lineEditor(page)).toBeHidden()

    // It is there in both, before it is saved; and the grid of the intro takes one too
    await expect(verse).toContainText('F#m7')
    await expect(page.locator('song-section[data-label="VERSE 2"]')).toContainText('F#m7')
    const bar = page.getByRole('region', { name: 'Changes to the song' })
    await expect(bar).toContainText('1 chord changed')
    const inGrid = page.locator('song-section[data-label="INTRO"] bar-grid .placed')
    await hold(inGrid.nth(1), lineEditor(page))
    // (the chords are still open)
    await expect(chordBox(page)).toHaveValue('D')
    await lineEditor(page).getByRole('button', { name: 'No chord' }).click()
    await done(page)
    await expect(page.locator('song-section[data-label="INTRO"] .placed')).toHaveCount(1)
    await expect(bar).toContainText('2 chords changed')
    await shot(page, `changed-${width}`)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0)
    await expect(bar.getByRole('button', { name: 'Save…' })).toBeInViewport({ ratio: 1 })
    await bar.getByRole('button', { name: 'Undo' }).click()
    await expect(bar).toContainText('1 chord changed')

    await bar.getByRole('button', { name: 'Save…' }).click()
    const dialog = page.locator('chord-editor')
    await dialog.getByRole('textbox', { name: 'Variant name' }).fill('Evening')
    await shot(page, `save-${width}`)
    await dialog.getByRole('button', { name: 'Save as a variant' }).click()

    // The setlist plays the variant, in its own key; the sheet has the chord in the sheet's
    await expect(page.locator('app-toast')).toContainText('Saved as Evening')
    await expect(bar).toBeHidden()
    await expect(verse).toContainText('F#m7')
    const uuid = async () => (await fromDB(page, 'getSetlist', 'sheet-setlist')).songs[0].songUuid
    await expect.poll(uuid).not.toBe('sheet-song')
    const saved = await fromDB(page, 'getSong', await uuid())
    expect(saved).toMatchObject({ variantLabel: 'Evening', importSource: 'edited-lead-sheet' })
    expect((await fromDB(page, 'getScore', saved.uuid)).xml).toContain('text="m7"')

    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(uuid).toBe('sheet-song')
    await expect(verse).not.toContainText('F#m7')
  })

test('an annotation stays on its line as a chord of it is taken out, saved as another variant and put back', async ({
  page,
}) => {
  await seedSheet(page)
  await openApp(page, '/setlist/sheet-setlist/song/0')
  await enterEditMode(page)
  const verse = page.locator('song-section[data-label="VERSE 1"]')
  const chords = verse.locator('.placed')
  const annotating = page.locator('annotation-editor dialog')
  await hold(verse.locator('.lyrics', { hasText: 'light' }), annotating)
  await page.locator('annotation-editor textarea').fill('quietly here')
  await page.locator('annotation-editor').getByRole('button', { name: 'Done' }).click()
  const line = verse.locator('.chord-line')
  await expect(line).toContainText('quietly here')

  await hold(chords.nth(1), lineEditor(page))
  await unfold(page)
  await lineEditor(page).getByRole('button', { name: 'No chord' }).click()
  await done(page)
  await expect(chords).toHaveCount(1)
  await expect(line).toContainText('quietly here')

  // The setlist plays the new variant, which is the same song: what is kept for it here goes with it
  await page.getByRole('button', { name: 'Save…' }).click()
  await page.getByRole('button', { name: 'Save as a variant' }).click()
  await expect(page.locator('app-toast')).toContainText('This setlist plays it now')
  await expect(chords).toHaveCount(1)
  await expect(line).toContainText('quietly here')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(chords).toHaveCount(2)
  await expect(line).toContainText('quietly here')
})

test('a word is put right on a phone, with where it divides asked for, saved, and changed again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await seedSheet(page)
  await openApp(page, '/setlist/sheet-setlist/song/0')
  await enterEditMode(page)
  const verse = page.locator('song-section[data-label="VERSE 1"]')
  const word = (text: string) => lineEditor(page).getByRole('button', { name: text, exact: true })
  const box = lineEditor(page).getByRole('textbox', { name: 'Word', exact: true })
  const open = () => hold(verse.locator('.lyrics', { hasText: 'comes' }), lineEditor(page))
  await open()
  await unfold(page)
  await word('light').click()
  await expect(box).toBeFocused()
  await box.fill('Glory')
  await word('Morning').click()
  await box.fill('Evening')
  await done(page)
  await expect(lineEditor(page).getByRole('alert')).toContainText('sung on 2 notes')
  await shot(page, 'word-divide')
  // It fits with nothing to scroll to, but for what it says is wrong
  expect(await lineEditor(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await box.fill('Dawn-ing')
  await expect(word('Dawning')).toBeVisible()
  await shot(page, 'word')
  await done(page)
  await expect(verse).toContainText(/Dawning\s+E\s+Glory\s+comes/)
  // (the other verse has its own words)
  await expect(page.locator('song-section[data-label="VERSE 2"]')).toContainText('Evening')
  const bar = page.getByRole('region', { name: 'Changes to the song' })
  await expect(bar).toContainText('2 changes')
  await bar.getByRole('button', { name: 'Save…' }).click()
  await page.getByRole('button', { name: 'Save as a variant' }).click()
  const uuid = async () => (await fromDB(page, 'getSetlist', 'sheet-setlist')).songs[0].songUuid
  await expect.poll(uuid).not.toBe('sheet-song')
  const { xml } = await fromDB(page, 'getScore', await uuid())
  expect(xml).toContain('<text>Dawn</text>')
  expect(xml).toContain('<text>Glory</text>')

  // The variant can be changed again
  await expect(bar).toBeHidden()
  await expect(async () => {
    await open()
    await expect(word('Glory')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await word('Glory').click()
  await box.fill('light')
  await done(page)
  await expect(verse).toContainText(/Dawning\s+E\s+light\s+comes/)
})

test('the sheet music has the new chords before they are saved, and they are there again after a reload', async ({
  page,
}) => {
  await seedSheet(page)
  await openApp(page, '/songs/sheet-song')
  await expect(page.locator('song-display')).toContainText('Morning')
  await enterEditMode(page, '#library-app-header')
  await hold(page.locator('song-section[data-label="CHORUS"] .placed'), lineEditor(page))
  // (the library has no annotations: the chords are all there is)
  await expect(lineEditor(page).getByRole('textbox')).toHaveCount(1)
  await shot(page, 'line-library')
  await chordBox(page).fill('Am7')
  await done(page)
  await expect(page.locator('song-section[data-label="CHORUS"]')).toContainText('Am7')

  await page
    .locator('song-bar')
    .getByRole('button', { name: /^Show:/ })
    .click()
  await page.getByRole('option', { name: 'Lead sheet', exact: true }).click()
  await expect(page.locator('score-view .harm').last()).toContainText('Am', { timeout: 20_000 })
  await shot(page, 'sheet')

  await openApp(page, '/songs/sheet-song')
  await expect(page.locator('song-section[data-label="CHORUS"]')).not.toContainText('Am7')
  await enterEditMode(page, '#library-app-header')
  await expect(page.locator('song-section[data-label="CHORUS"]')).toContainText('Am7')

  await page.getByRole('button', { name: 'Save…' }).click()
  await page.getByRole('button', { name: 'Discard them' }).click()
  await expect(page.locator('song-section[data-label="CHORUS"]')).not.toContainText('Am7')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('song-section[data-label="CHORUS"]')).toContainText('Am7')

  // Saved, the library shows the new variant
  await page.getByRole('button', { name: 'Save…' }).click()
  await page.getByRole('button', { name: 'Save as a variant' }).click()
  await expect(page).toHaveURL(/\/songs\/(?!sheet-song)[0-9A-Z]+$/)
  await expect(page.locator('song-section[data-label="CHORUS"]')).toContainText('Am7')
})

for (const width of [320, 1100])
  test(`edit mode says to press and hold, until it is told not to, at ${width} wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 })
    await page.addInitScript(() => {
      if (localStorage.getItem('edit-hint-seen') === null) localStorage.setItem('edit-hint', '1')
      localStorage.setItem('edit-hint-seen', '1')
    })
    await seedSheet(page)
    await openApp(page, '/setlist/sheet-setlist/song/0')
    await enterEditMode(page)
    const hint = page.locator('app-toast .toast')
    await expect(hint).toContainText(/(Press and hold|Right-click) any line to edit it\./)
    await shot(page, `hint-${width}`)
    expect(
      await hint.evaluate(
        el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().left >= 0
      )
    ).toBe(true)

    // It goes when a chord is held, and is back the next time
    await hold(chords(page).first(), lineEditor(page))
    await expect(hint).toBeHidden()
    await lineEditor(page).getByRole('button', { name: 'Cancel' }).click()
    const pencil = page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' })
    await pencil.click()
    await pencil.click()
    await hint.getByRole('button', { name: 'Don’t show again' }).click()
    await expect(hint).toBeHidden()

    await page.reload()
    await expect(page.locator('song-display')).toContainText('Morning')
    await enterEditMode(page)
    await expect(chords(page).first()).toBeVisible()
    await expect(hint).toBeHidden()
  })
