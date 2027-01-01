// Songs: the library, song info, importing, and the SongSelect bookmarklet help
import type { Page } from '@playwright/test'
import { expect, fromDB, openApp, seedSong, test } from './fixtures.ts'
import { must } from './must.ts'
import { withWaitingSongs } from './waiting-worker.ts'

test.describe('Song library', () => {
  test('changing the key transposes the chords, each time from the original', async ({ page }) => {
    await seedSong(page)
    await openApp(page, '/songs/info-test-song')
    await expect(page.locator('#library-app-header')).toContainText('Info Test Song')
    await page
      .locator('#library-app-header')
      .getByRole('button', { name: 'Toggle edit mode' })
      .click()

    const keySelector = page.locator('#library-key-selector')
    const firstChord = page.locator('#library-song-content song-section .chord-text').first()
    await expect(firstChord).toHaveText('G')
    for (const key of ['A', 'Bb']) {
      await page.locator('#library-musical-metadata').getByRole('button', { name: /^Key/ }).click()
      await keySelector.getByRole('option', { name: new RegExp(`^${key}\\s`) }).click()
      await expect(
        page.locator('#library-musical-metadata').getByRole('button', { name: /^Key/ })
      ).toHaveText(`Key: ${key}`)
      await expect(firstChord).toHaveText(key)
    }
  })

  test('the key picker marks each key by how the melody range fits it, and a red one can be chosen', async ({
    page,
  }) => {
    // written in G: D4–E5
    await seedSong(page, { range: 'D4-E5' })
    await openApp(page, '/songs/info-test-song')
    const header = page.locator('#library-app-header')
    await expect(header).toContainText('Info Test Song')
    await header.getByRole('button', { name: 'Toggle edit mode' }).click()

    const keySelector = page.locator('#library-key-selector')
    // (the key in use is plain on the button: the fit is for choosing a key, then out of the way)
    const button = page.locator('#library-musical-metadata').getByRole('button', { name: /^Key/ })
    await expect(button).toHaveAccessibleName('Key: G')
    await expect(button.locator('.range-badge')).toHaveCount(0)
    await button.click()
    // (E5 is the edge: the key in use is marked in the list)
    await expect(keySelector.getByRole('option', { name: /^G\*,/ })).toHaveAccessibleName(
      'G*, D4–E5, high'
    )
    await expect(keySelector.getByRole('option', { name: /^A\s/ })).toHaveAccessibleName(
      'A +2, E4–F#5, too high'
    )
    await expect(keySelector.getByRole('option', { name: /^E\s/ })).toHaveAccessibleName(
      'E -3, B3–C#5, in range'
    )
    await expect(
      keySelector.getByRole('option', { name: /^A\s/ }).locator('.range-badge')
    ).toHaveAttribute('title', 'too high')
    // (and the notes it comes to in A, the one out of range marked)
    const notes = keySelector.getByRole('option', { name: /^A\s/ }).locator('.option-notes')
    await expect(notes).toHaveText('E4–F#5')
    await expect(notes.locator('.out')).toHaveText('F#5')

    // (a hint, not a gate)
    await keySelector.getByRole('option', { name: /^A\s/ }).click()
    await expect(button).toHaveAccessibleName('Key: A')
    await expect(button.locator('.range-badge')).toHaveCount(0)
    await expect(page.locator('#library-song-content song-section .chord-text').first()).toHaveText(
      'A'
    )
  })

  test('its key is changed in edit mode only, as a setlist’s song has it, and put back from the list or its details', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page)
    await openApp(page, '/songs/info-test-song')
    const header = page.locator('#library-app-header')
    await expect(header).toContainText('Info Test Song')
    const shown = page.locator('#library-musical-metadata')
    const key = shown.getByRole('button', { name: /^Key/ })
    const list = page.locator('#library-key-selector')
    const details = page.locator('#library-song-info-dialog')
    const edit = header.getByRole('button', { name: 'Toggle edit mode' })
    const choose = async (name: RegExp) => {
      await key.click()
      await list.getByRole('option', { name }).click()
    }
    await expect(shown).toContainText('Key: G')
    await expect(key).toHaveCount(0)

    await edit.click()
    // (a tempo is not tried here)
    await expect(shown.getByRole('button')).toHaveCount(1)
    await choose(/^A\s/)
    await expect(key).toHaveText('Key: A')
    // (a song is only tried here: leaving edit mode keeps the key for now, and opening it again does not)
    await edit.click()
    await expect(shown).toContainText('Key: A')
    await page.reload()
    await expect(shown).toContainText('Key: G')

    await edit.click()
    await choose(/^A\s/)
    await expect(key).toHaveText('Key: A')
    await key.click()
    await list.getByRole('button', { name: 'Back to G' }).click()
    await expect(key).toHaveText('Key: G')

    await choose(/^A\s/)
    await expect(key).toHaveText('Key: A')
    await header.locator('.info-button').click()
    await details.getByRole('button', { name: 'Reset to Defaults' }).click()
    await expect(key).toHaveText('Key: G')
  })
})

