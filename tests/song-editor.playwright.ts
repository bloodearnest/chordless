// Changing a song itself (docs/CHART_EDITOR.md, "The song editor"): opened from a setlist and from the library, its words and chords typed, looked over
// and saved as a variant that the setlist plays, and undone. What is asked and the saving are measured on a phone here.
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
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const { sheetChart } = await import('/js/chart/sheet-chart.ts')
      const { writeMusicXml } = await import('/js/score/score-musicxml.ts')
      const { scoreRecord } = await import('/js/score/score-record.ts')
      const { keepForm } = await import('/js/import/save-waiting.ts')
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

const editor = (page: Page) => page.locator('song-editor app-modal[open]')
const line = (page: Page, nth: number) => editor(page).locator('.choice').nth(nth)
const words = (page: Page) => editor(page).getByRole('textbox', { name: 'Words', exact: true })
const chordBox = (page: Page) => editor(page).getByRole('textbox', { name: 'Chord', exact: true })
const button = (page: Page, name: string) => editor(page).getByRole('button', { name, exact: true })
const shot = async (page: Page, name: string) => {
  if (process.env.EDITOR_SHOTS)
    await page.screenshot({ path: `${process.env.EDITOR_SHOTS}/song-${name}.png` })
}
/** Say what is being done, which is asked first */
async function choose(page: Page, name: 'Fixing a mistake' | 'Making a new variant') {
  await expect(editor(page).getByRole('radio', { name: 'Fixing a mistake' })).toBeChecked()
  await editor(page).getByRole('radio', { name }).check()
  await button(page, 'Next').click()
}
/** Nothing runs off the side */
const fits = (page: Page) =>
  editor(page).evaluate(modal => {
    const dialog = modal.shadowRoot?.querySelector('dialog') as HTMLElement
    const body = dialog.querySelector('.modal-body') as HTMLElement
    return dialog.scrollWidth <= dialog.clientWidth && body.scrollWidth <= body.clientWidth
  })

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [1100, 800],
] as const)
  test(`a song of a setlist is changed, saved, played and undone, at ${width} x ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await seedSheet(page)
    await openApp(page, '/setlist/sheet-setlist/song/0')
    await expect(page.locator('song-display')).toContainText('Morning')
    await enterEditMode(page)
    await page
      .locator('#song-bar')
      .getByRole('button', { name: /words and chords/ })
      .click()
    await expect(editor(page)).toContainText('What are you doing?')
    await shot(page, `ask-${width}`)
    expect(await fits(page)).toBe(true)
    await choose(page, 'Making a new variant')

    // All of the song is there, in the key the setlist has it in (A)
    await expect(line(page, 1)).toContainText(/A\s*Morning\s*E\s*light/)
    await expect(editor(page)).toContainText('The chords are in A.')
    await shot(page, `all-${width}`)
    expect(await fits(page)).toBe(true)

    // A line opens at its words; one that cannot go on the notes says why
    await line(page, 1).click()
    await expect(words(page)).toBeFocused()
    await expect(words(page)).toHaveValue('Morn-ing light comes')
    await shot(page, `line-${width}`)
    await words(page).fill('Gentle glory comes')
    await button(page, 'Done').click()
    await expect(editor(page).getByRole('alert')).toContainText('“Gentle” is sung on 2 notes')
    await shot(page, `divide-${width}`)
    await words(page).fill('Dawn-ing glory comes')

    // A chord that is sung in two verses says so
    await button(page, 'E').click()
    await expect(chordBox(page)).toBeFocused()
    await expect(editor(page)).toContainText('VERSE 1 and VERSE 2')
    await chordBox(page).fill('hello')
    await chordBox(page).press('Enter')
    await expect(editor(page).getByRole('alert')).toBeVisible()
    await chordBox(page).fill('f#m7')
    await shot(page, `chord-${width}`)
    expect(await fits(page)).toBe(true)
    await chordBox(page).press('Enter')
    await expect(chordBox(page)).toBeHidden()
    await expect(line(page, 1)).toContainText(/Dawning\s*F#m7\s*glory/)
    await expect(line(page, 2)).toContainText(/Evening\s*F#m7\s*star/)

    // The intro has only chords
    await line(page, 0).click()
    await expect(words(page)).toHaveCount(0)
    await button(page, 'D').click()
    await button(page, 'No chord').click()
    await button(page, 'Done').click()
    await expect(editor(page).getByRole('status')).toHaveText('3 changes')
    await button(page, 'Undo').click()
    await expect(editor(page).getByRole('status')).toHaveText('2 changes')
    await shot(page, `changed-${width}`)

    await button(page, 'Next').click()
    await expect(editor(page).getByRole('list')).toContainText('[A]Morning [E]light comes')
    await editor(page).getByRole('textbox', { name: 'Variant name' }).fill('Evening')
    await shot(page, `save-${width}`)
    expect(await fits(page)).toBe(true)
    await button(page, 'Save as a variant').click()

    // The setlist is as it was behind it, and plays the variant in its own key; the sheet has the chord in the sheet's
    await expect(page.locator('app-toast')).toContainText('Saved as Evening')
    await expect(editor(page)).toHaveCount(0)
    const verse = page.locator('song-section[data-label="VERSE 1"]')
    await expect(verse).toContainText('F#m7')
    await expect(page).toHaveURL(/sheet-setlist\/song\/0/)
    const uuid = async () => (await fromDB(page, 'getSetlist', 'sheet-setlist')).songs[0].songUuid
    await expect.poll(uuid).not.toBe('sheet-song')
    const saved = await fromDB(page, 'getSong', await uuid())
    expect(saved).toMatchObject({ variantLabel: 'Evening', importSource: 'edited-lead-sheet' })
    const { xml } = await fromDB(page, 'getScore', saved.uuid)
    expect(xml).toContain('text="m7"')
    expect(xml).toContain('<text>Dawn</text>')

    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(uuid).toBe('sheet-song')
    await expect(verse).not.toContainText('F#m7')
  })

for (const width of [320, 1100])
  test(`a mistake is put right in the song itself, and the original given back, at ${width} wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 667 })
    await seedSheet(page)
    await openApp(page, '/setlist/sheet-setlist/song/0')
    await enterEditMode(page)
    await page
      .locator('#song-bar')
      .getByRole('button', { name: /words and chords/ })
      .click()
    await choose(page, 'Fixing a mistake')
    await line(page, 1).click()
    await words(page).fill('Morn-ing glory comes')
    await button(page, 'Next').click()
    await expect(editor(page)).toContainText('It is in 1 setlist.')
    await shot(page, `fix-${width}`)
    expect(await fits(page)).toBe(true)
    await button(page, 'Fix the song').click()

    // The setlist has it, and it is the same variant
    await expect(page.locator('app-toast')).toContainText('Fixed Morning Light.')
    const verse = page.locator('song-section[data-label="VERSE 1"]')
    await expect(verse).toContainText('glory')
    expect(await fromDB(page, 'getSongVariants', 'title-morning-light')).toHaveLength(1)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(verse).toContainText('light')

    // Put right again, it is given back from its details in the library
    await page
      .locator('#song-bar')
      .getByRole('button', { name: /words and chords/ })
      .click()
    await choose(page, 'Fixing a mistake')
    await line(page, 1).click()
    await words(page).fill('Morn-ing glory comes')
    await button(page, 'Next').click()
    await button(page, 'Fix the song').click()
    await expect(verse).toContainText('glory')
    await openApp(page, '/songs/sheet-song?versions')
    await expect(page.locator('song-versions')).toContainText(
      'Mistakes in it have been fixed here.'
    )
    await shot(page, `fixed-${width}`)
    await page.getByRole('button', { name: 'Go back to the original' }).click()
    await expect(page.locator('app-toast')).toContainText('Morning Light is as it first was.')
    await expect(page.locator('song-display')).toContainText('light')
    const { xml } = await fromDB(page, 'getScore', 'sheet-song')
    expect(xml).not.toContain('chordless-fixes')
  })

