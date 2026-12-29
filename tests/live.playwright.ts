// The setlist page in use: moving between songs, scrolling, sections, and
// editing the setlist (order, deleting, keys)
import type { SongRecord } from '../src/js/data-types.ts'
import {
  enterEditMode,
  expect,
  fromDB,
  SETLIST_SONGS,
  seedSetlist,
  seedSong,
  test,
} from './fixtures.ts'
import { must } from './must.ts'

const [ALPHA, BRAVO, CHARLIE] = SETLIST_SONGS.map(song => song.title)

/** The setlist's song titles, in order, as stored */
async function storedOrder(page, setlistId = 'seeded-setlist') {
  const setlist = await fromDB(page, 'getSetlist', setlistId)
  return setlist.songs.map(entry => entry.songUuid)
}

/** Seed the setlist, and open its first song from the overview with the right arrow */
async function openFirstSong(page) {
  await page.goto(await seedSetlist(page))
  await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#app-header')).toContainText(ALPHA)
}

const uuid = title => `song-${title.toLowerCase().replace(/\W+/g, '')}`

test.describe('Moving through a setlist', () => {
  test('the left and right arrows go through the overview and the songs in order', async ({
    page,
  }) => {
    await page.goto(await seedSetlist(page))
    const header = page.locator('#app-header')
    await expect(header).toContainText(/Sun,? 11 Oct/)

    for (const [index, title] of [ALPHA, BRAVO, CHARLIE].entries()) {
      await page.keyboard.press('ArrowRight')
      await expect(page).toHaveURL(new RegExp(`/song/${index}$`))
      await expect(header).toContainText(title)
    }
    // The last song is the end
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL(/\/song\/2$/)

    await page.keyboard.press('ArrowLeft')
    await expect(header).toContainText(BRAVO)
    await page.keyboard.press('ArrowLeft')
    await expect(header).toContainText(ALPHA)
    await page.keyboard.press('ArrowLeft')
    await expect(page).toHaveURL(/\/setlist\/[^/]+$/)
    await expect(header).toContainText(/Sun,? 11 Oct/)
  })

  test('a setlist opened or reloaded at a song says it is at that song, and at nothing else first', async ({
    page,
  }) => {
    const setlist = await seedSetlist(page)
    // (what the media player is told: `null` is the overview, with no song to play for)
    await page.addInitScript(() => {
      const told: (string | null)[] = []
      Object.assign(window, { told })
      window.addEventListener(
        'setlist:song-change',
        event =>
          told.push((event as Event & { song: { title: string } | null }).song?.title ?? null),
        true
      )
    })
    const told = () => page.evaluate(() => (window as unknown as { told: string[] }).told)
    for (const open of [() => page.goto(`${setlist}/song/1`), () => page.reload()]) {
      await open()
      await expect(page.locator('#song-1 song-section').first()).toBeInViewport()
      // (the observer of which song is in view has had its say)
      await page.waitForTimeout(500)
      expect(await told()).toEqual([BRAVO])
      await expect(page).toHaveURL(/\/song\/1$/)
    }
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText(CHARLIE)
  })

  test('the up and down arrows scroll the song', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 })
    await openFirstSong(page)
    const scrolled = () => page.locator('#song-0').evaluate(song => song.scrollTop)
    expect(await scrolled()).toBe(0)

    await page.keyboard.press('ArrowDown')
    await expect.poll(scrolled).toBeGreaterThan(0)
    const down = await scrolled()
    await page.keyboard.press('ArrowUp')
    await expect.poll(scrolled).toBeLessThan(down)
  })
})