test.describe('Song library navigation', () => {
  test('choosing a song opens it at its own URL, and back returns to the list', async ({
    page,
  }) => {
    await seedSong(page)
    await openApp(page, '/songs')
    await page.evaluate(() => {
      window.sameDocument = true
    })
    const heading = page.locator('#library-app-header')
    await expect(heading).toContainText('Song Library')

    await page.locator('song-list').getByText('Info Test Song').first().click()
    await expect(page).toHaveURL(/\/songs\/info-test-song$/)
    await expect(heading).toContainText('Info Test Song')
    await expect(page.locator('#library-song-content song-section').first()).toBeVisible()

    await page.goBack()
    await expect(page).toHaveURL(/\/songs$/)
    await expect(heading).toContainText('Song Library')
    await expect(page.locator('#library-key-selector')).toBeHidden()
    expect(await page.evaluate(() => window.sameDocument)).toBe(true)

    await page.goForward()
    await expect(heading).toContainText('Info Test Song')
  })

  test('a song that does not exist sends you back to the list', { tag: '@logic' }, async ({
    page,
  }) => {
    await seedSong(page)
    await page.goto('/songs/no-such-song')
    await expect(page).toHaveURL(/\/songs$/)
    await expect(page.locator('#library-app-header')).toContainText('Song Library')
  })

  test('leaving the library while in edit mode leaves edit mode', { tag: '@logic' }, async ({
    page,
  }) => {
    await seedSong(page)
    await page.goto('/songs/info-test-song')
    await page
      .locator('#library-app-header')
      .getByRole('button', { name: 'Toggle edit mode' })
      .click()
    await expect(page.locator('body')).toHaveClass(/edit-mode/)

    await page.getByRole('button', { name: 'Navigation menu' }).click()
    await page.locator('nav-menu').getByRole('link', { name: 'Account and Teams' }).click()
    await expect(page.locator('account-view')).toBeVisible()
    await expect(page.locator('body')).not.toHaveClass(/edit-mode/)
  })

  test('searching narrows the list', async ({ page }) => {
    await seedSong(page)
    await openApp(page, '/songs')
    await expect(page.locator('song-list')).toContainText('Info Test Song')
    await page.locator('#song-search').fill('zzz-nothing')
    await expect(page.locator('song-list')).toContainText('No songs match your search')
    await page.locator('#song-search').fill('info test')
    await expect(page.locator('song-list')).toContainText('Info Test Song')
  })
})

