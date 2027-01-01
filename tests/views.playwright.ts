import type { MediaPlayer } from '../src/components/media-player.ts'
import { enterEditMode, expect, openApp, seedSetlist, seedSong, test } from './fixtures.ts'
import { must } from './must.ts'

// The pages that are views of the app shell change in place: the document, and
// anything living in it (the media player, to come), stays.

/** Mark the document, to tell later whether it was replaced */
const markDocument = page =>
  page.evaluate(() => {
    window.sameDocument = true
  })
const isSameDocument = page => page.evaluate(() => window.sameDocument === true)

async function chooseFromMenu(page, name) {
  await page.getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('link', { name }).click()
}

test.describe('Moving between views', () => {
  test('a menu link to a view shows it without loading the page', async ({ page }) => {
    await openApp(page, '/')
    await expect(page.locator('home-view')).toBeVisible()
    await markDocument(page)

    await chooseFromMenu(page, 'Account and Teams')

    await expect(page).toHaveURL(/\/account$/)
    await expect(page).toHaveTitle('Account and Teams - Chordless')
    await expect(page.locator('account-view')).toBeVisible()
    await expect(page.locator('home-view')).toHaveCount(0)
    expect(await isSameDocument(page)).toBe(true)
    // The menu closes when the route changes
    await expect(page.locator('nav-menu .nav-menu-popover')).toBeHidden()
  })

  test('the back and forward buttons move between views', async ({ page }) => {
    await openApp(page, '/')
    await markDocument(page)
    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()

    await page.goBack()
    await expect(page.locator('home-view')).toBeVisible()
    await expect(page.locator('account-view')).toHaveCount(0)
    await expect(page).toHaveTitle('Chordless')
    await expect(page).toHaveURL(/\/$/)

    await page.goForward()
    await expect(page.locator('account-view')).toBeVisible()
    await expect(page).toHaveTitle('Account and Teams - Chordless')
    expect(await isSameDocument(page)).toBe(true)
  })

  test('opening a view by its URL, and reloading it, shows it', async ({ page }) => {
    await openApp(page, '/account')
    await expect(page.locator('account-view')).toBeVisible()
    await page.reload()
    await expect(page.locator('account-view')).toBeVisible()
    await expect(page).toHaveTitle('Account and Teams - Chordless')
  })

  for (const [path, tag, title] of [
    ['/', 'home-view', 'Chordless'],
    ['/account', 'account-view', 'Account and Teams - Chordless'],
    ['/preferences', 'preferences-view', 'Preferences - Chordless'],
    ['/import-song', 'import-song-view', 'Import Songs - Chordless'],
    ['/songs', 'library-view', 'Song Library - Chordless'],
    ['/about', 'about-view', 'About - Chordless'],
    ['/device', 'device-view', 'This device - Chordless'],
    ['/contact', 'contact-view', 'Contact - Chordless'],
    ['/speed-test', 'speed-test-view', 'Speed test - Chordless'],
    ['/downloads-test', 'downloads-test-view', 'Downloads test - Chordless'],
  ]) {
    test(`${path} opens ${tag}, titled ${title}`, { tag: '@logic' }, async ({ page }) => {
      await openApp(page, path)
      await expect(page.locator(tag)).toBeVisible()
      await expect(page).toHaveTitle(title)
      // The only view in the outlet
      await expect(page.locator('#view-outlet > *')).toHaveCount(1)
    })
  }

  for (const [from, link, tag, title] of [
    ['/', 'Import Songs', 'import-song-view', 'Import Songs - Chordless'],
    ['/', 'Song Library', 'library-view', 'Song Library - Chordless'],
    ['/account', 'Setlists', 'home-view', 'Chordless'],
  ]) {
    test(`the menu's ${link} link, from ${from}, shows ${tag} without loading a page`, {
      tag: '@logic',
    }, async ({ page }) => {
      await openApp(page, from)
      await markDocument(page)
      await chooseFromMenu(page, link)
      await expect(page.locator(tag)).toBeVisible()
      await expect(page).toHaveTitle(title)
      await expect(page.locator('#view-outlet > *')).toHaveCount(1)
      expect(await isSameDocument(page)).toBe(true)
    })
  }

  test('opening a setlist from the home page shows it without loading the page', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSetlist(page, { setlistId: 'link-setlist' })
    await openApp(page, '/')
    await markDocument(page)
    const group = page.locator('setlist-group').first()
    if ((await group.getAttribute('expanded')) === null) await group.getByRole('button').click()
    await group.getByRole('link').first().click()
    await expect(page).toHaveURL(/\/setlist\/link-setlist$/)
    await expect(page).toHaveTitle(/^Sun,? 11 Oct - Chordless$/)
    await expect(page.locator('setlist-view')).toBeVisible()
    await expect(page.locator('setlist-overview')).toBeVisible()
    expect(await isSameDocument(page)).toBe(true)
  })

  test('the media player lives in the shell, and shows only while playing off a setlist', async ({
    page,
  }) => {
    await openApp(page, '/')
    const player = page.locator('#media-player')
    await expect(player).toHaveCount(1)
    await expect(player).toBeHidden()
    await markDocument(page)

    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()
    await expect(player).toBeHidden()

    // Playing shows it wherever you are, and it's the same player throughout
    await player.evaluate(element => {
      ;(element as MediaPlayer)._activeSongId = 'a-song'
    })
    await expect(player).toBeVisible()
    await expect(player).toHaveAttribute('active', '')
    await chooseFromMenu(page, 'Song Library')
    await expect(page.locator('library-view')).toBeVisible()
    await expect(player).toBeVisible()
    expect(await isSameDocument(page)).toBe(true)

    await player.evaluate(element => {
      ;(element as MediaPlayer)._activeSongId = null
    })
    await expect(player).toBeHidden()
  })

  test('the page title reaches screen readers when the view changes', { tag: '@logic' }, async ({
    page,
  }) => {
    await openApp(page, '/')
    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('#route-announcer')).toHaveText('Account and Teams - Chordless')
  })
})