test.describe('Sections', () => {
  test('the section label hides the native WebKit disclosure marker', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'The WebKit-specific marker is only exposed by WebKit')
    await openFirstSong(page)
    const summary = page.locator('#song-0 song-section summary.section-label').first()
    await expect(summary).toBeVisible()
    const markerHidden = await summary.evaluate(element =>
      [
        ...(element.getRootNode() as ShadowRoot).styleSheets,
        ...(element.getRootNode() as ShadowRoot).adoptedStyleSheets,
      ].some(sheet =>
        Array.from(sheet.cssRules).some(rule => {
          if (
            !(rule instanceof CSSStyleRule) ||
            !rule.selectorText.endsWith('::-webkit-details-marker')
          ) {
            return false
          }
          const selector = rule.selectorText.replace('::-webkit-details-marker', '')
          return element.matches(selector) && rule.style.display === 'none'
        })
      )
    )
    expect(markerHidden).toBe(true)
    const details = summary.locator('..')
    await expect(details).toHaveAttribute('open', '')
    await summary.click()
    await expect(details).not.toHaveAttribute('open', '')
    await summary.click()
    await expect(details).toHaveAttribute('open', '')
  })

  for (const [device, size] of Object.entries({
    phone: { width: 390, height: 844 },
    tablet: { width: 1024, height: 1366 },
  })) {
    test(`collapsed sections are a list of headings, not mostly gaps, on a ${device}`, async ({
      page,
    }) => {
      await page.setViewportSize(size)
      await openFirstSong(page)
      const summaries = page.locator('#song-0 song-section summary.section-label')
      for (const summary of await summaries.all()) {
        await summary.click()
        await expect(summary.locator('..')).not.toHaveAttribute('open', '')
      }
      // From one heading to the next, in heights of its own text: 2.06 on a phone when the row was sized in rem
      const spacing = await summaries.evaluateAll(([first, second]) => {
        const title = first.querySelector('.section-title') as HTMLElement
        const apart = second.getBoundingClientRect().top - first.getBoundingClientRect().top
        return apart / Number.parseFloat(getComputedStyle(title).fontSize)
      })
      expect(spacing).toBeLessThan(1.6)
      expect(spacing).toBeGreaterThan(1.2)
    })
  }

  test('a heading is nearer its own section than the one above it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openFirstSong(page)
    const sections = page.locator('#song-0 song-section')
    const gaps = await sections.evaluateAll(([before, section]) => {
      const box = (host: Element, selector: string) =>
        [...(host.shadowRoot as ShadowRoot).querySelectorAll(selector)].map(each =>
          each.getBoundingClientRect()
        )
      const [title] = box(section, '.section-title')
      return {
        above: title.top - (box(before, '.chord-line').at(-1)?.bottom ?? 0),
        below: box(section, '.chord-line')[0].top - title.bottom,
      }
    })
    expect(gaps.below).toBeGreaterThan(2)
    expect(gaps.above).toBeGreaterThan(gaps.below * 1.5)
  })

  test('showing a section as none or lyrics only applies in the setlist, and after a reload', {
    tag: '@logic',
  }, async ({ page }) => {
    await openFirstSong(page)
    const header = page.locator('#app-header')
    const song = page.locator('#song-0')
    const verse = song.locator('song-section[data-label="Verse 1"]')
    const chorus = song.locator('song-section[data-label="Chorus"]')

    await enterEditMode(page)
    await chorus.getByRole('button', { name: 'Show None in Chorus' }).click()
    await verse.getByRole('button', { name: 'Show Lyrics in Verse 1' }).click()
    await header.getByRole('button', { name: 'Toggle edit mode' }).click()

    const check = async when => {
      await expect(chorus, `chorus hidden ${when}`).toBeHidden()
      await expect(verse.getByText('Alpha').first(), `verse lyrics ${when}`).toBeVisible()
      await expect(verse.locator('chord-display').first(), `verse chords ${when}`).toBeHidden()
    }
    await check('before reloading')
    // The states are saved asynchronously: reload once the chorus's is stored
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            // (kept by song: the first song's sections are the only ones)
            Object.values(
              JSON.parse(localStorage.getItem('state-seeded-setlist') as string)?.sections ?? {}
            )[0]?.[1]?.hideMode
        )
      )
      .toBe('hide')
    await page.reload()
    await expect(header).toContainText(ALPHA)
    await check('after reloading')
  })
})

