// Shared Playwright set-up: import test and expect from here, not @playwright/test.
import {
  type BrowserContext,
  test as base,
  expect,
  type Locator,
  type Page,
} from '@playwright/test'
import type { ChordProRecord, SongInput } from '../src/js/data-types.ts'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'

// (and a fetch still under way, which WebKit reports as "…/api/v2/share/<id>?fresh=1 due to access control checks.")
const CANCELLED_IMPORT =
  /^(TypeError: )?Importing a module script failed|^Context is stopped$|due to access control checks\.$/

// What Vite's client (the development server's, not the app's) throws in WebKit when the network
// goes: its check that the server is back fails. And what WebKit says of a request the service worker could
// not answer with the network gone (a module or a script the page asked for as it went offline), and of a fetch
// that was under way when it went ("…/api/v2/share/<id>?fresh=1 due to access control checks.")
const OFFLINE_NOISE =
  /^TypeError: Load failed$|\/@vite\/client\.?$|^Response served by service worker is an error$|^Cannot load \.$|due to access control checks\.$/

/** The contexts a test took offline */
const wentOffline = new WeakSet<BrowserContext>()

/**
 * For a test that leaves a page on purpose while its background fetch is under way: WebKit says of a fetch that was cut off
 * ("…/api/v2/share/<id>?fresh=1 due to access control checks.") what it says of one cut off by the network going, and the test has no
 * way to wait for a fetch that the page makes of its own accord
 */
export function allowCutOffFetches(context: BrowserContext): void {
  wentOffline.add(context)
}

export const test = base.extend<{ pageErrors: string[]; firstUse: boolean }>({
  // The first-use setup modal blocks the page, so every test starts with it answered. Tests of
  // the first visit itself opt out with test.use({ firstUse: true })
  firstUse: [false, { option: true }],
  context: async ({ context, firstUse }, use) => {
    // The seeded setlists are dated October 2026, and the year is left out of a date in the
    // current year ("Sun, 11 Oct"). Pin the date so that stays true after the year ends; the
    // clock still runs.
    await context.clock.install({ time: new Date('2026-10-14T12:00:00') })
    const setOffline = context.setOffline.bind(context)
    context.setOffline = async offline => {
      if (offline) wentOffline.add(context)
      await setOffline(offline)
    }
    if (!firstUse) await context.addInitScript(() => localStorage.setItem('setup-done', '1'))
    // (what edit mode says as it is turned on is over the bottom of the page: chord-editor.playwright.ts turns it on again)
    await context.addInitScript(() => {
      if (localStorage.getItem('edit-hint') === null) localStorage.setItem('edit-hint', '0')
    })
    await use(context)
  },
  // Every test fails if its page throws an uncaught error
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      // Leaving a page cancels the module imports still in flight, which WebKit reports as an
      // uncaught error on the page being left (the app reloads itself once, on the first visit,
      // when its service worker takes over): not a fault of the app, so not counted
      page.on('framenavigated', frame => {
        if (frame !== page.mainFrame()) return
        for (let i = errors.length - 1; i >= 0; i--) {
          if (CANCELLED_IMPORT.test(errors[i])) errors.splice(i, 1)
        }
      })
      await use(errors)
      const offline = wentOffline.has(page.context())
      expect(
        errors.filter(error => !(offline && OFFLINE_NOISE.test(error))),
        'uncaught errors in the page'
      ).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

// Runs in the page. On first install boot.js clears the flag after the worker
// claims the page or after its fallback reload. The router can still be starting.
function readyFor({ app }: { app: boolean }) {
  return (
    navigator.serviceWorker.controller?.state === 'activated' &&
    !sessionStorage.getItem('sw-first-load') &&
    (!app || window.chordlessBooted === true)
  )
}

/** Only service worker control, for tests of installation and the initial cache. */
export async function waitForServiceWorker(page: Page) {
  await page.waitForFunction(readyFor, { app: false })
}

/** Wait for the first route before submitting a share, navigating again or writing fixtures. */
export async function openApp(page: Page, path = '/') {
  await page.goto(path)
  await page.waitForFunction(readyFor, { app: true })
}

async function readyToSeed(page: Page) {
  // Keep an existing app page even when its move to libraries is still in progress.
  if (
    /^https?:/.test(page.url()) &&
    (await page.evaluate(readyFor, { app: false }).catch(() => false))
  ) {
    await page.waitForFunction(readyFor, { app: true })
  } else {
    await openApp(page, '/songs')
  }
}

/**
 * Open the app (unless it is open already), so it sets up its space and database, then add a
 * test song (Info Test Song, in G: [G]Amazing [C]grace), and optionally a setlist containing it.
 */
export async function seedSong(
  page,
  {
    setlistId = null,
    range = null,
    form = null,
  }: {
    setlistId?: string | null
    range?: string | null
    /** The song's form (docs/RECONCILE.md, "Storage and sync"), for its structures */
    form?: Record<string, unknown> | null
  } = {}
) {
  await readyToSeed(page)
  const chordpro = {
    id: 'chordpro-info-test',
    content: `{title: Info Test Song}\n{key: G}\n${range ? `{x_chordless_range: ${range}}\n` : ''}\n[G]Amazing [C]grace`,
    contentHash: 'test',
    lastModified: Date.now(),
  }
  const song = makeSong({
    uuid: 'info-test-song',
    id: 'title-info-test-song',
    title: 'Info Test Song',
    titleNormalized: 'infotestsong',
    chordproFileId: chordpro.id,
    ...(form ? { form } : {}),
  })
  const setlist = setlistId
    ? makeSetlist({
        id: setlistId,
        leaderId: 'ann-leader',
        songs: [makeEntry({ songId: song.id, songUuid: song.uuid, key: 'A' })],
      })
    : null
  await page.evaluate(
    async ({ chordpro, song, setlist }) => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      await db.saveChordPro(chordpro)
      await db.saveSong(song)
      if (setlist) {
        await db.savePeople([
          { id: 'ann-leader', name: 'Ann', emails: [], modifiedDate: new Date().toISOString() },
        ])
        await db.saveSetlist(setlist)
      }
    },
    { chordpro, song, setlist }
  )
}

/** Open the song added by seedSong directly. Overview navigation is covered in views.playwright.ts. */
export async function openSeededSong(page: Page, setlistId: string) {
  await openApp(page, `/setlist/${setlistId}/song/0`)
  await expect(page.locator('#app-header')).toContainText('Info Test Song')
}

export /** Call a method of the app's database, e.g. fromDB(page, 'getSong', uuid) */
function fromDB(page, method, arg) {
  return page.evaluate(
    async ({ method, arg }) => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      return (await openDefaultSpace())[method](arg)
    },
    { method, arg }
  )
}

