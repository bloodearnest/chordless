// The melody sheet: a song with a melody can be shown as its sheet, in the real engraver and under the page's policy
import type { Page } from '@playwright/test'
import { enterEditMode, expect, openApp, seedSong, test } from './fixtures.ts'

/** One bar of four quarter notes in C, with a word on each */
const MUSIC_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
<work><work-title>Info Test Song</work-title></work>
<identification><rights>© Public domain</rights></identification>
<part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
<part id="P1"><measure number="1">
<attributes><divisions>24</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
${['G', 'A', 'B', 'D']
  .map(
    (step, i) =>
      `<note><pitch><step>${step}</step><octave>${step === 'D' ? 5 : 4}</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>la${i}</text></lyric></note>`
  )
  .join('\n')}
</measure></part></score-partwise>`

/** How long a lead sheet may take to be engraved: Verovio (WebAssembly) starts and works on the page's own CPU, which a busy machine gives little of */
const ENGRAVE_MS = 20_000

/** The lead sheet choice is in the song's settings: edit mode, then the key and capo (in the header), open them */
/** Open the ways to show the song: in the bar under the header, in edit mode */
async function openSongSettings(page: Page, header?: string) {
  await enterEditMode(page, header)
  await page
    .locator('song-bar')
    .getByRole('button', { name: /^Show:/ })
    .click()
  await expect(page.getByRole('listbox', { name: 'Show' })).toBeVisible()
}

async function closeSongSettings(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox', { name: 'Show' })).toBeHidden()
  await expect(page.locator('#musical-metadata')).toHaveAttribute('edit-mode')
}

/** Choose how the song is shown, in the bar, and see it chosen */
async function pressMelodyButton(page: Page, name: string, header?: string) {
  await openSongSettings(page, header)
  await page.getByRole('option', { name, exact: true }).click()
  // Applying the display choice can load a score and change the route.
  await expect(page.locator('song-bar').getByRole('button', { name: `Show: ${name}` })).toBeVisible(
    {
      timeout: ENGRAVE_MS,
    }
  )
}

test('a song with a melody can be shown as its sheet, and back to its lyrics', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await seedSong(page, { setlistId: 'melody-setlist' })
  await page.evaluate(async xml => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { scoreRecord } = await import('/js/score/score-record.ts')
    await (await openDefaultSpace()).saveScore(scoreRecord('info-test-song', xml, 'G'))
  }, MUSIC_XML)
  await openApp(page, '/setlist/melody-setlist/song/0')

  await openSongSettings(page)
  await expect(page.getByRole('option', { name: 'Lead sheet', exact: true })).toBeEnabled()
  await closeSongSettings(page)
  await pressMelodyButton(page, 'Lead sheet')

  // the sheet is engraved by Verovio in its worker, in the key the song is in in this setlist (A)
  const sheet = page.locator('score-view')
  await expect(sheet.locator('.notehead')).toHaveCount(4, { timeout: ENGRAVE_MS })
  await expect(sheet).toContainText('© Public domain')
  await expect(page).toHaveURL(/\/setlist\/melody-setlist\/song\/0\?melody$/)
  await openSongSettings(page)
  await expect(page.getByRole('option', { name: 'Lead sheet', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await closeSongSettings(page)

  // a reload stays on the sheet
  await page.reload()
  await expect(page.locator('score-view .notehead')).toHaveCount(4, { timeout: ENGRAVE_MS })

  await pressMelodyButton(page, 'Lyrics')
  await expect(page.locator('song-display')).toBeVisible()
  await expect(page.locator('score-view')).toBeHidden()
  await expect(page).toHaveURL(/\/song\/0$/)

  expect(consoleErrors.filter(text => /Content Security Policy|wasm/i.test(text))).toEqual([])
})

test('in a dark theme the sheet has the whole page below the header, in its dimmed light colours', async ({
  page,
}) => {
  await seedSong(page, { setlistId: 'melody-setlist' })
  await page.evaluate(async xml => {
    localStorage.setItem('theme', 'dark')
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { scoreRecord } = await import('/js/score/score-record.ts')
    await (await openDefaultSpace()).saveScore(scoreRecord('info-test-song', xml, 'G'))
  }, MUSIC_XML)
  await openApp(page, '/setlist/melody-setlist/song/0?melody')
  await expect(page.locator('score-view .notehead')).toHaveCount(4, { timeout: ENGRAVE_MS })

  const background = (selector: string) =>
    page.locator(selector).evaluate(e => getComputedStyle(e).backgroundColor)
  const sheet = await background('score-view')
  const lyrics = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(sheet).not.toEqual(lyrics)
  // (the song's whole slide, its margins too, not a box on the dark page)
  expect(await background('#song-0')).toEqual(sheet)
  // (and the page's margins above and below it, on a tablet or a desktop)
  await expect.poll(() => background('#main-content')).toEqual(sheet)

  await pressMelodyButton(page, 'Lyrics')
  await expect(page.locator('score-view')).toBeHidden()
  expect(await background('#song-0')).not.toEqual(sheet)
  await expect.poll(() => background('#main-content')).not.toEqual(sheet)
})

test('the library shows a song as its sheet too, in its own key', async ({ page }) => {
  await seedSong(page)
  await page.evaluate(async xml => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { scoreRecord } = await import('/js/score/score-record.ts')
    await (await openDefaultSpace()).saveScore(scoreRecord('info-test-song', xml, 'G'))
  }, MUSIC_XML)
  await openApp(page, '/songs/info-test-song')
  const header = '#library-app-header'
  await pressMelodyButton(page, 'Lead sheet', header)
  await expect(page.locator('score-view .notehead')).toHaveCount(4, { timeout: ENGRAVE_MS })
  await expect(page).toHaveURL(/\/songs\/info-test-song\?melody$/)
  await page.reload()
  await expect(page.locator('score-view .notehead')).toHaveCount(4, { timeout: ENGRAVE_MS })
  await pressMelodyButton(page, 'Lyrics and chords', header)
  await expect(page.locator('score-view')).toBeHidden()
  await expect(page.locator('#library-song-content song-display')).toBeVisible()
})

/** An intro of one bar of cue-size notes, then a verse of one bar sung (G major) */
const CUE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
<part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
<part id="P1">
<measure number="1">
<attributes><divisions>24</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<direction placement="above"><direction-type><rehearsal halign="left">INTRO</rehearsal></direction-type></direction>
${['G', 'A', 'B', 'D']
  .map(
    step =>
      `<note><cue/><pitch><step>${step}</step><octave>${step === 'D' ? 5 : 4}</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type></note>`
  )
  .join('\n')}
</measure>
<measure number="2">
<direction placement="above"><direction-type><rehearsal halign="left">VERSE 1</rehearsal></direction-type></direction>
${['G', 'A', 'B', 'D']
  .map(
    (step, i) =>
      `<note><pitch><step>${step}</step><octave>${step === 'D' ? 5 : 4}</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>la${i}</text></lyric></note>`
  )
  .join('\n')}
</measure></part></score-partwise>`