test.describe('Saved section states', () => {
  test('older saves, in the flat format, still apply', { tag: '@logic' }, async ({ page }) => {
    const url = await seedSetlist(page)
    // Song 0's Chorus (section 1) hidden, as saved before the song models
    await page.evaluate(() =>
      localStorage.setItem(
        'state-seeded-setlist',
        JSON.stringify({ 0: { 1: { hideMode: 'hide', isHidden: true, isCollapsed: false } } })
      )
    )
    await page.goto(url)
    await expect(page.locator('#app-header')).toContainText(/Sun,? 11 Oct/)
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText(ALPHA)
    await expect(page.locator('#song-0 song-section[data-label="Chorus"]')).toBeHidden()
    await expect(page.locator('#song-0 song-section[data-label="Verse 1"]')).toBeVisible()
  })
})

test.describe('Editing a setlist', () => {
  test('a leader sets a song’s structure from the bar under its header, on a 320px phone, and stays in edit mode', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const url = await seedSetlist(page)
    await page.evaluate(async uuid => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      // (each its part in Alpha's chart, by its place there: its verse, then its chorus)
      const section = (id: string, name: string, at: number) => ({
        id: `section-${id}`,
        kind: name.toLowerCase().replace(/ \d+$/, ''),
        name,
        words: true,
        chart: [{ id, label: name, at: [at], relation: 'first' }],
        sheet: [],
      })
      await db.updateSong(uuid, song => {
        song.form = {
          v: 3,
          made: { chart: 'c', sheet: null, by: 8 },
          sections: [section('v1', 'Verse 1', 0), section('c', 'Chorus', 1)],
          unplaced: [],
          structures: { sheet: null, chart: { steps: ['v1', 'c', 'c'] }, edited: null },
          default: { structure: 'chart', by: 'code' },
          split: null,
        }
      })
    }, uuid(ALPHA))
    await page.goto(url)
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText(ALPHA)
    const bar = page.locator('song-bar')
    // (only in edit mode)
    await expect(bar).toBeHidden()
    await enterEditMode(page)
    await expect(bar).toBeVisible()
    const structure = bar.getByRole('button', { name: /^Song structure/ })
    await expect(structure).toHaveAttribute('aria-label', 'Song structure')
    const sideways = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )
    expect(await sideways()).toBeLessThanOrEqual(0)
    await structure.click()
    const dialog = page.locator('song-structure-dialog')
    await dialog.getByRole('button', { name: 'Start from this' }).click()
    await dialog.locator('structure-editor').getByRole('button', { name: 'Save' }).click()
    // (saved, and still in edit mode on the same song: the bar says the song has one)
    await expect(structure).toHaveAttribute('aria-label', 'Song structure: Verse 1 · Chorus ×2')
    await expect(page.locator('#app-header')).toHaveAttribute('edit-mode', '')
    await expect(page.locator('#app-header')).toContainText(ALPHA)
    // (out of edit mode the order is listed beside the song, which is drawn as it is written)
    await expect(page.locator('#song-0 structure-viewer').locator('li')).toHaveText(['V1', 'C×2'])
    await expect(page.locator('#song-0 song-section')).toHaveCount(2)
    await expect
      .poll(async () => (await fromDB(page, 'getSetlist', 'seeded-setlist')).songs[0].structure)
      .toEqual({ steps: ['v1', 'c', 'c'], from: 'chart', edited: false })
  })

  test('a leader changes a song’s version from the bar under its header, on a 320px phone, stays in edit mode, and undoes it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const url = await seedSetlist(page)
    await page.evaluate(async uuid => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      await db.saveChordPro({
        id: 'chordpro-acoustic',
        content: '{title: Alpha Song}\n{key: G}\n\n{comment: Verse 1}\n[G]Another way to sing it',
        contentHash: 'acoustic',
        lastModified: Date.now(),
      })
      await db.saveSong({
        ...((await db.getSong(uuid)) as SongRecord),
        uuid: 'song-acoustic',
        variantLabel: 'Acoustic',
        isDefault: false,
        chordproFileId: 'chordpro-acoustic',
      })
    }, uuid(ALPHA))
    await page.goto(url)
    await expect(page.locator('#app-header')).toContainText(/11 Oct/)
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#app-header')).toContainText(ALPHA)
    await enterEditMode(page)
    await page
      .locator('song-bar')
      .getByRole('button', { name: /^Choose the variant/ })
      .click()
    const dialog = page.locator('#song-version-dialog')
    await expect(dialog.locator('.version', { hasText: 'In this setlist' })).toHaveCount(1)
    const sideways = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )
    expect(await sideways()).toBeLessThanOrEqual(0)
    await dialog.locator('.version', { hasText: 'Acoustic' }).click()
    const words = page.locator('#song-0').getByText('Another').first()
    await expect(words).toBeVisible()
    await expect(page.locator('#app-header')).toHaveAttribute('edit-mode', '')
    await expect(page.locator('#app-header')).toContainText(ALPHA)
    expect(await sideways()).toBeLessThanOrEqual(0)
    const played = async () =>
      (await fromDB(page, 'getSetlist', 'seeded-setlist')).songs[0].songUuid
    expect(await played()).toBe('song-acoustic')
    await page.locator('app-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(played).toBe(uuid(ALPHA))
    await expect(words).toBeHidden()
  })

  test('dragging a song in edit mode reorders the setlist, and saves it', async ({ page }) => {
    await page.goto(await seedSetlist(page))
    const cards = page.locator('setlist-overview song-card')
    await expect(cards).toHaveCount(3)
    await enterEditMode(page)

    // Drag Alpha by its handle to below Charlie
    const handle = cards.nth(0).locator('.drag-handle')
    const from = must(await handle.boundingBox())
    const to = must(await cards.nth(2).boundingBox())
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + from.width / 2, to.y + to.height - 2, { steps: 20 })
    await page.mouse.up()

    await expect(cards.nth(2)).toContainText(ALPHA)
    await expect.poll(() => storedOrder(page)).toEqual([BRAVO, CHARLIE, ALPHA].map(uuid))
    await page.reload()
    await expect(cards.nth(0)).toContainText(BRAVO)
    await expect(cards.nth(2)).toContainText(ALPHA)
  })

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 800 } })

    test('a song dragged by a finger moves, and the one after it can be too', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'touches are sent through Chromium’s DevTools protocol')
      await page.goto(await seedSetlist(page))
      const cards = page.locator('setlist-overview song-card')
      await expect(cards).toHaveCount(3)
      await enterEditMode(page)
      const cdp = await page.context().newCDPSession(page)

      /** Hold the card's handle, move down to the bottom of another card, and lift */
      async function touchDrag(from: number, to: number) {
        const handle = must(await cards.nth(from).locator('.drag-handle').boundingBox())
        const target = must(await cards.nth(to).boundingBox())
        const x = handle.x + handle.width / 2
        const startY = handle.y + handle.height / 2
        const endY = target.y + target.height - 2
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y: startY }],
        })
        for (let step = 1; step <= 20; step++) {
          const y = startY + ((endY - startY) * step) / 20
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }

      await touchDrag(0, 2)
      await expect(cards.nth(2)).toContainText(ALPHA)
      await touchDrag(0, 1)
      await expect(cards.nth(1)).toContainText(BRAVO)
      await expect.poll(() => storedOrder(page)).toEqual([CHARLIE, BRAVO, ALPHA].map(uuid))
    })
  })

  test('adding a song from the library puts it at the end of the setlist, and saves it', async ({
    page,
  }) => {
    await seedSong(page)
    await page.goto(await seedSetlist(page))
    const cards = page.locator('setlist-overview song-card')
    await expect(cards).toHaveCount(3)
    // Adding a song is not an edit: it is there outside edit mode, for a late change
    await expect(page.getByRole('button', { name: 'Add Song' })).toBeVisible()
    await enterEditMode(page)

    await page.getByRole('button', { name: 'Add Song' }).click()
    const modal = page.locator('#add-song-modal')
    await expect(modal).toHaveAttribute('open', '')
    await page.locator('#add-song-search-input').fill('info test')
    await modal.locator('song-list').getByText('Info Test Song').click()

    await expect(modal).not.toHaveAttribute('open', '')
    await expect(cards).toHaveCount(4)
    await expect(cards.nth(3)).toContainText('Info Test Song')
    await expect
      .poll(async () => (await fromDB(page, 'getSetlist', 'seeded-setlist')).songs.length)
      .toBe(4)
    await page.reload()
    await expect(cards).toHaveCount(4)
  })

  test('deleting a song asks first, then removes it from the setlist', async ({ page }) => {
    const cards = page.locator('setlist-overview song-card')
    const remove = cards.nth(1).getByRole('button', { name: 'Remove song' })
    const modal = page.locator('#delete-song-modal[open]')
    // Pressed with the mouse where the button is, as a person does. Playwright's click() first has the browser scroll
    // its target into view, and just after a dialog closes, WebKit on a Mac then moved the row to the first song: 15 of
    // 48 times, and never for a plain press (2026-12-23, docs/TESTING.md)
    let button = { x: 0, y: 0 }
    const askToRemove = async () => {
      await page.mouse.click(button.x, button.y)
      await expect(modal).toContainText(BRAVO)
    }

    await test.step(
      'Open the overview and enable song removal',
      async () => {
        await page.goto(await seedSetlist(page))
        await expect(cards).toHaveCount(3)
        await expect(page.locator('#overview')).toBeInViewport({ ratio: 0.99 })
        await enterEditMode(page)
        await expect(remove).toBeVisible()
        const box = must(await remove.boundingBox())
        button = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      },
      { timeout: 15000 }
    )

    await test.step(
      'Cancel removing Bravo',
      async () => {
        await askToRemove()
        await modal.getByRole('button', { name: 'Cancel' }).click()
        await expect(modal).toHaveCount(0)
        await expect(cards).toHaveCount(3)
      },
      { timeout: 10000 }
    )

    await test.step(
      'Confirm removing Bravo and check the saved order',
      async () => {
        await askToRemove()
        await modal.getByRole('button', { name: 'Remove', exact: true }).click()
        await expect(modal).toHaveCount(0)
        await expect(cards).toHaveCount(2)
        await expect.poll(() => storedOrder(page)).toEqual([ALPHA, CHARLIE].map(uuid))
      },
      { timeout: 10000 }
    )
  })

  test("changing a song's key in the overview transposes it, and keeps it", {
    tag: '@logic',
  }, async ({ page }) => {
    const url = await seedSetlist(page)
    await page.goto(url)
    const cards = page.locator('setlist-overview song-card')
    await enterEditMode(page)

    // Alpha is in G; choose A
    const keySelector = cards.nth(0).locator('key-selector')
    await keySelector.getByRole('button', { name: /^Key/ }).click()
    await keySelector.getByRole('option', { name: /^A\s/ }).click()
    await expect(keySelector.getByRole('button', { name: /^Key/ })).toHaveText('A')
    await expect
      .poll(async () => (await fromDB(page, 'getSetlist', 'seeded-setlist')).songs[0].key)
      .toBe('A')

    // Its chords are a tone up: [G]Alpha [C]verse becomes [A]Alpha [D]verse
    await page.goto(`${url}/song/0`)
    const chords = page.locator('#song-0 song-section[data-label="Verse 1"] chord-display')
    await expect(chords.nth(0)).toHaveText('A')
    await expect(chords.nth(1)).toHaveText('D')
  })
})