test.describe('Song info', () => {
  test('info button on the songs page opens the song info dialog', async ({ page }) => {
    await seedSong(page)

    await openApp(page, '/songs/info-test-song')
    // The header shows the song once it has loaded; info refers to it from then on
    await expect(page.locator('#library-app-header')).toContainText('Info Test Song')
    await page.locator('#library-app-header').getByRole('button', { name: 'Information' }).click()

    const modal = page.locator('#library-song-info-dialog app-modal')
    await expect(modal).toHaveAttribute('open', '')
    await expect(modal).toHaveAttribute('heading', 'Info Test Song')
    await expect(page.locator('#library-song-info-dialog song-info')).toContainText('Key')
  })

  test('the song info shows its structures, and one can be edited, on a 320px phone without scrolling sideways', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    // (each its part in the chart, id `id`, and on the sheet, `s` + `id`)
    const section = (id: string, name: string, at: number) => ({
      id: `section-${id}`,
      kind: 'verse',
      name,
      words: true,
      chart: [{ id, label: name, at: [at], relation: 'first' }],
      sheet: [
        {
          id: `s${id}`,
          box: at,
          name: name.toUpperCase(),
          row: 0,
          part: id,
          by: 'name',
          sure: true,
        },
      ],
    })
    const sections = [
      section('v', 'Verse 1', 0),
      section('p', 'Pre-Chorus 1', 1),
      section('c', 'Chorus 1', 2),
      section('i', 'Instrumental 2', 3),
      section('b', 'Bridge (Vamp)', 4),
    ]
    await seedSong(page, {
      form: {
        v: 3,
        made: { chart: 'c', sheet: 's', by: 8 },
        sections,
        unplaced: [],
        structures: {
          sheet: {
            steps: ['sv', 'sp', 'sc', 'si', 'sv', 'sp', 'sc', 'si', 'sb', 'sc', 'sc'],
            sure: false,
            why: ['ending-mark'],
          },
          chart: { steps: ['v', 'p', 'c', 'b'] },
          edited: null,
        },
        default: { structure: 'chart', by: 'code' },
        split: null,
      },
    })
    await openApp(page, '/songs/info-test-song')
    await expect(page.locator('#library-app-header')).toContainText('Info Test Song')
    await page.locator('#library-app-header').getByRole('button', { name: 'Information' }).click()
    const structures = page.locator('#library-song-info-dialog song-structures')
    // (closed at first, saying the default, the lead sheet's; opened, its sections, and nothing from the chart)
    await expect(structures.locator('summary')).toContainText(
      'VERSE 1 · PRE-CHORUS 1 · CHORUS 1 · INSTRUMENTAL 2'
    )
    await structures.locator('summary').click()
    await expect(structures.locator('[data-structure="sheet"] h4')).toContainText(
      'SongSelect lead sheet'
    )
    await expect(structures.locator('[data-structure="chart"]')).toHaveCount(0)
    // (how far the dialog scrolls sideways, and what sticks out: so a failure says what to fix)
    const sideways = () =>
      page.evaluate(() => {
        const dialog = document.querySelector('#library-song-info-dialog')
        const body = dialog?.shadowRoot
          ?.querySelector('app-modal')
          ?.shadowRoot?.querySelector('.modal-body') as HTMLElement
        const edge = body.getBoundingClientRect().left + body.clientWidth
        const out: string[] = []
        const walk = (root: ParentNode, path: string) => {
          for (const element of root.querySelectorAll('*')) {
            const right = element.getBoundingClientRect().right
            const name = `${path} ${element.localName}${element.className ? `.${String(element.className).split(' ').join('.')}` : ''}`
            if (right > edge + 0.5) out.push(`${name} +${Math.round(right - edge)}`)
            if (element.shadowRoot) walk(element.shadowRoot, name)
          }
        }
        walk(dialog?.shadowRoot as ShadowRoot, '')
        return { by: body.scrollWidth - body.clientWidth, out: out.slice(-8) }
      })
    const fits = async () => {
      const { by, out } = await sideways()
      expect(by, out.join('\n')).toBeLessThanOrEqual(0)
    }
    await fits()
    await structures.locator('[data-actions="sheet"]').getByRole('button', { name: 'Edit' }).click()
    await expect(structures.locator('structure-editor')).toBeVisible()
    await fits()
  })

  test('the song info says the melody range, how wide it is, and how it fits', async ({ page }) => {
    await seedSong(page, { range: 'D4-E5' })
    await openApp(page, '/songs/info-test-song')
    await expect(page.locator('#library-app-header')).toContainText('Info Test Song')
    await page.locator('#library-app-header').getByRole('button', { name: 'Information' }).click()

    const info = page.locator('#library-song-info-dialog song-info')
    await expect(info).toContainText('Melody Range')
    await expect(info).toContainText('D4–E5 in G')
    await expect(info).toContainText('9 notes wide (14 semitones)')
    await expect(info.locator('.range-badge')).toHaveAttribute('data-direction', 'high')
  })

  test('the melody range is set in the song info, the key picker follows, and it is kept', async ({
    page,
  }) => {
    await seedSong(page)
    await openApp(page, '/songs/info-test-song')
    const header = page.locator('#library-app-header')
    await expect(header).toContainText('Info Test Song')
    await header.getByRole('button', { name: 'Information' }).click()

    const info = page.locator('#library-song-info-dialog song-info')
    await expect(info).toContainText('None yet')
    await info.getByRole('button', { name: 'Add a range' }).click()
    await info.getByLabel('Lowest note').selectOption({ label: 'D4' })
    await info.getByLabel('Highest note').selectOption({ label: 'E5' })
    await info.getByRole('button', { name: 'Save' }).click()
    await expect(info).toContainText('D4–E5 in G')
    await expect(info).toContainText('9 notes wide (14 semitones)')

    // (the key picker has it, without a reload)
    await page.keyboard.press('Escape')
    await header.getByRole('button', { name: 'Toggle edit mode' }).click()
    const keySelector = page.locator('#library-key-selector')
    await page.locator('#library-musical-metadata').getByRole('button', { name: /^Key/ }).click()
    await expect(keySelector.getByRole('option', { name: /^A\s/ })).toHaveAccessibleName(
      'A +2, E4–F#5, too high'
    )
    await page.keyboard.press('Escape')

    // (and it is in the chart, so it is kept)
    await page.reload()
    await expect(header).toContainText('Info Test Song')
    await header.getByRole('button', { name: 'Information' }).click()
    await expect(info).toContainText('D4–E5 in G')
  })

  test('info button on a setlist song opens the song info dialog', { tag: '@logic' }, async ({
    page,
  }) => {
    await seedSong(page, { setlistId: 'info-test-setlist' })

    await page.goto('/setlist/info-test-setlist/song/0')
    // The header shows the song once it has loaded; info refers to it from then on
    await expect(page.locator('#app-header')).toContainText('Info Test Song')
    await page.locator('#app-header').getByRole('button', { name: 'Information' }).click()

    const modal = page.locator('#song-info-dialog app-modal')
    await expect(modal).toHaveAttribute('open', '')
    await expect(modal).toHaveAttribute('heading', 'Info Test Song')
    // Played in this setlist, so it appears in the history
    await expect(page.locator('#song-info-dialog song-info')).toContainText('Ann')
  })

  test('info button on the setlist overview opens the setlist info dialog', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page, { setlistId: 'info-test-setlist' })

    await page.goto('/setlist/info-test-setlist')
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
    await page.locator('#app-header').getByRole('button', { name: 'Information' }).click()

    const modal = page.locator('#setlist-info-dialog app-modal')
    await expect(modal).toHaveAttribute('open', '')
    await expect(modal).toHaveAttribute('heading', /^Sunday,? 11 October 2026$/)
    const info = page.locator('#setlist-info-dialog setlist-info')
    await expect(info).toContainText('Ann')
    await expect(info).toContainText('1 song')
  })

  test('a leader entered when creating a setlist appears in its info', { tag: '@logic' }, async ({
    page,
  }) => {
    await openApp(page)

    await page.getByRole('button', { name: 'Create new setlist' }).click()
    const form = page.locator('#create-setlist-form')
    await form.getByLabel('Name (optional)').fill('Leader Test')
    await form.getByLabel('Leader (optional)').selectOption('other')
    await form.getByLabel("Leader's name").fill('  Ann  ')
    await form.getByRole('button', { name: 'Create Setlist' }).click()
    await page.waitForURL(/\/setlist\//)

    // The info button does nothing until the new setlist has loaded
    const modal = page.locator('#setlist-info-dialog app-modal')
    await expect(async () => {
      await page.locator('#app-header').getByRole('button', { name: 'Information' }).click()
      await expect(modal).toHaveAttribute('open', '', { timeout: 500 })
    }).toPass()
    await expect(page.locator('#setlist-info-dialog setlist-info')).toContainText('Ann')
  })

  test('setlist details can be edited from the info dialog', async ({ page }) => {
    await seedSong(page, { setlistId: 'edit-test-setlist' })
    await page.goto('/setlist/edit-test-setlist')
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)

    await page.locator('#app-header').getByRole('button', { name: 'Information' }).click()
    const dialog = page.locator('#setlist-info-dialog')
    await dialog.getByRole('button', { name: 'Edit setlist details' }).click()
    const form = dialog.locator('setlist-details-form')
    // The setlist's current leader is selected
    await expect(form.locator('#leader option:checked')).toHaveText('Ann')
    // Type with real key presses: page shortcuts (space starts the song, arrows
    // change song) must leave text fields alone
    await form.getByLabel('Leader (optional)').selectOption('other')
    const leader = form.getByLabel("Leader's name")
    await leader.pressSequentially('Ben Smith')
    await leader.press('ArrowLeft')
    await leader.press('ArrowLeft')
    await leader.pressSequentially('-')
    await expect(leader).toHaveValue('Ben Smi-th')
    await form.getByLabel('Date').fill('2026-10-18')
    await form.getByLabel('Name (optional)').fill('Harvest')
    await form.getByRole('button', { name: 'Save' }).click()

    // Back to read-only, showing the saved details
    const modal = dialog.locator('app-modal')
    await expect(modal).toHaveAttribute('heading', /^Sunday,? 18 October 2026 - Harvest$/)
    await expect(dialog.locator('setlist-info')).toContainText('Ben Smi-th')
    // The page header uses the short format (with the year once 2026 is past)
    await expect(page.locator('#app-header')).toContainText(/Sun,? 18 Oct( 2026)? - Harvest/)

    // Saved: still there after a reload
    await page.reload()
    const saved = await page.evaluate(async () => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const setlist = await db.getSetlist('edit-test-setlist')
      const leader = (await db.getAllPeople()).find(person => person.id === setlist?.leaderId)
      return { ...setlist, leaderName: leader?.name }
    })
    expect(saved).toMatchObject({
      leaderName: 'Ben Smi-th',
      date: '2026-10-18',
      name: 'Harvest',
    })
    expect(saved.leaderId).not.toBe('ann-leader')
  })

  test('a setlist that is not in Drive can be deleted from its info dialog', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page, { setlistId: 'delete-test-setlist' })
    await page.goto('/setlist/delete-test-setlist')
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)

    // Behind the pencil, not on the read-only view
    await page.locator('#app-header').getByRole('button', { name: 'Information' }).click()
    const dialog = page.locator('#setlist-info-dialog')
    await expect(dialog.getByRole('button', { name: 'Delete setlist' })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Edit setlist details' }).click()

    // Asked first: cancelling keeps it
    await dialog.getByRole('button', { name: 'Delete setlist' }).click()
    const confirm = page.locator('#delete-setlist-modal')
    await expect(confirm).toHaveAttribute('open', '')
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(page).toHaveURL(/\/setlist\/delete-test-setlist$/)

    await dialog.getByRole('button', { name: 'Delete setlist' }).click()
    await confirm.getByRole('button', { name: 'Delete' }).click()

    await expect(page).toHaveURL(/\/$/)
    const left = await fromDB(page, 'getSetlist', 'delete-test-setlist')
    expect(left).toBeUndefined()
  })

  test('cancelling a setlist details edit changes nothing', { tag: '@logic' }, async ({ page }) => {
    await seedSong(page, { setlistId: 'cancel-test-setlist' })
    await page.goto('/setlist/cancel-test-setlist')
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)

    await page.locator('#app-header').getByRole('button', { name: 'Information' }).click()
    const dialog = page.locator('#setlist-info-dialog')
    await dialog.getByRole('button', { name: 'Edit setlist details' }).click()
    await dialog.locator('setlist-details-form #leader').selectOption('other')
    await dialog.locator('setlist-details-form #leader-other').fill('Not saved')
    await dialog.locator('setlist-details-form').getByRole('button', { name: 'Cancel' }).click()

    await expect(dialog.locator('setlist-info')).toContainText('Ann')
    const saved = must(
      await page.evaluate(async () => {
        const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
        return (await openDefaultSpace()).getSetlist('cancel-test-setlist')
      })
    )
    expect(saved.leaderId).toBe('ann-leader')
  })
})