test.describe('The setlist view', () => {
  test('opening a song, and going back, moves through the history without loading a page', async ({
    page,
  }) => {
    const url = await seedSetlist(page)
    await page.goto(url)
    const header = page.locator('#app-header')
    await expect(header).toContainText(/Sun,? 11 Oct/)
    await markDocument(page)

    await page.locator('setlist-overview song-card').first().click()
    await expect(page).toHaveURL(/\/setlist\/seeded-setlist\/song\/0$/)
    await expect(header).toContainText('Alpha')

    await page.goBack()
    await expect(page).toHaveURL(/\/setlist\/seeded-setlist$/)
    await expect(header).toContainText(/Sun,? 11 Oct/)

    await page.goForward()
    await expect(header).toContainText('Alpha')
    expect(await isSameDocument(page)).toBe(true)
  })

  test('a song that is not in the setlist shows the overview', { tag: '@logic' }, async ({
    page,
  }) => {
    const url = await seedSetlist(page)
    await page.goto(`${url}/song/99`)
    await expect(page).toHaveURL(/\/setlist\/seeded-setlist$/)
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
  })

  test('the menu lists the setlist songs only while on the setlist', { tag: '@logic' }, async ({
    page,
  }) => {
    const url = await seedSetlist(page)
    await page.goto(url)
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
    await markDocument(page)

    await page.getByRole('button', { name: 'Navigation menu' }).click()
    await expect(page.locator('nav-menu').getByRole('button', { name: 'Alpha' })).toBeVisible()

    await page.locator('nav-menu').getByRole('link', { name: 'Account and Teams' }).click()
    await expect(page.locator('account-view')).toBeVisible()
    await page.getByRole('button', { name: 'Navigation menu' }).click()
    await expect(
      page.locator('nav-menu').getByRole('link', { name: 'Account and Teams' })
    ).toBeVisible()
    await expect(page.locator('nav-menu').getByRole('button', { name: 'Alpha' })).toHaveCount(0)
    expect(await isSameDocument(page)).toBe(true)
  })

  test('the keyboard shortcuts of the setlist stop when it is left', async ({ page }) => {
    const url = await seedSetlist(page)
    await page.goto(`${url}/song/0`)
    await expect(page.locator('#app-header')).toContainText('Alpha')
    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()

    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    await expect(page).toHaveURL(/\/account$/)
  })

  test('leaving a setlist in edit mode leaves edit mode', async ({ page }) => {
    const url = await seedSetlist(page)
    // A song's edit mode is set on <body>, which outlives the view
    await page.goto(`${url}/song/0`)
    await expect(page.locator('#app-header')).toContainText('Alpha')
    await enterEditMode(page)
    await expect(page.locator('body')).toHaveClass(/edit-mode/)

    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()
    await expect(page.locator('body')).not.toHaveClass(/edit-mode/)
  })

  test('the media player, and its audio, carry on across a move off the setlist', async ({
    page,
  }) => {
    const url = await seedSetlist(page)
    await page.goto(url)
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
    const player = page.locator('#media-player')
    await expect(player).toBeVisible()

    // Keep hold of the player's audio, and pretend a song is playing
    await player.evaluate(element => {
      window.playerElement = element
      window.audioContext = (element as MediaPlayer)._audioContext
      ;(element as MediaPlayer)._activeSongId = 'a-song'
    })

    await chooseFromMenu(page, 'Song Library')
    await expect(page.locator('library-view')).toBeVisible()
    await chooseFromMenu(page, 'Setlists')
    await expect(page.locator('home-view')).toBeVisible()

    const same = await page.evaluate(() => {
      const element = document.getElementById('media-player') as MediaPlayer
      return {
        sameElement: element === window.playerElement,
        sameAudio:
          (element as MediaPlayer)._audioContext === window.audioContext &&
          window.audioContext !== undefined,
        stillActive: element.hasAttribute('active'),
      }
    })
    expect(same).toEqual({ sameElement: true, sameAudio: true, stillActive: true })
    await expect(player).toBeVisible()
  })

  test('a song goes on playing when edit mode is left with Esc, on the overview and in the library', async ({
    page,
  }) => {
    await page.goto(await seedSetlist(page))
    await page.locator('setlist-overview song-card').first().click()
    await expect(page.locator('#app-header')).toContainText('Alpha')
    const player = page.locator('#media-player')
    // (the songs here have no tempo: one is given, for a click that really runs)
    await player.evaluate((element: MediaPlayer) => {
      element._currentBpm = 100
      element._clickOn = true
    })
    const isRunning = () =>
      player.evaluate((element: MediaPlayer) => element._metronomeController?.isRunning)
    await player.locator('.tab').getByRole('button', { name: 'Start song' }).click()
    await expect.poll(isRunning).toBe(true)

    await page.getByRole('button', { name: 'Toggle edit mode' }).click()
    await expect(page.locator('body')).toHaveClass(/edit-mode/)
    await page.keyboard.press('Escape')
    await expect(page.locator('body')).not.toHaveClass(/edit-mode/)
    await page.keyboard.press('Escape')
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    expect(await isRunning()).toBe(true)

    // (and off the setlist the player is there, to stop it with)
    await chooseFromMenu(page, 'Song Library')
    await expect(page.locator('library-view')).toBeVisible()
    await expect(player.locator('.tab')).toBeInViewport({ ratio: 1 })
    expect(await isRunning()).toBe(true)

    await player.locator('.tab').getByRole('button', { name: 'Stop' }).click()
    await expect.poll(isRunning).toBe(false)
    await expect(player).toBeHidden()
  })

  test('a URL that is no page shows the not-found view', { tag: '@logic' }, async ({ page }) => {
    await openApp(page, '/')
    await page.goto('/no/such/page')
    await expect(page.locator('not-found-view')).toBeVisible()
    await expect(page).toHaveTitle('Not found - Chordless')
    await page.getByRole('link', { name: 'Go to the setlists' }).click()
    await expect(page.locator('home-view')).toBeVisible()
  })
})