/** The songs seedSetlist adds: each has a Verse 1 and a Chorus; Alpha's verse is long */
export const SETLIST_SONGS = [
  { title: 'Alpha Song', key: 'G', verse: '[G]Alpha [C]verse', chorus: '[D]Alpha [G]chorus' },
  { title: 'Bravo Song', key: 'D', verse: '[D]Bravo [G]verse', chorus: '[A]Bravo [D]chorus' },
  { title: 'Charlie Song', key: 'A', verse: '[A]Charlie [D]verse', chorus: '[E]Charlie [A]chorus' },
]

/**
 * Open the app (unless it is open already) and add the three SETLIST_SONGS, and a setlist of
 * them in that order, each in its own key. Returns the setlist's URL.
 */
export async function seedSetlist(page, { setlistId = 'seeded-setlist' } = {}) {
  await readyToSeed(page)
  const chordpros: ChordProRecord[] = []
  const songs: SongInput[] = []
  SETLIST_SONGS.forEach((song, index) => {
    const slug = song.title.toLowerCase().replace(/\W+/g, '')
    // Alpha's verse runs on, so its page can scroll
    const verse = index === 0 ? Array(40).fill(song.verse).join('\n') : song.verse
    chordpros.push({
      id: `chordpro-${slug}`,
      content: `{title: ${song.title}}\n{key: ${song.key}}\n\n{comment: Verse 1}\n${verse}\n\n{comment: Chorus}\n${song.chorus}`,
      contentHash: slug,
      lastModified: Date.now(),
    })
    songs.push(
      makeSong({
        uuid: `song-${slug}`,
        id: `title-${slug}`,
        title: song.title,
        titleNormalized: slug,
        key: song.key,
        chordproFileId: `chordpro-${slug}`,
      })
    )
  })
  const setlist = makeSetlist({
    id: setlistId,
    songs: songs.map((song, order) =>
      makeEntry({ songId: song.id, songUuid: song.uuid, key: song.key, order })
    ),
  })
  await page.evaluate(
    async ({ chordpros, songs, setlist }) => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const db = await openDefaultSpace()
      for (const chordpro of chordpros) await db.saveChordPro(chordpro)
      for (const song of songs) await db.saveSong(song)
      await db.saveSetlist(setlist)
    },
    { chordpros, songs, setlist }
  )
  return `/setlist/${setlistId}`
}

/** Open the print dialog, from the share dialog that the header's button opens on a setlist's overview */
export async function openPrintDialog(page) {
  await page.locator('#share-button').click()
  await page.locator('setlist-share #print-button').click()
}

/**
 * Turn on edit mode with the header's toggle. A click that lands before the
 * app is listening does nothing, so click again until it takes.
 */
/** Press and hold what a tap leaves alone (`long-press.ts`), and let go once `opened` is there */
export async function hold(target: Locator, opened: Locator, position?: { x: number; y: number }) {
  const page = target.page()
  await expect(async () => {
    // (hover waits until it has stopped moving)
    await target.hover({ position, timeout: 2000 })
    await page.mouse.down()
    try {
      await expect(opened).toBeVisible({ timeout: 3000 })
    } finally {
      await page.mouse.up()
    }
  }).toPass()
  // (letting go closes nothing)
  await expect(opened).toBeVisible()
}

export async function enterEditMode(page, selector = '#app-header') {
  const header = page.locator(selector)
  await expect(async () => {
    if (!(await header.evaluate(el => el.hasAttribute('edit-mode')))) {
      await header.getByRole('button', { name: 'Toggle edit mode' }).click()
    }
    await expect(header).toHaveAttribute('edit-mode', '', { timeout: 1000 })
  }).toPass()
}
