// Opening a share link: a recipient with no account, in a browser that has never seen the app. The Worker's answer
// (/api/v2/shares/<id>) is a stub, so the page's own requests are the ones it sees. Service workers are blocked for the same reason.
import type { BrowserContext } from '@playwright/test'
import { makeSetlist } from './builders.ts'
import { allowCutOffFetches, expect, fromDB, test } from './fixtures.ts'

const ID = 'sh_aaaaaaaaaaaaaaaaaaaaaa'

const body = (
  names: string[] = ['Amazing Grace', 'Be Still'],
  expiresAt = '2099-12-31T23:59:59.999Z'
) => ({
  shareId: ID,
  expiresAt,
  setlist: {
    setlistId: 'set-1',
    date: '2099-10-11',
    time: '10:30',
    type: 'Church Service',
    name: '',
    leader: 'Ann Smith',
    songs: names.map((name, index) => ({
      songUuid: `u${index}`,
      songId: `title-${index}`,
      title: name,
      key: index === 0 ? 'A' : 'D',
      tempo: null,
      notes: index === 0 ? 'repeat 4x' : '',
      annotations: [],
    })),
  },
  songs: names.map((name, index) => ({
    songUuid: `u${index}`,
    title: name,
    bundle: {
      format: 1,
      chordpro: `{title: ${name}}\n{key: G}\n\n[G]${name} how [C]sweet`,
      musicxml: null,
    },
  })),
})

/** Stub the Worker's answer for the share: 200 with the setlist, or a status */
async function serveShare(
  context: BrowserContext,
  options: { status?: number; names?: string[]; etag?: string } = {}
) {
  await context.unroute(`**/api/v2/shares/${ID}`).catch(() => {})
  await context.route(`**/api/v2/shares/${ID}`, route =>
    options.status
      ? route.fulfill({
          status: options.status,
          headers: { 'Content-Type': 'application/json' },
          body: '{"error":"This share has ended"}',
        })
      : route.fulfill({
          status: 200,
          headers: { ETag: options.etag ?? '"1"', 'Content-Type': 'application/json' },
          body: JSON.stringify(body(options.names)),
        })
  )
}

