// A setlist's song settings and the media player's settings

import type { MusicalMetadataDisplay } from '../src/components/musical-metadata-display.ts'
import type { SongSettingsPopover } from '../src/components/song-settings-popover.ts'
import type { ChordProRecord } from '../src/js/data-types.ts'
import { expect, fromDB, openSeededSong, seedSong, test } from './fixtures.ts'
import { must } from './must.ts'

test.describe('Song settings', () => {
  test("this user's click and pad choices for a song stay on this device, and reach the player", async ({
    page,
  }) => {
    await seedSong(page, { setlistId: 'media-prefs-setlist' })
    const openSong = () => openSeededSong(page, 'media-prefs-setlist')
    await openSong()
    // Not here: it is on the player, which edits the song being viewed
    await expect(page.locator('song-settings-popover').getByLabel('Click:')).toHaveCount(0)
    const player = page.locator('#media-player')
    await player.evaluate(element => {
      ;(element as unknown as { _collapsed: boolean })._collapsed = false
    })
    const speed = player.getByRole('button', { name: 'Double-speed click for this song' })
    await expect(speed).toHaveAttribute('aria-pressed', 'false')
    await speed.click()

    // The player is told
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              document.getElementById('media-player') as unknown as {
                _currentDoubleClick?: boolean
              }
            )._currentDoubleClick
        )
      )
      .toBe(true)

    // It is this user's, on this device: nothing in the setlist
    const setlist = await fromDB(page, 'getSetlist', 'media-prefs-setlist')
    expect(JSON.stringify(setlist)).not.toContain('doubleClick')

    await openSong()
    await player.evaluate(element => {
      ;(element as unknown as { _collapsed: boolean })._collapsed = false
    })
    await expect(
      player.getByRole('button', { name: 'Double-speed click for this song' })
    ).toHaveAttribute('aria-pressed', 'true')
  })

  test("the setlist's BPM survives a reload, over the library song's own", {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page, { setlistId: 'bpm-test-setlist' })
    // Give the library song a tempo of its own
    await page.evaluate(async () => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const chart = (await db.getChordPro('chordpro-info-test')) as ChordProRecord
      await db.saveChordPro({
        ...chart,
        content: chart.content.replace('{key: G}', '{key: G}\n{tempo: 72}'),
      })
    })
    const metadata = page.locator('#musical-metadata')
    const openSong = () => openSeededSong(page, 'bpm-test-setlist')

    await openSong()
    await expect
      .poll(() => metadata.evaluate(element => (element as MusicalMetadataDisplay).bpm))
      .toBe(72)
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    await expect(metadata).toHaveAttribute('edit-mode')
    await metadata.click()
    const popover = page.locator('song-settings-popover')
    await popover.getByRole('button', { name: 'Increase BPM' }).click()
    await expect(popover.locator('.bpm-value')).toHaveText('73')
    await expect
      .poll(() => metadata.evaluate(element => (element as MusicalMetadataDisplay).bpm))
      .toBe(73)
    const setlist = await fromDB(page, 'getSetlist', 'bpm-test-setlist')
    expect(setlist.songs[0].tempo).toBe(73)

    await openSong()
    await expect
      .poll(() => metadata.evaluate(element => (element as MusicalMetadataDisplay).bpm))
      .toBe(73)
  })

  test('the song settings show no capo, label or value, while the capo is off', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page, { setlistId: 'no-capo-setlist' })
    await openSeededSong(page, 'no-capo-setlist')
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    await page.locator('#musical-metadata').click()

    const popover = page.locator('song-settings-popover')
    await expect(popover.getByRole('button', { name: /^Key/ })).toBeVisible()
    await expect(popover.getByRole('button', { name: /^Capo/ })).toBeHidden()
    await expect(popover.locator('#capo-selector')).toBeHidden()
    // (nor the bar under the header)
    await expect(page.locator('song-bar').getByRole('button', { name: /^Capo:/ })).toHaveCount(0)

    // The BPM row is still a row of its own, under the key
    const key = await popover.getByRole('button', { name: /^Key/ }).boundingBox()
    const bpm = await popover.getByRole('button', { name: 'Decrease BPM' }).boundingBox()
    expect(must(bpm).y).toBeGreaterThan(must(key).y + must(key).height - 1)
  })

  test('choosing a capo in the bar under the header changes it, and keeps it', async ({ page }) => {
    await seedSong(page, { setlistId: 'capo-test-setlist' })
    await page.evaluate(() => localStorage.setItem('enable_capo', 'true'))
    await openSeededSong(page, 'capo-test-setlist')
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()

    const bar = page.locator('song-bar')
    await bar.getByRole('button', { name: /^Capo:/ }).click()
    await bar.getByRole('option', { name: /^2\b/ }).click()
    await expect(bar.getByRole('button', { name: /^Capo:/ })).toHaveText(/2$/)
    const capoShown = () =>
      page.locator('#musical-metadata').evaluate(m => (m as MusicalMetadataDisplay).capoValue)
    await expect.poll(capoShown).toBe(2)

    // ...and after a reload
    await page.reload()
    await expect(page.locator('#app-header')).toContainText('Info Test Song')
    await expect.poll(capoShown).toBe(2)
  })

  test('resetting a song puts back its key, capo and tempo, and keeps them put', async ({
    page,
  }) => {
    await seedSong(page, { setlistId: 'reset-all-setlist' })
    await page.evaluate(async () => {
      localStorage.setItem('enable_capo', 'true')
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const chart = (await db.getChordPro('chordpro-info-test')) as ChordProRecord
      await db.saveChordPro({
        ...chart,
        content: chart.content.replace('{key: G}', '{key: G}\n{tempo: 72}'),
      })
    })
    await openSeededSong(page, 'reset-all-setlist')
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    const metadata = page.locator('#musical-metadata')
    const popover = page.locator('song-settings-popover')
    const shown = () =>
      metadata.evaluate(element => {
        const m = element as MusicalMetadataDisplay
        return { key: m.keyValue, bpm: m.bpm, capo: m.capoValue }
      })
    // (the setlist plays it in A; the chart's own key is G)
    await expect.poll(shown).toMatchObject({ key: 'A', bpm: 72 })

    // Change all three: the capo in the bar under the header, the tempo and key in the settings
    const bar = page.locator('song-bar')
    await bar.getByRole('button', { name: /^Capo:/ }).click()
    await bar.getByRole('option', { name: /^2\b/ }).click()
    await metadata.click()
    await popover.getByRole('button', { name: 'Increase BPM' }).click()
    await popover.getByRole('button', { name: /^Key/ }).click()
    await popover.getByRole('option', { name: /^D\b/ }).first().click()
    await expect.poll(shown).toMatchObject({ key: 'D', bpm: 73, capo: 2 })

    // Reset it: to the song's own key, tempo and no capo
    await popover.getByRole('button', { name: 'Reset to Defaults' }).click()
    const modal = page.locator('#reset-confirm-modal')
    await expect(modal).toHaveAttribute('open', '')
    await modal.locator('.modal-btn-confirm').click()
    await expect.poll(shown).toMatchObject({ key: 'G', bpm: 72, capo: 0 })

    // ...and it stays that way
    await expect
      .poll(async () => (await fromDB(page, 'getSetlist', 'reset-all-setlist')).songs[0].key)
      .toBe('G')
    await page.reload()
    await expect(page.locator('#app-header')).toContainText('Info Test Song')
    await expect.poll(shown).toMatchObject({ key: 'G', bpm: 72, capo: 0 })
  })

  test('asking to reset a song closes the settings popover, which would cover the question', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page, { setlistId: 'reset-test-setlist' })
    await openSeededSong(page, 'reset-test-setlist')
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    await expect(page.locator('#musical-metadata')).toHaveAttribute('edit-mode')
    await page.locator('#musical-metadata').click()
    const popover = page.locator('song-settings-popover')
    await expect
      .poll(() => popover.evaluate(element => (element as SongSettingsPopover).isOpen()))
      .toBe(true)

    await popover.getByRole('button', { name: 'Reset to Defaults' }).click()
    const modal = page.locator('#reset-confirm-modal')
    await expect(modal).toHaveAttribute('open', '')
    expect(await popover.evaluate(element => (element as SongSettingsPopover).isOpen())).toBe(false)

    await modal.getByRole('button', { name: 'Cancel' }).click()
    await expect(modal).not.toHaveAttribute('open', '')
  })
})

