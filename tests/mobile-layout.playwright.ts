// The mobile layout rule (CLAUDE.md, "UI is fluid"): every page, and every dialog on it, fits a phone as wide as the
// narrowest we hold to, and never scrolls sideways. A page that is added is in tests/mobile-pages.ts, and a dialog on it
// (an <app-modal>, found wherever it is in the page) is opened and measured with no more said.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'
import { MOBILE_PAGES, MOBILE_VIEWPORTS } from './mobile-pages.ts'

/** What overflows sideways on the page now: the page itself, and each dialog opened in turn (named by the component it is in and its heading) */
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
      if (body) side(`the dialog ${name}`, body)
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
        await openApp(page, '/')
        await seedSetlist(page)
        await page.goto(address)
        // (drawn: the view the router shows has put something in the outlet)
        await expect(page.locator('#view-outlet > *:not(.boot-shell)')).toHaveCount(1, {
          timeout: 15_000,
        })
        // Setlist routes mount the view before loading the seeded songs.
        if (name === 'setlist')
          await expect(page.locator('setlist-overview song-card').first()).toBeVisible()
        if (name === 'setlist, a song')
          await expect(page.locator('song-section').first()).toBeVisible()
        await expect(
          page.locator('#view-outlet status-message[state="loading"]:visible')
        ).toHaveCount(0)
        expect(await overflows(page)).toEqual([])
      })
    }
  })
}