test.describe('Coming back to a view', () => {
  test('the library search is in the URL, so back, forward and reload keep it', async ({
    page,
  }) => {
    await seedSong(page)
    await openApp(page, '/songs')
    await markDocument(page)
    await page.locator('#song-search').fill('info')
    await expect(page).toHaveURL(/\/songs\?q=info$/)
    await expect(page.locator('song-list')).toContainText('Info Test Song')
    await page.locator('#song-search').fill('zzz-nothing')
    await expect(page).toHaveURL(/\/songs\?q=zzz-nothing$/)

    // Leaving and coming back
    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()
    await page.goBack()
    await expect(page.locator('library-view')).toBeVisible()
    await expect(page.locator('#song-search')).toHaveValue('zzz-nothing')
    await expect(page.locator('song-list')).toContainText('No songs match your search')
    expect(await isSameDocument(page)).toBe(true)

    // ...and a reload
    await page.reload()
    await expect(page.locator('#song-search')).toHaveValue('zzz-nothing')
    await expect(page.locator('song-list')).toContainText('No songs match your search')
  })

  test('a link to a search fills the box and filters the list', { tag: '@logic' }, async ({
    page,
  }) => {
    await seedSong(page)
    await page.goto('/songs?q=info')
    await expect(page.locator('#song-search')).toHaveValue('info')
    await expect(page.locator('song-list')).toContainText('Info Test Song')
  })

  test('typing a search changes the URL in place, not the history', async ({ page }) => {
    await seedSong(page)
    await openApp(page, '/')
    await chooseFromMenu(page, 'Song Library')
    await expect(page.locator('library-view')).toBeVisible()
    for (const text of ['i', 'in', 'inf']) {
      await page.locator('#song-search').fill(text)
    }
    await expect(page).toHaveURL(/\/songs\?q=inf$/)

    // One step back is the page before the library, not an earlier search
    await page.goBack()
    await expect(page.locator('home-view')).toBeVisible()
  })

  test('clearing the search takes it out of the URL', { tag: '@logic' }, async ({ page }) => {
    await seedSong(page)
    await page.goto('/songs?q=info')
    await expect(page.locator('#song-search')).toHaveValue('info')
    await page.locator('#song-search').fill('')
    await expect(page).toHaveURL(/\/songs$/)
  })

  test.describe('the × in the search box', () => {
    test.use({ hasTouch: true })

    test('is there after coming back from a song, and a touch clears the box and puts the cursor in it', async ({
      page,
    }) => {
      await seedSong(page)
      await openApp(page, '/songs')
      const box = page.locator('#song-search')
      await box.fill('info')
      await expect(page).toHaveURL(/\/songs\?q=info$/)
      await page.locator('song-card').first().click()
      await expect(page.locator('library-view song-content')).toBeVisible()
      await page.goBack()
      await expect(page).toHaveURL(/\/songs\?q=info$/)
      await expect(box).toHaveValue('info')
      await expect(box).toBeInViewport({ ratio: 1 })
      await expect(box).not.toBeFocused()

      // (the list slides in from the left, and the box is all in view a little before it is still: it is measured once it is)
      const slide = page.locator('#songs-content-container')
      await expect.poll(() => slide.evaluate(element => element.scrollLeft)).toBe(0)

      // (it is the browser's own, which no locator finds: the end of the box is looked at, and pressed)
      const at = must(await box.boundingBox())
      const end = { x: at.x + at.width - 50, y: at.y + 4, width: 44, height: at.height - 8 }
      const shown = await page.screenshot({ clip: end })
      // By its edge: it is 44px across, not the browser's small one
      await page.touchscreen.tap(end.x + 6, at.y + at.height / 2)
      await expect(box).toHaveValue('')
      await expect(box).toBeFocused()
      await expect(page).toHaveURL(/\/songs$/)

      // With nothing to clear it is not there
      await box.blur()
      const empty = await page.screenshot({ clip: end })
      expect(shown.equals(empty)).toBe(false)
    })
  })

  test('a new visit to the library starts with no search', { tag: '@logic' }, async ({ page }) => {
    await seedSong(page)
    await openApp(page, '/songs')
    await page.locator('#song-search').fill('info')
    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()

    await chooseFromMenu(page, 'Song Library')
    await expect(page.locator('library-view')).toBeVisible()
    await expect(page.locator('#song-search')).toHaveValue('')
  })

  test('the home page keeps the years that were opened', { tag: '@logic' }, async ({ page }) => {
    await seedSong(page, { setlistId: 'recent-setlist' })
    await page.evaluate(async () => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const now = new Date().toISOString()
      await db.saveSetlist({
        id: 'old-setlist',
        date: '2021-03-07',
        time: '10:30',
        type: 'Church Service',
        name: '',
        songs: [],
        createdDate: now,
        modifiedDate: now,
      })
    })
    await page.goto('/')
    const old = page.locator('setlist-group').filter({ hasText: '2021' })
    await expect(old).toBeVisible()
    await expect(old).not.toHaveAttribute('expanded', '')
    await old.getByRole('button', { name: /2021/ }).click()
    await expect(old).toHaveAttribute('expanded', '')

    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()
    await page.goBack()

    await expect(page.locator('home-view')).toBeVisible()
    await expect(old).toHaveAttribute('expanded', '')
  })

  test('a song comes back scrolled to where it was left', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 })
    await page.goto(`${await seedSetlist(page)}/song/0`)
    await expect(page.locator('#app-header')).toContainText('Alpha')
    const song = page.locator('#song-0')
    await song.evaluate(element => {
      element.scrollTop = 300
    })
    await expect.poll(() => song.evaluate(element => element.scrollTop)).toBeGreaterThan(200)
    const left = await song.evaluate(element => element.scrollTop)

    await chooseFromMenu(page, 'Account and Teams')
    await expect(page.locator('account-view')).toBeVisible()
    await page.goBack()

    await expect(page.locator('#app-header')).toContainText('Alpha')
    await expect
      .poll(() => page.locator('#song-0').evaluate(element => element.scrollTop))
      .toBe(left)
  })

  test('a song stays scrolled through a reload', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 })
    await page.goto(`${await seedSetlist(page)}/song/0`)
    await expect(page.locator('#app-header')).toContainText('Alpha')
    await page.locator('#song-0').evaluate(element => {
      element.scrollTop = 300
    })
    await expect.poll(() => page.locator('#song-0').evaluate(e => e.scrollTop)).toBeGreaterThan(200)
    const left = await page.locator('#song-0').evaluate(element => element.scrollTop)

    await page.reload()

    await expect(page.locator('#app-header')).toContainText('Alpha')
    await expect.poll(() => page.locator('#song-0').evaluate(e => e.scrollTop)).toBe(left)
  })

  test('the home page keeps the years that were opened through a reload', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page, { setlistId: 'recent-setlist' })
    await page.evaluate(async () => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      const now = new Date().toISOString()
      await db.saveSetlist({
        id: 'old-setlist',
        date: '2021-03-07',
        time: '10:30',
        type: 'Church Service',
        name: '',
        songs: [],
        createdDate: now,
        modifiedDate: now,
      })
    })
    await page.goto('/')
    const old = page.locator('setlist-group').filter({ hasText: '2021' })
    await old.getByRole('button', { name: /2021/ }).click()
    await expect(old).toHaveAttribute('expanded', '')

    await page.reload()

    await expect(page.locator('home-view')).toBeVisible()
    await expect(old).toHaveAttribute('expanded', '')
  })

  test('a setlist opened afresh starts at the top', { tag: '@logic' }, async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 })
    const url = `${await seedSetlist(page)}/song/0`
    await page.goto(url)
    await expect(page.locator('#app-header')).toContainText('Alpha')
    await page.locator('#song-0').evaluate(element => {
      element.scrollTop = 300
    })
    await chooseFromMenu(page, 'Setlists')
    await expect(page.locator('home-view')).toBeVisible()
    const group = page.locator('setlist-group').first()
    if ((await group.getAttribute('expanded')) === null) await group.getByRole('button').click()
    await group.getByRole('link').first().click()
    await expect(page.locator('setlist-view')).toBeVisible()
    await page.locator('setlist-overview song-card').first().click()
    await expect(page.locator('#app-header')).toContainText('Alpha')
    expect(await page.locator('#song-0').evaluate(element => element.scrollTop)).toBe(0)
  })
})