for (const [width, height] of [
  [320, 568],
  [1100, 800],
] as const)
  test(`a chord is added to part of a word, at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await seedSheet(page)
    await openApp(page, '/setlist/sheet-setlist/song/0')
    await enterEditMode(page)
    await page
      .locator('#song-bar')
      .getByRole('button', { name: /words and chords/ })
      .click()
    await choose(page, 'Fixing a mistake')
    await line(page, 1).click()
    await button(page, 'Add a chord').click()
    await button(page, 'Add a chord on “ing”').scrollIntoViewIfNeeded()
    await shot(page, `add-${width}`)
    expect(await fits(page)).toBe(true)
    await button(page, 'Add a chord on “ing”').click()
    await expect(chordBox(page)).toBeFocused()
    await chordBox(page).fill('f#m')
    await expect(editor(page)).toContainText('VERSE 1 and VERSE 2')
    await shot(page, `added-${width}`)
    expect(await fits(page)).toBe(true)
    await chordBox(page).press('Enter')
    await expect(line(page, 1)).toContainText(/A\s*Morn\s*F#m\s*ing\s*E\s*light/)
    await button(page, 'Next').click()
    await button(page, 'Fix the song').click()
    await expect(page.locator('app-toast')).toContainText('Fixed Morning Light.')
    await expect(page.locator('song-section[data-label="VERSE 2"]')).toContainText('F#m')
    // (in the sheet's own key)
    const { xml } = await fromDB(page, 'getScore', 'sheet-song')
    expect(xml).toMatch(/<root-step>E<\/root-step>\s*<\/root>\s*<kind[^>]*>minor</)
  })

test('an annotation stays on its line in the variant that a change of the song makes', async ({
  page,
}) => {
  await seedSheet(page)
  await openApp(page, '/setlist/sheet-setlist/song/0')
  await enterEditMode(page)
  const verse = page.locator('song-section[data-label="VERSE 1"]')
  const annotating = page.locator('annotation-editor dialog')
  await hold(verse.locator('.lyrics', { hasText: 'light' }), annotating)
  await annotating.getByRole('textbox').fill('quietly here')
  await annotating.getByRole('button', { name: 'Done' }).click()
  await expect(verse.locator('.chord-line')).toContainText('quietly here')

  await page
    .locator('#song-bar')
    .getByRole('button', { name: /words and chords/ })
    .click()
  await choose(page, 'Making a new variant')
  await line(page, 1).click()
  await words(page).fill('Morn-ing glory comes')
  await button(page, 'Next').click()
  await button(page, 'Save as a variant').click()
  await expect(page.locator('app-toast')).toContainText('This setlist plays it now')
  await expect(verse.locator('.chord-line')).toContainText('glory')
  await expect(verse.locator('.chord-line')).toContainText('quietly here')
})

test('in the library, what is not saved is there again after a reload, and the sheet music has it once it is', async ({
  page,
}) => {
  await seedSheet(page)
  await openApp(page, '/songs/sheet-song')
  await expect(page.locator('song-display')).toContainText('Morning')
  await enterEditMode(page, '#library-app-header')
  const edit = page.locator('song-bar').getByRole('button', { name: /words and chords/ })
  await edit.click()
  await choose(page, 'Making a new variant')
  await line(page, 3).click()
  await button(page, 'C').click()
  await chordBox(page).fill('Am7')
  await button(page, 'Done').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('app-toast')).toContainText('not saved')

  await openApp(page, '/songs/sheet-song')
  await enterEditMode(page, '#library-app-header')
  await edit.click()
  await choose(page, 'Making a new variant')
  await expect(editor(page)).toContainText('had not saved')
  await expect(line(page, 3)).toContainText('Am7')
  await button(page, 'Next').click()
  await button(page, 'Save as a variant').click()
  await expect(page).toHaveURL(/\/songs\/(?!sheet-song)[0-9A-Z]+$/)
  await expect(page.locator('song-section[data-label="CHORUS"]')).toContainText('Am7')

  await enterEditMode(page, '#library-app-header')
  await page
    .locator('song-bar')
    .getByRole('button', { name: /^Show:/ })
    .click()
  await page.getByRole('option', { name: 'Lead sheet', exact: true }).click()
  await expect(page.locator('score-view .harm').last()).toContainText('Am', { timeout: 20_000 })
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
    await expect(hint).toContainText(
      /(Press and hold|Right-click) any line to write an annotation\./
    )
    await shot(page, `hint-${width}`)
    expect(
      await hint.evaluate(
        el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().left >= 0
      )
    ).toBe(true)

    // It goes when a line is held, and is back the next time
    const annotating = page.locator('annotation-editor dialog')
    await hold(page.locator('song-section .lyrics', { hasText: 'light' }), annotating)
    await expect(hint).toBeHidden()
    await annotating.getByRole('button', { name: 'Cancel' }).click()
    const pencil = page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' })
    await pencil.click()
    await pencil.click()
    await hint.getByRole('button', { name: 'Don’t show again' }).click()
    await expect(hint).toBeHidden()

    await page.reload()
    await expect(page.locator('song-display')).toContainText('Morning')
    await enterEditMode(page)
    await expect(hint).toBeHidden()
  })
