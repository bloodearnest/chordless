// The mobile layout rule (CLAUDE.md, "UI is fluid"): every page, and every dialog on it, fits a phone as wide as the
// narrowest we hold to, and never scrolls sideways. A page that is added is in tests/mobile-pages.ts, and a dialog on it
// (an <app-modal>, found wherever it is in the page) is opened and measured with no more said.
import type { SetlistShare } from '../src/components/setlist-share.ts'
import { enterEditMode, expect, openApp, seedSetlist, test } from './fixtures.ts'
import { MOBILE_PAGES, MOBILE_VIEWPORTS } from './mobile-pages.ts'

// Only these layouts need local songs or a setlist. Open other routes directly.
const seededPages = new Set([
  'home',
  'songs',
  'songs, a song',
  'setlist',
  'setlist, a song',
  'song-clash',
])

/** Measure the page and each dialog in turn, naming the component and its heading. */
async function overflows(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(async () => {
    // Measure after Lit has rendered and the web fonts have settled.
    const waitForLayout = async () => {
      await document.fonts.ready
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
    }
    await waitForLayout()
    const found: string[] = []
    const side = (what: string, element: Element) => {
      const extra = element.scrollWidth - element.clientWidth
      if (extra > 0) found.push(`${what} scrolls sideways by ${extra}px`)
    }
    // the page: a view that is wider than the screen makes the window scroll
    const root = document.documentElement
    if (root.scrollWidth > window.innerWidth)
      found.push(`the page is ${root.scrollWidth}px wide on a ${window.innerWidth}px screen`)
    // every dialog, wherever it is (inside the shadow roots of the components)
    const modals: HTMLElement[] = []
    const walk = (node: ParentNode) => {
      for (const element of node.querySelectorAll('*')) {
        if (element.localName === 'app-modal') modals.push(element as HTMLElement)
        if (element.shadowRoot) walk(element.shadowRoot)
      }
    }
    walk(document)
    for (const modal of modals) {
      const host = (modal.getRootNode() as ShadowRoot).host
      const name = `${host?.localName ?? 'page'} "${modal.getAttribute('heading') ?? ''}"`
      const open = modal as HTMLElement & {
        show(): void
        close(): void
        updateComplete: Promise<boolean>
      }
      open.show()
      await open.updateComplete
      await waitForLayout()
      if (!modal.shadowRoot?.querySelector('dialog[open]'))
        throw new Error(`Failed to open ${name}`)
      const body = modal.shadowRoot?.querySelector('.modal-body')
      const content = modal.shadowRoot?.querySelector('.modal-content') as HTMLElement | null
      const checkBody = (label: string) => {
        if (!body) throw new Error(`Missing body for ${label}`)
        side(`the dialog ${label}`, body)
        if (
          window.innerWidth === 375 &&
          window.innerHeight === 667 &&
          body.scrollHeight > body.clientHeight
        )
          found.push(
            `the dialog ${label} scrolls vertically by ${body.scrollHeight - body.clientHeight}px`
          )
      }
      checkBody(name)
      // On short screens only the active tab gives the share dialog its height.
      const list = modal.querySelector<HTMLButtonElement>('#mode-list')
      if (list) {
        list.click()
        await waitForLayout()
        checkBody(`${name} (song list)`)
      }
      // The colour pickers still have to fit sideways when unfolded.
      if (body && host?.localName === 'chart-colours-dialog') {
        for (const group of modal.querySelectorAll('details')) group.open = true
        await waitForLayout()
        side(`the expanded dialog ${name}`, body)
      }
      if (content && content.offsetWidth > window.innerWidth)
        found.push(
          `the dialog ${name} is ${content.offsetWidth}px wide on a ${window.innerWidth}px screen`
        )
      open.close()
      await open.updateComplete
    }
    return found
  })
}

for (const viewport of MOBILE_VIEWPORTS) {
  test.describe(`on a ${viewport.width} x ${viewport.height} screen`, () => {
    test.use({ viewport })

    for (const [name, address] of Object.entries(MOBILE_PAGES)) {
      if (typeof address !== 'string') continue
      test(`${name} fits`, async ({ page }) => {
        if (seededPages.has(name)) {
          await seedSetlist(page)
          if (name === 'home') {
            await page.evaluate(async () => {
              const { createSpace } = await import('/js/spaces/space.ts')
              await createSpace('Another space')
            })
          }
          if (name === 'setlist') {
            await page.evaluate(async () => {
              const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
              const { updateSpace } = await import('/js/spaces/space.ts')
              const db = await openDefaultSpace()
              await updateSpace(db.spaceId, {
                server: { libraryId: 'library', movedAt: '2026-10-01T00:00:00Z' },
              })
            })
          }
          await page.goto(address)
        } else {
          await openApp(page, address)
        }
        // (drawn: the view the router shows has put something in the outlet)
        await expect(page.locator('#view-outlet > *:not(.boot-shell)')).toHaveCount(1, {
          timeout: 15_000,
        })
        // Setlist routes mount the view before loading the seeded songs.
        if (name === 'setlist')
          await expect(page.locator('setlist-overview song-card').first()).toBeVisible()
        if (name === 'setlist, a song')
          await expect(page.locator('song-section').first()).toBeVisible()
        // (with its bar and its sections' controls, which need the most room)
        if (name === 'songs, a song') {
          await expect(page.locator('song-section').first()).toBeVisible()
          await enterEditMode(page, '#library-app-header')
        }
        await expect(
          page.locator('#view-outlet status-message[state="loading"]:visible')
        ).toHaveCount(0)
        // A long first sync must fit even when the team name has no spaces.
        if (name === 'home' || name === 'songs') {
          await page.evaluate(async () => {
            const { trackSongSync } = await import('/js/sync/song-sync-progress.ts')
            void trackSongSync(
              'team',
              'Choir'.repeat(12),
              async report => {
                report(125, 500)
                await new Promise(resolve =>
                  window.addEventListener('pagehide', resolve, { once: true })
                )
              },
              0
            )
          })
          const bar = page.locator('song-sync-progress').getByRole('progressbar')
          await expect(bar).toHaveAttribute('aria-valuenow', '25')
          await expect(bar).toBeVisible()
        }
        // Opening from the button fills in the space selector and leader choices.
        if (name === 'home') {
          await page.locator('#create-setlist-button').click()
          await expect(page.locator('#create-setlist-space')).toBeVisible()
        }
        if (name === 'setlist') {
          // The guest access options appear only after the Worker reports no existing link.
          const share = page.locator('setlist-share')
          await expect(share.locator('img')).toBeAttached()
          await share.evaluate(async (element: SetlistShare) => {
            element.connection = () => ({
              origin: location.origin,
              fetch: async () => Response.json({ error: 'None' }, { status: 404 }),
            })
            await element._loadServer()
          })
          await expect(share.getByText('Enable guest access', { exact: true })).toBeAttached()
        }
        expect(await overflows(page)).toEqual([])
      })
    }
  })
}
