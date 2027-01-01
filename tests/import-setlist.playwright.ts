// Making a setlist from a leader's email (/import-setlist): the email is made up, with a small
// PDF made by tests/make-pdf.ts, as real charts are copyrighted.
//
// The whole way through, from an email to a saved setlist, and the page's layout. What the review
// does with each kind of email and decision is in setlist-email-import.test.ts, reading an email
// in email-setlist.node.test.ts, and what the page trusts of one in check-import.node.test.ts.

import { expect, seedSetlist, test } from './fixtures.ts'
import { openHeldImport } from './held-import.ts'
import { email } from './make-email.ts'
import { MOBILE_VIEWPORTS } from './mobile-pages.ts'
import { chartPdf } from './text-pdf.ts'

const LIST = [
  '1. Alpha Song in G',
  '2. Brand New Song in D',
  '3. Charlie Song Live in A',
  '4. Bravo Song in D',
]
const NEW_PDF = {
  name: 'Brand New Song-chords-D.pdf',
  lines: ['Brand New Song', 'Key - D | Tempo - 90 | Time - 4/4', 'CCLI Song # 1234567'],
}

/** The song arrives in the library, as the SongSelect bookmarklet would bring it */
async function importFromSongSelect(page, title: string, ccli: string) {
  await page.evaluate(
    async ({ title, ccli }) => {
      const { createSong } = await import('/js/library/song-add.ts')
      await createSong(`{title: ${title}}\n{key: D}\n{ccli: ${ccli}}\n\n[D]Real chart`)
    },
    { title, ccli }
  )
}

const songsList = page =>
  page.getByRole('list', { name: 'Songs', exact: true }).getByRole('listitem')
const createButton = page => page.getByRole('button', { name: 'Create setlist' })

test('a song the library lacks must be imported from SongSelect first, then the setlist is made', {
  tag: '@logic',
}, async ({ page }) => {
  await seedSetlist(page)
  await openHeldImport(page, email('Sunday 25th October', LIST, [NEW_PDF]))

  const songs = songsList(page)
  await expect(songs).toHaveCount(4)
  await expect(songs.nth(0)).toContainText('✓ In your library')
  await expect(songs.nth(1)).toContainText('Not in your library')
  // The PDF gave a CCLI number: a link to the song's own page, in a new window
  const link = songs.nth(1).getByRole('link', { name: 'Open it on SongSelect' })
  await expect(link).toHaveAttribute('href', 'https://songselect.ccli.com/songs/1234567')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(songs.nth(2)).toContainText('Is it one of these?')
  await expect(songs.nth(2).getByLabel('Charlie Song', { exact: true })).toBeChecked()
  await expect(songs.nth(3)).toContainText('✓ In your library')

  // It can't be made yet
  await expect(page.getByRole('status')).toContainText('1 song is not in your library yet')
  await expect(createButton(page)).toBeDisabled()
  await expect(page.locator('setlist-details-form input[name="date"]')).toHaveValue('2026-10-25')

  // The song is imported (in another window); coming back, the page looks again
  await importFromSongSelect(page, 'Brand New Song', '1234567')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(songs.nth(1)).toContainText('✓ In your library')
  await expect(createButton(page)).toBeEnabled()

  await createButton(page).click()
  await expect(page).toHaveURL(/\/setlist\/[0-9A-Za-z-]+$/)

  const result = await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const db = await openDefaultSpace()
    const setlist = (await db.getAllSetlists()).find(have => have.date === '2026-10-25')
    if (!setlist) return null
    const entries: { title?: string; key: string | null; tempo: number | null }[] = []
    for (const entry of setlist.songs) {
      const song = await db.getSong(entry.songUuid)
      entries.push({ title: song?.title, key: entry.key, tempo: entry.tempo })
    }
    const leader = (await db.getAllPeople()).find(person => person.id === setlist.leaderId)
    return {
      date: setlist.date,
      name: setlist.name,
      leader: leader && { name: leader.name, emails: leader.emails },
      type: setlist.type,
      entries,
      songCount: (await db.getAllSongs()).length,
    }
  })
  expect(result).toEqual({
    date: '2026-10-25',
    // (a subject that is only the date is no name, so the setlist is that Sunday's service)
    name: '',
    leader: { name: 'Leader One', emails: ['one@example.com'] },
    type: 'Church Service',
    entries: [
      { title: 'Alpha Song', key: 'G', tempo: null },
      { title: 'Brand New Song', key: 'D', tempo: 90 },
      { title: 'Charlie Song', key: 'A', tempo: null },
      { title: 'Bravo Song', key: 'D', tempo: null },
    ],
    songCount: 4,
  })
})

