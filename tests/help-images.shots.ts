/**
 * Takes the pictures the Help pages show: each is a crop of a real control, in the real app, so
 * they cannot drift from it by being drawn by hand.
 *
 * `just test` runs it first, so the pictures follow the app: commit what changes. It is not one of
 * the Playwright tests (the name does not end .playwright.ts), which are run by `npx playwright
 * test`, as it writes files. The same page gives the same pixels, so a run that changes nothing
 * leaves nothing to commit. tests/help-images.node.test.ts checks that every picture the help
 * names is there, and tests/help.playwright.ts that the help shows the one for the theme.
 */

import { mkdirSync } from 'node:fs'
import { enterEditMode, expect, seedSetlist, test } from './fixtures.ts'
import { withWaitingSongs } from './waiting-worker.ts'

const OUT = 'public/help'

test.describe.configure({ mode: 'serial' })

test('the pictures of the setlist pages and the library', async ({ page }, testInfo) => {
  mkdirSync(OUT, { recursive: true })
  const suffix = testInfo.project.name === 'dark' ? '-dark' : ''
  // A crop of the control with a little of what is around it, so it is seen in its place
  // (`pad` is less for one with something distracting close by; `also` is a second thing to
  // show with the first, for the context it gives)
  const shot = async (locator, name, { pad = 10, also = undefined } = {}) => {
    await expect(locator, name).toBeVisible()
    await locator.scrollIntoViewIfNeeded()
    const boxes = [await locator.boundingBox()]
    if (also) boxes.push(await also.boundingBox())
    if (boxes.some(box => !box)) throw new Error(`${name} has no box`)
    const view = page.viewportSize()
    const left = Math.max(0, Math.min(...boxes.map(box => box.x)) - pad)
    const top = Math.max(0, Math.min(...boxes.map(box => box.y)) - pad)
    const right = Math.min(view.width, Math.max(...boxes.map(box => box.x + box.width)) + pad)
    const bottom = Math.min(view.height, Math.max(...boxes.map(box => box.y + box.height)) + pad)
    await page.screenshot({
      path: `${OUT}/${name}${suffix}.png`,
      animations: 'disabled',
      clip: { x: left, y: top, width: right - left, height: bottom - top },
    })
  }

  // ---- The setlist overview
  await page.goto(await seedSetlist(page))
  const header = page.locator('#app-header')
  await expect(header).toContainText(/Sun,? 11 Oct/)
  await page.evaluate(() => localStorage.setItem('enable_capo', 'true'))
  await shot(header.locator('.nav-menu-button'), 'header-menu')
  await shot(page.locator('#share-button'), 'header-share')
  // (the button at the foot of the share dialog)
  await page.locator('#share-button').click()
  await shot(page.locator('setlist-share #print-button'), 'overview-print')
  await page.keyboard.press('Escape')
  await expect(page.locator('setlist-share app-modal[open]')).toHaveCount(0)
  await shot(header.locator('.edit-toggle'), 'header-edit')
  await shot(header.locator('.info-button'), 'header-info')
  // The cards and the long buttons stretch to the page: at the width of a phone they are the size
  // they are shown at
  await page.setViewportSize({ width: 440, height: 900 })
  await shot(page.locator('song-card').first(), 'overview-card', { pad: 4 })
  await shot(page.locator('.add-song-button'), 'overview-add-song')

  // (the header's buttons are behind a toggle at that width)
  await page.setViewportSize({ width: 900, height: 1000 })
  await enterEditMode(page)
  await page.setViewportSize({ width: 440, height: 900 })
  const card = page.locator('song-card').first()
  await shot(card, 'overview-card-edit', { pad: 4 })
  await shot(card.locator('.drag-handle'), 'overview-reorder')
  await shot(card.locator('.key-edit-wrapper'), 'overview-key')
  await shot(card.locator('.delete-button'), 'overview-remove')
  await page.setViewportSize({ width: 900, height: 1000 })

  // ---- A song: one with a tempo and a time signature, and a capo, so the header shows them all
  await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/all-spaces.ts')
    const db = await openDefaultSpace()
    const chordpro = await db.getChordPro('chordpro-alphasong')
    if (!chordpro) throw new Error('no chordpro')
    chordpro.content = chordpro.content.replace('{key: G}', '{key: G}\n{tempo: 120}\n{time: 4/4}')
    await db.saveChordPro(chordpro)
  })
  await page.reload()
  await expect(header).toContainText(/Sun,? 11 Oct/)
  await page.keyboard.press('ArrowRight')
  await expect(header).toContainText('Alpha Song')
  await enterEditMode(page)
  const bar = page.locator('song-bar')
  const capo = bar.getByRole('button', { name: /^Capo:/ })
  await capo.click()
  await bar.getByRole('option', { name: /^2\b/ }).click()
  await expect(capo).toHaveText('2')
  await header.getByRole('button', { name: 'Toggle edit mode' }).click()
  await expect(header).not.toHaveAttribute('edit-mode', '')
  await shot(page.locator('musical-metadata-display'), 'song-key')
  await shot(page.locator('media-player'), 'song-player')

  await enterEditMode(page)
  // (at a phone's width, where the bar's buttons are their icons alone)
  await page.setViewportSize({ width: 440, height: 900 })
  for (const button of ['show', 'annotation', 'capo', 'pads'])
    await shot(bar.locator(`[data-menu="${button}"]`), `song-bar-${button}`, { pad: 4 })
  await page.setViewportSize({ width: 900, height: 1000 })
  const verse = page.locator('#song-0 song-section[data-label="Verse 1"]')
  await shot(verse.locator('.section-controls'), 'song-show')
  await shot(verse.locator('.section-collapse-toggle'), 'song-collapse', { pad: 3 })
  await page.locator('musical-metadata-display').click()
  const settings = page.locator('#song-settings-popover dialog.settings-popover')
  await expect(settings).toBeVisible()
  await shot(settings, 'song-settings', { also: header })
  await page.keyboard.press('Escape')

  // ---- An annotation, made by holding a word in edit mode
  const chorus = page.locator('#song-0 song-section[data-label="Chorus"]')
  await chorus.scrollIntoViewIfNeeded()
  const word = await chorus.locator('.chord-segment', { hasText: 'chorus' }).boundingBox()
  if (!word) throw new Error('no word to hold')
  await page.mouse.move(word.x + word.width / 2, word.y + word.height - 4)
  await page.mouse.down()
  await page.waitForTimeout(700)
  await page.mouse.up()
  const annotationEditor = page.locator('annotation-editor dialog')
  await expect(annotationEditor).toBeVisible()
  const annotationText = annotationEditor.getByLabel('Annotation text')
  await annotationText.fill('big finish, all in')
  await annotationText.blur()
  await shot(annotationEditor, 'annotation-editor')
  await annotationEditor.getByRole('button', { name: 'Done' }).click()
  await expect(annotationEditor).toBeHidden()
  await page.mouse.move(0, 0)
  // (the player is over the edge of the page: not in this picture)
  await page.locator('media-player').evaluate(el => {
    el.style.visibility = 'hidden'
  })
  // (just the title and the line: the section's own controls and the player are over the rest)
  await shot(chorus.locator('.chord-line'), 'song-annotation', {
    pad: 14,
    also: chorus.locator('.section-title'),
  })

  // ---- The library
  await page.goto('/songs')
  await page.setViewportSize({ width: 440, height: 900 })
  await shot(page.locator('.song-search-input'), 'library-search')
  await page.setViewportSize({ width: 900, height: 1000 })
  await page.goto('/songs/song-alphasong')
  const libraryHeader = page.locator('#library-app-header')
  await expect(libraryHeader).toContainText('Alpha Song')
  await expect(async () => {
    if (!(await libraryHeader.evaluate(el => el.hasAttribute('edit-mode')))) {
      await libraryHeader.getByRole('button', { name: 'Toggle edit mode' }).click()
    }
    await expect(libraryHeader).toHaveAttribute('edit-mode', '', { timeout: 1000 })
  }).toPass()
  await shot(page.locator('#library-key-selector button').first(), 'library-key')

  // ---- The setlists, on a day before the seeded one, so that it is coming up (and its date has no year, whatever year it is)
  await page.clock.setFixedTime(new Date('2026-10-08T12:00:00'))
  await page.goto('/')
  await shot(page.locator('#create-setlist-button'), 'home-create')
  await page.setViewportSize({ width: 440, height: 900 })
  await shot(page.locator('setlist-group .setlist-button').first(), 'home-setlist', { pad: 0 })

  // ---- Importing songs
  await withWaitingSongs(page)
  await page.goto('/import-song')
  await page.locator('import-queue .other > summary').click()
  await shot(page.locator('import-queue .other > div').first(), 'import-files', { pad: 4 })
  await shot(page.locator('import-queue .other > div').nth(1), 'import-paste', { pad: 4 })
  await shot(page.locator('import-queue .email'), 'import-email', { pad: 4 })
})