test.describe('A setlist shared by a link the Worker keeps', () => {
  test.use({ serviceWorkers: 'block', locale: 'en-GB' })

  test.describe('on the first visit', () => {
    test.use({ firstUse: true })

    test('a visitor is not asked what they play over the setlist they were sent', async ({
      context,
      page,
    }) => {
      await serveShare(context)
      // On a cold start the app has to boot and fetch the share before it can render it.
      const response = page.waitForResponse(`**/api/v2/shares/${ID}`)
      await page.goto(`/s/${ID}`)
      expect((await response).ok()).toBe(true)
      await expect(page.locator('setlist-overview')).toContainText('Amazing Grace')
      await expect(page.getByRole('dialog', { name: 'Welcome to Chordless' })).toHaveCount(0)
    })
  })

  test('opens for someone with no account: the overview, then each song, read-only', async ({
    context,
    page,
  }) => {
    await serveShare(context)
    await page.goto(`/s/${ID}`)
    const header = page.locator('#app-header')
    await expect(header).toContainText(/Sun,? 11 Oct/)
    await expect(page.locator('setlist-overview')).toContainText('Amazing Grace')
    await expect(page.locator('setlist-overview')).toContainText('Be Still')

    // Edit mode is there (it is how chords and sections are hidden), but not entered
    await expect(header.locator('.edit-toggle, [aria-label*="dit mode" i]')).not.toHaveCount(0)
    await expect(page.locator('body')).not.toHaveClass(/edit-mode/)
    // It can be printed, straight from the header: there is no share dialog to find it in
    await header.getByRole('button', { name: 'Print setlist' }).click()
    const print = page.locator('setlist-print-dialog').getByRole('dialog')
    await expect(print).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(print).toBeHidden()

    // The setlist's details can be read, with no way to edit, delete or share it
    await expect(header.locator('.info-button')).toHaveCount(1)
    await header.locator('.info-button').click()
    const info = page.locator('setlist-info-dialog')
    await expect(info).toContainText('Ann Smith')
    await expect(info.locator('.edit-button')).toHaveCount(0)
    await page.keyboard.press('Escape')
    // The reader isn't offered sharing
    await expect(page.locator('setlist-share')).toHaveCount(0)

    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL(new RegExp(`/s/${ID}/song/0$`))
    await expect(header).toContainText('Amazing Grace')
    await expect(page.locator('#main-content')).toContainText('how')

    await page.keyboard.press('ArrowRight')
    await expect(header).toContainText('Be Still')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await expect(page).toHaveURL(new RegExp(`/s/${ID}(#.*)?$`))
  })

  test('shows the setlist as the Worker has it now, each time it is opened', {
    tag: '@logic',
  }, async ({ context, page }) => {
    await serveShare(context)
    await page.goto(`/s/${ID}`)
    await expect(page.locator('setlist-overview')).toContainText('Amazing Grace')

    // (the setlist changed: the next open shows it)
    await serveShare(context, { names: ['Be Still'], etag: '"2"' })
    await page.goto(`/s/${ID}`)
    await expect(page.locator('setlist-overview')).toContainText('Be Still')
  })

  test('an API retirement keeps a cached share playable and offers an update', async ({
    context,
    page,
  }) => {
    await serveShare(context)
    await page.goto(`/s/${ID}`)
    const overview = page.locator('setlist-overview')
    await expect(overview).toContainText('Amazing Grace')
    await page.route(`**/api/v2/shares/${ID}`, route =>
      route.fulfill({ status: 403, json: { error: 'CLIENT_UPDATE_REQUIRED' } })
    )
    await page.reload()
    await expect(
      page.locator('app-toast').getByRole('button', { name: 'Update options' })
    ).toBeVisible()
    await expect(overview).toContainText('Amazing Grace')
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL(new RegExp(`/s/${ID}/song/0$`))
    await expect(page.locator('#main-content')).toContainText('how')
  })

  test('says it has ended when the Worker says so, and keeps nothing', { tag: '@logic' }, async ({
    context,
    page,
  }) => {
    await serveShare(context)
    await page.goto(`/s/${ID}`)
    await expect(page.locator('setlist-overview')).toContainText('Amazing Grace', {
      timeout: 15_000,
    })
    await serveShare(context, { status: 410 })
    await page.goto(`/s/${ID}`)
    await expect(page.locator('#share-status')).toHaveText('This share has ended', {
      timeout: 15_000,
    })
  })

  test('says a link to a Drive file has ended: Drive is gone', { tag: '@logic' }, async ({
    page,
  }) => {
    await page.goto('/s/1gaujHBXmLfJDPtBn5plrCrTukHnkIB8Y#abc')
    await expect(page.locator('#share-status')).toHaveText('This share has ended', {
      timeout: 15_000,
    })
  })

  test('does not open a share that has already expired', { tag: '@logic' }, async ({
    context,
    page,
  }) => {
    await context.route(`**/api/v2/shares/${ID}`, route =>
      route.fulfill({
        status: 410,
        headers: { 'Content-Type': 'application/json' },
        body: '{"error":"This share has ended"}',
      })
    )
    await page.goto(`/s/${ID}`)
    await expect(page.locator('#share-status')).toHaveText('This share has ended', {
      timeout: 15_000,
    })
  })

  test('is listed under "Shared with me" on the home page, until it ends', async ({
    context,
    page,
  }) => {
    // (the home page asks again, in the background, whether each share still stands, and this test goes from page to page)
    allowCutOffFetches(context)
    await serveShare(context)
    await page.goto(`/s/${ID}`)
    await expect(page.locator('setlist-overview')).toContainText('Amazing Grace')

    await page.goto('/')
    const group = page.locator('setlist-group', { hasText: 'Shared with me' })
    await expect(group).toContainText('Ann Smith')
    await expect(page.locator('welcome-card')).toHaveCount(0)
    if ((await group.getAttribute('expanded')) === null) await group.getByRole('button').click()
    await group.getByRole('link').first().click()
    await expect(page).toHaveURL(new RegExp(`/s/${ID}(#.*)?$`))
    await expect(page.locator('setlist-overview')).toContainText('Be Still')

    await serveShare(context, { status: 404 })
    await page.goto(`/s/${ID}`)
    await expect(page.locator('#share-status')).toHaveText('This share has ended', {
      timeout: 15_000,
    })
    await page.goto('/')
    await expect(page.locator('setlist-group', { hasText: 'Shared with me' })).toHaveCount(0)
  })

  test('its songs stay inside the share: not in the song library, and not to be added to it', {
    tag: '@logic',
  }, async ({ context, page }) => {
    await serveShare(context)
    await page.goto(`/s/${ID}`)
    await expect(page.locator('setlist-overview')).toContainText('Amazing Grace')

    await page.goto('/songs')
    await expect(page.locator('#song-library-list')).toBeVisible()
    await expect(page.locator('song-card', { hasText: 'Be Still' })).toHaveCount(0)
    await expect(page.locator('song-card', { hasText: 'Amazing Grace' })).toHaveCount(0)
    await expect(page.locator('#add-to-library')).toHaveCount(0)
  })

  test('the same setlist link opens the guest view or the member’s local setlist', async ({
    context,
    page,
  }) => {
    await context.route('**/api/v2/setlists/set-1/access', route => route.fulfill({ status: 401 }))
    await context.route(`**/api/v2/shares/${ID}`, route =>
      route.fulfill({ json: body(['Guest song']) })
    )
    const link = `/setlist/set-1#${ID}`
    const overview = page.locator('setlist-overview')
    const openHere = page.getByRole('button', { name: 'Open here', exact: true })
    async function openLink() {
      await page.goto(link)
      // Safari on macOS also offers the handoff because Dock apps have their own data.
      await expect(openHere.or(overview).first()).toBeVisible()
      if (await openHere.isVisible()) await openHere.click()
    }
    await openLink()
    await expect(overview).toContainText('Guest song')
    await expect(page.locator('setlist-share')).toHaveCount(0)

    await fromDB(page, 'saveSetlist', makeSetlist({ id: 'set-1', name: 'Band rehearsal' }))
    // Opening it again as a member uses the team view, even if guest access has ended.
    await context.unroute(`**/api/v2/shares/${ID}`)
    await context.route(`**/api/v2/shares/${ID}`, route => route.fulfill({ status: 410 }))
    await openLink()
    await expect(overview).toBeVisible()
    await expect(overview).not.toContainText('Guest song')
    await expect(page.locator('setlist-share')).toHaveCount(1)
  })

  test('Safari offers the handoff and the installed app can open a pasted setlist link', async ({
    context,
    page,
  }) => {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      })
      Object.defineProperty(navigator, 'standalone', {
        get: () => localStorage.getItem('installed') === 'yes',
      })
    })
    await context.route('**/api/v2/setlists/set-1/access', route => route.fulfill({ status: 401 }))
    await context.route(`**/api/v2/shares/${ID}`, route =>
      route.fulfill({ json: body(['Guest song']) })
    )
    await page.goto(`/setlist/set-1#${ID}`)
    await expect(
      page.getByRole('button', { name: 'Copy link for the installed app' })
    ).toBeVisible()
    const link = await page.getByRole('textbox', { name: 'Share link' }).inputValue()

    await page.evaluate(() => localStorage.setItem('installed', 'yes'))
    await page.goto('/about')
    await page
      .locator('app-header')
      .getByRole('button', { name: 'Navigation menu', exact: true })
      .click()
    await page.getByRole('button', { name: 'Open setlist link' }).click()
    await page.getByLabel('Paste a Chordless setlist link').fill(link)
    await page.getByRole('button', { name: 'Open setlist', exact: true }).click()
    await expect(page.locator('setlist-overview')).toContainText('Guest song')
  })
})