test('the setlist’s details come first, then the songs, with Create below them', {
  tag: '@logic',
}, async ({ page }) => {
  await seedSetlist(page)
  await openHeldImport(page, email('Sunday 25th October', LIST, [NEW_PDF]))
  await expect(songsList(page)).toHaveCount(4)
  const top = async locator => (await locator.boundingBox())?.y ?? Number.NaN
  const details = await top(page.locator('setlist-details-form'))
  const songs = await top(page.getByRole('list', { name: 'Songs', exact: true }))
  const create = await top(createButton(page))
  expect(details).toBeLessThan(songs)
  expect(songs).toBeLessThan(create)
  // Leaving a song out is a small button
  const leave = await songsList(page)
    .nth(1)
    .getByRole('button', { name: 'Leave it out' })
    .boundingBox()
  const made = await createButton(page).boundingBox()
  expect(leave?.height).toBeLessThan((made?.height ?? 0) * 0.7)
})

for (const { width, height } of MOBILE_VIEWPORTS) {
  test(`a chart from the email is imported on the way to its setlist, on a phone of ${width} x ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await seedSetlist(page)
    const list = ['1. Bravo Song in D', '2. A Song Nobody Else Has in G']
    const line = 'Nobody has this one but the leader'
    await openHeldImport(
      page,
      email('Sunday 25th October', list, [
        // (Bravo's own words, with other chords)
        {
          name: 'Bravo Song.pdf',
          pdf: chartPdf([
            'Verse 1',
            'Bb    F#m7',
            'Bravo verse',
            'Chorus',
            'Eb/G  G#m',
            'Bravo chorus',
          ]),
        },
        {
          name: 'A Song Nobody Else Has.pdf',
          pdf: chartPdf(['Verse 1', 'G      C', line, 'Chorus', 'D', 'Sing it again and again']),
        },
      ])
    )
    const songs = songsList(page)
    await expect(songs.nth(0)).toContainText('The emailed chart:')
    await expect(
      songs.nth(0).getByRole('button', { name: 'Import it as a new version' })
    ).toBeVisible()
    await expect(songs.nth(1)).toContainText('Not in your library')
    const fits = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      ).toBeLessThanOrEqual(0)
    await fits()
    // What was typed in the setlist's form is there when it is come back to
    await page.locator('setlist-details-form input[name="name"]').fill('Harvest')
    await expect(createButton(page)).toBeDisabled()

    await songs.nth(1).getByRole('button', { name: 'Import the emailed chart' }).click()
    await expect(page).toHaveURL(/\/import-song\/01SONG/)
    const steps = page.locator('import-steps')
    await expect(steps.getByText('Sing it again and again')).toBeVisible()
    await expect(steps.getByRole('link', { name: 'Back to setlist' })).toBeVisible()
    await fits()
    await steps.getByRole('button', { name: 'Save without checking' }).click()

    await expect(page).toHaveURL(/\/import-setlist\//)
    await expect(songs.nth(1)).toContainText('✓ In your library')
    await expect(songs.nth(1)).toContainText('The emailed chart is the same.')
    await expect(page.locator('setlist-details-form input[name="name"]')).toHaveValue('Harvest')
    await createButton(page).click()
    await expect(page).toHaveURL(/\/setlist\/[0-9A-Za-z-]+$/)
  })
}

test.describe('what the leader wrote beside the songs', () => {
  test.use({ viewport: { width: 320, height: 568 } })

  test('can be trimmed, and is the note above the songs of the setlist it makes', async ({
    page,
  }) => {
    await seedSetlist(page)
    const body = ['Practice at 9, please.', 'Ann is not well.', '', '1. Alpha Song in G']
    await openHeldImport(page, email('Sunday 25th October', body, []))
    const note = page.getByRole('textbox', { name: 'Note on the setlist' })
    await expect(note).toHaveValue('Practice at 9, please.\nAnn is not well.')
    await note.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await note.fill('Practice at 9, please.')
    await createButton(page).click()
    await expect(page.locator('.overview-note')).toHaveText('Practice at 9, please.')
  })

  test('of one song goes with it, and is on the song for everyone, whole and inside the screen', async ({
    page,
  }) => {
    await seedSetlist(page)
    const structure =
      'V1 - C - V2 - C (quiet) - Bridge x2 - C - C - repeat the last line three times to a big finish'
    const body = [
      '1. Alpha Song in G',
      structure,
      'Piano intro',
      '',
      'Set 2',
      '',
      '2. Bravo Song in D',
    ]
    await openHeldImport(page, email('Sunday 25th October', body, []))
    const note = songsList(page).nth(0).getByLabel('Note', { exact: true })
    await expect(note).toHaveValue(`${structure}\nPiano intro`)
    await createButton(page).click()
    await page.locator('setlist-overview song-card').first().click()
    const shown = page.locator('#song-0 .song-annotations .annotation')
    await expect(shown).toHaveText(`${structure}\nPiano intro`)
    await expect(shown).toBeInViewport({ ratio: 1 })
  })
})