test.describe('Song import', () => {
  /** A file for the import page's file picker */
  function chordproFile(name, content, mimeType = '') {
    return { name, mimeType, buffer: Buffer.from(content) }
  }

  test('imports several files into the library at once, and says which are no songs', async ({
    page,
  }) => {
    await seedSong(page)
    await withWaitingSongs(page)
    await page.goto('/import-song')
    const list = page.locator('import-queue')
    await list.getByText('Other ChordPro').click()
    await list.locator('.other .files input').setInputFiles([
      chordproFile('First.cho', '{title: First Song}\n\n{comment: Verse}\n[C]One'),
      // No title in the chart: named after the file
      chordproFile('Second Song.chordpro', '{comment: Verse}\n[D]Two'),
      chordproFile('photo.png', 'not a song', 'image/png'),
    ])

    await expect(page.getByRole('heading', { name: 'Ready to import (2)' })).toBeVisible()
    await expect(list).toContainText('photo.png: This is not a ChordPro chart or a PDF.')
    // Nothing is in the library until it is saved
    expect((await fromDB(page, 'getAllSongs', undefined)).map(s => s.id)).not.toContain(
      'title-firstsong'
    )
    await list.getByRole('button', { name: 'Save them all' }).click()
    await expect(page.locator('saved-songs')).toContainText('2 songs are in your library.')
    const songs = await fromDB(page, 'getAllSongs', undefined)
    expect(songs.map(s => s.id)).toEqual(
      expect.arrayContaining(['title-firstsong', 'title-secondsong'])
    )
  })

  test('imports pasted ChordPro into an existing setlist', { tag: '@logic' }, async ({ page }) => {
    await seedSong(page, { setlistId: 'paste-test-setlist' })
    await withWaitingSongs(page)
    await page.goto('/import-song')
    await page.getByText('Other ChordPro').click()
    // (its section's name typed as words, which is made a section)
    await page
      .getByLabel('Paste ChordPro')
      .fill('{title: Pasted Song}\n{key: E}\n\nVerse 1\n[E]Pasted')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('link', { name: 'Pasted Song' }).click()

    await expect(page.getByRole('heading', { name: 'Does Pasted Song look right?' })).toBeVisible()
    await expect(page.locator('song-section').getByText('Verse 1')).toBeVisible()
    await page.getByRole('button', { name: 'Save without checking' }).click()
    await expect(page.getByText('Pasted Song is in your library.')).toBeVisible()
    await page.locator('saved-songs select').selectOption('paste-test-setlist')
    await page.getByRole('button', { name: 'Add to Setlist' }).click()
    await page.waitForURL(/\/setlist\/paste-test-setlist/)

    const setlist = await fromDB(page, 'getSetlist', 'paste-test-setlist')
    expect(setlist.songs.map(s => s.songId)).toEqual(['title-info-test-song', 'title-pastedsong'])
  })
})