test.describe('The media player is optional', () => {
  const playerDefined = page => page.evaluate(() => Boolean(customElements.get('media-player')))

  test('setlists work on a device with no Web Audio, without the player', async ({ page }) => {
    const url = await seedSetlist(page)
    // From now on pages load as on a browser that has no AudioContext
    await page.addInitScript(() => {
      ;(window as { AudioContext?: unknown }).AudioContext = undefined
      window.webkitAudioContext = undefined
    })
    await page.goto(url)
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
    await page.locator('setlist-overview song-card').first().click()
    await expect(page.locator('#app-header')).toContainText('Alpha')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText('Bravo')
    await page.waitForLoadState('networkidle')
    expect(await playerDefined(page)).toBe(false)
  })

  test('a player switched off in Preferences is not loaded, and loads when switched on', {
    tag: '@logic',
  }, async ({ page }) => {
    await seedSong(page)
    await page.evaluate(() => {
      localStorage.setItem('media-settings', JSON.stringify({ mediaPlayerEnabled: false }))
    })
    await page.goto('/media')
    const player = page
      .locator('media-player-settings')
      .getByRole('checkbox', { name: 'Enable Media Player' })
    await expect(player).not.toBeChecked()
    // Give a load that was going to happen time to (the app has loaded when the network is quiet)
    await page.waitForLoadState('networkidle')
    expect(await playerDefined(page)).toBe(false)

    await player.click()
    await expect(player).toBeChecked()
    await page.waitForFunction(() => customElements.get('media-player'))
  })

  test('with the player on, it is loaded as before', { tag: '@logic' }, async ({ page }) => {
    await openApp(page, '/')
    await page.waitForFunction(() => customElements.get('media-player'))
  })
})