test.describe('Media player settings', () => {
  test("the player's settings open in a modal, which Esc closes", async ({ page }) => {
    await seedSong(page, { setlistId: 'player-modal-setlist' })
    await page.goto('/setlist/player-modal-setlist')
    const player = page.locator('media-player')
    await player.getByRole('button', { name: 'Expand player' }).click()
    await player.getByRole('button', { name: 'Settings' }).click()

    const modal = player.locator('app-modal')
    await expect(modal).toHaveAttribute('open', '')
    await expect(modal.getByRole('checkbox', { name: 'Enable Pads' })).toBeVisible()
    // Esc still closes it after a click inside
    await modal.getByText('Background pad audio playback').click()
    await page.keyboard.press('Escape')
    await expect(modal).not.toHaveAttribute('open', '')
    await expect(modal.locator('media-player-settings')).toBeHidden()
  })

  test("the menu opens the player's settings over the setlist, which is not left, and they fit a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await seedSong(page, { setlistId: 'player-menu-setlist' })
    await page.goto('/setlist/player-menu-setlist')
    const address = page.url()
    await page.locator('app-header').getByRole('button', { name: 'Menu' }).click()
    await page.locator('nav-menu').getByRole('button', { name: 'Media Player' }).click()

    const modal = page.locator('nav-menu app-modal[heading="Media Player Settings"]')
    const on = modal.getByRole('checkbox', { name: 'Enable Media Player' })
    await expect(on).toBeVisible()
    expect(page.url()).toBe(address)
    const over = () =>
      modal.locator('.modal-body').evaluate(element => ({
        sideways: element.scrollWidth - element.clientWidth,
        down: element.scrollHeight - element.clientHeight,
      }))
    await expect.poll(over).toEqual({ sideways: 0, down: 0 })
    // The narrowest phone, with all of it unfolded and a pad set to upload: it may scroll down there, never sideways
    await page.setViewportSize({ width: 320, height: 568 })
    await modal.getByText('Click options').click()
    await modal.getByText('Pad options').click()
    await modal
      .getByRole('combobox', { name: 'Pad Sound Set' })
      .selectOption('Upload a new pad set…')
    await expect(modal.locator('pad-set-upload')).toBeVisible()
    expect((await over()).sideways).toBe(0)

    // Off and on again, with the setlist still there under it
    await on.click()
    await expect(page.locator('media-player')).toBeHidden()
    await on.click()
    await expect(page.locator('media-player')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(modal).not.toHaveAttribute('open', '')
    expect(page.url()).toBe(address)
  })

  test("the player's settings fit a phone, with the click's and the pads' folded away", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await seedSong(page, { setlistId: 'player-phone-setlist' })
    await page.goto('/setlist/player-phone-setlist')
    const player = page.locator('media-player')
    await player.getByRole('button', { name: 'Expand player' }).click()
    await player.getByRole('button', { name: 'Settings' }).click()
    await expect(player.getByRole('checkbox', { name: 'Enable Pads' })).toBeVisible()
    const body = player.locator('app-modal .modal-body')
    const over = () =>
      body.evaluate(element => ({
        sideways: element.scrollWidth - element.clientWidth,
        down: element.scrollHeight - element.clientHeight,
      }))
    const downbeat = player.getByRole('checkbox', { name: 'Emphasise downbeat' })
    await expect(downbeat).toBeHidden()
    const loudest = player.getByRole('combobox', { name: 'Maximum pad volume' })
    await expect(loudest).toBeHidden()
    await expect.poll(over).toEqual({ sideways: 0, down: 0 })

    // The narrowest phone, folded and not: it may scroll down there, never sideways
    await page.setViewportSize({ width: 320, height: 568 })
    expect((await over()).sideways).toBe(0)
    await player.getByText('Click options').click()
    await expect(downbeat).toBeVisible()
    await player.getByText('Pad options').click()
    await expect(loudest).toHaveValue('50')
    expect((await over()).sideways).toBe(0)
  })

  test('its checkboxes work from the keyboard, and are off limits while the player is off', async ({
    page,
  }) => {
    await page.goto('/media')
    const settings = page.locator('media-player-settings')
    const player = settings.getByRole('checkbox', { name: 'Enable Media Player' })
    const pads = settings.getByRole('checkbox', { name: 'Enable Pads' })
    await expect(player).toBeChecked()

    await expect(pads).toBeChecked()
    await pads.focus()
    await page.keyboard.press('Space')
    await expect(pads).not.toBeChecked()

    await player.focus()
    await page.keyboard.press('Space')
    await expect(player).not.toBeChecked()
    await expect(pads).toBeDisabled()
    await expect(settings.getByRole('checkbox', { name: 'Stereo Split (L/R)' })).toBeDisabled()
  })

  test('turning the media player off in preferences hides it on setlists', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page, { setlistId: 'player-test-setlist' })

    await page.goto('/setlist/player-test-setlist')
    await expect(page.locator('media-player')).toBeVisible()

    await page.goto('/media')
    const masterToggle = page.getByRole('checkbox', { name: 'Enable Media Player' })
    await masterToggle.click()
    await expect(masterToggle).not.toBeChecked()

    await page.goto('/setlist/player-test-setlist')
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
    await expect(page.locator('media-player')).toBeHidden()
  })
})