test('an instrumental part shows chords by default, and melody when chosen', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await seedSong(page, { setlistId: 'melody-setlist' })
  await page.evaluate(async xml => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { scoreRecord } = await import('/js/score/score-record.ts')
    const db = await openDefaultSpace()
    await db.saveChordPro({
      id: 'chordpro-info-test',
      content:
        '{title: Info Test Song}\n{key: G}\n\n{comment: Intro}\n[G] [C] [D] [G]\n\n{comment: Verse 1}\n[G]Amazing [C]grace',
      contentHash: 'test2',
      lastModified: Date.now(),
    })
    await db.saveScore(scoreRecord('info-test-song', xml, 'G'))
  }, CUE_XML)
  await page.goto('/setlist/melody-setlist/song/0')
  const intro = page.locator('song-section[data-label="Intro"]')
  await expect(intro).toBeVisible()
  await page.reload()
  await expect(intro).toBeVisible()

  const sung = page.locator('song-section[data-label="Verse 1"]')
  await enterEditMode(page)
  const melody = intro.getByRole('button', { name: 'Show Melody in Intro' })
  const chords = intro.getByRole('button', { name: 'Show Chords in Intro' })
  const introChord = intro.locator('chord-display').first()
  await expect(melody).toHaveAttribute('aria-pressed', 'false')
  await expect(chords).toHaveAttribute('aria-pressed', 'true')
  await expect(introChord).toBeVisible()
  await expect(intro.locator('score-view')).toHaveCount(0)
  await expect(sung.getByRole('button', { name: 'Show Chords in Verse 1' })).toBeVisible()
  await expect(sung.getByRole('button', { name: /Show Melody/ })).toHaveCount(0)

  const setLyricsOnly = (on: boolean) =>
    page.evaluate(async on => {
      const { setLyricsOnlyPreference } = await import('/js/settings/preferences.ts')
      setLyricsOnlyPreference(on)
    }, on)
  await setLyricsOnly(true)
  await expect(introChord).toBeHidden()
  await expect(intro.locator('score-view')).toHaveCount(0)
  await setLyricsOnly(false)
  await expect(introChord).toBeVisible()

  await melody.click()
  await expect(intro.locator('score-view .notehead')).toHaveCount(4, { timeout: ENGRAVE_MS })
  await page.reload()
  await expect(intro.locator('score-view .notehead')).toHaveCount(4, { timeout: ENGRAVE_MS })
  await enterEditMode(page)
  await chords.click()
  await expect(introChord).toBeVisible()
  await expect(intro.locator('score-view')).toHaveCount(0)

  expect(consoleErrors.filter(text => /Content Security Policy|wasm/i.test(text))).toEqual([])
})