test.describe('SongSelect bookmarklet help on the import page', () => {
  const open = async (page: Page) => {
    await withWaitingSongs(page)
    await page.goto('/import-song')
    await page.getByText('From SongSelect', { exact: true }).click()
    await page.getByText('import in one click, with a bookmarklet').click()
  }

  test('hides the phone and tablet tip on a computer', async ({ page }) => {
    await open(page)
    await expect(page.locator('.touch-tip')).toBeHidden()
    await expect(page.getByText('Ctrl+D or Cmd+D')).toBeVisible()
  })

  test.describe('on a phone', () => {
    test.use({ isMobile: true, hasTouch: true, viewport: { width: 412, height: 900 } })

    test('hides the instructions that need a keyboard or bookmarks bar', async ({ page }) => {
      await open(page)
      await expect(page.getByText('Ctrl+D or Cmd+D')).toBeHidden()
      await expect(page.getByText('Drag this button to your bookmarks bar')).toBeHidden()
      await expect(page.getByText('of any page, then edit it')).toBeVisible()
    })

    test('suggests importing the ChordPro file instead', async ({ page }) => {
      await open(page)
      await expect(page.locator('.touch-tip')).toBeVisible()
      await expect(page.locator('.touch-tip')).toContainText('Import ChordPro Files')
    })
  })
})