test.describe('The melody range in the song settings', () => {
  test("a setlist's key picker marks each key by how the song's range fits it", async ({
    page,
  }) => {
    // written in G (D4–E5); this setlist has the song in A: F#5, too high
    await seedSong(page, { setlistId: 'range-test-setlist', range: 'D4-E5' })
    await openSeededSong(page, 'range-test-setlist')
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    await page.locator('#musical-metadata').click()
    const key = page.locator('#key-selector')
    await expect(key.getByRole('button', { name: /^Key/ })).toHaveAccessibleName('Key: A')
    await key.getByRole('button', { name: /^Key/ }).click()
    // (the key in use is marked in the list, where keys are chosen: A is F#5, too high)
    await expect(key.getByRole('option', { name: /^A,/ })).toHaveAccessibleName(
      'A, E4–F#5, too high'
    )
    // (the hints are the distance from the key in use, A; the range is the chart's, from G)
    await expect(key.getByRole('option', { name: /^F\s/ })).toHaveAccessibleName(
      'F -4, C4–D5, high'
    )
    await expect(key.getByRole('option', { name: /^E\s/ })).toHaveAccessibleName(
      'E -5, B3–C#5, in range'
    )
  })
})

test.describe('Popups in the song settings', () => {
  test('a tap outside the key picker, or Esc, closes it and leaves the settings open', async ({
    page,
  }) => {
    await seedSong(page, { setlistId: 'popup-test-setlist' })
    await openSeededSong(page, 'popup-test-setlist')
    await page.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
    await expect(page.locator('#musical-metadata')).toHaveAttribute('edit-mode')
    await page.locator('#musical-metadata').click()
    const settings = page.locator('song-settings-popover')
    await expect
      .poll(() => settings.evaluate(element => (element as SongSettingsPopover).isOpen()))
      .toBe(true)

    const key = page.locator('#key-selector')
    const options = key.getByRole('listbox')
    const keyButton = key.getByRole('button', { name: /^Key/ })
    await keyButton.click()
    await expect(options).toBeVisible()
    await expect(keyButton).toHaveAttribute('aria-expanded', 'true')

    // A tap outside. (iPadOS before 18.3 left a popover open for this.)
    await page.mouse.click(5, 300)
    await expect(options).toBeHidden()
    await expect(keyButton).toHaveAttribute('aria-expanded', 'false')
    expect(await settings.evaluate(element => (element as SongSettingsPopover).isOpen())).toBe(true)

    await keyButton.click()
    await expect(options).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(options).toBeHidden()
    expect(await settings.evaluate(element => (element as SongSettingsPopover).isOpen())).toBe(true)

    // The next Esc is the settings'
    await page.keyboard.press('Escape')
    await expect
      .poll(() => settings.evaluate(element => (element as SongSettingsPopover).isOpen()))
      .toBe(false)
  })
})
