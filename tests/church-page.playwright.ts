/**
 * A church's page (church-page.ts) at the widths it is used at: a narrow phone, a phone, and a tablet either way up. Nothing
 * runs off the side, the people are a card each on a narrow page and a table on a wide one, every control can be hit with a
 * finger, and the dialogs fit. The church is given to the page by the test (the server is not what is tried here).
 */
import { expect, openApp, test } from './fixtures.ts'

const WIDTHS = [
  { name: 'a narrow phone', width: 320, height: 640, table: false },
  { name: 'a phone', width: 390, height: 844, table: false },
  { name: 'a tablet upright', width: 768, height: 1024, table: true },
  { name: 'a tablet on its side', width: 1024, height: 768, table: true },
]

/**
 * Give the page a church (an admin of it, two teams and one archived, four people), as the page would be told by the Worker.
 * The app reloads itself once when it first starts, and a page made before that would lose what it was given, so every
 * `church-page` made is given it as it is defined, before it is connected.
 */
async function showChurch(page, role = 'admin') {
  await page.addInitScript(role => {
    const define = customElements.define.bind(customElements)
    customElements.define = (name, ctor, options) => {
      if (name !== 'church-page') return define(name, ctor, options)
      class Given extends (ctor as any) {
        constructor() {
          super()
          this.authenticated = async () => true
          this.checkTeams = async () => ({ added: [], declined: [] })
          this.api = {
            list: async () => [
              {
                id: 'c1',
                name: 'Gateway Church Leeds',
                country: 'GB',
                city: 'Leeds',
                postcode: 'LS1 4AB',
                ccliLicence: '1234567',
                licences: {},
                role,
              },
            ],
            teams: async () => [
              {
                id: 't1',
                name: 'Sunday Worship',
                archivedAt: null,
                followed: 1,
                people: ['a1', 'a2'],
              },
              { id: 't2', name: 'Youth', archivedAt: null, followed: 1, people: ['a3', 'a2'] },
              {
                id: 't3',
                name: 'Christmas 2025',
                archivedAt: '2026-01-04',
                followed: 1,
                people: [],
              },
            ],
            invites: async () => [
              {
                id: 'i1',
                email: 'samantha.longemailaddress@example.com',
                role: 'reader',
                teams: [
                  { id: 't1', name: 'Sunday Worship' },
                  { id: 't2', name: 'Youth' },
                ],
                createdAt: '2026-12-01T10:00:00.000Z',
                expiresAt: '2026-12-08T10:00:00.000Z',
                emailed: true,
              },
            ],
            members: async () => [
              { id: 'a1', name: 'Ben Smith', me: 1, role: 'admin', joinedAt: '2025-01-01' },
              {
                id: 'a2',
                name: 'Ruth Adams-Featherstonehaugh-Cholmondeley-Featherstonehaugh',
                role: 'writer',
                joinedAt: '2025-02-01',
              },
              {
                id: 'a3',
                name: null,
                email: 'samantha.longemailaddress@example.com',
                role: 'reader',
                joinedAt: '2025-03-01',
              },
              { id: 'a4', name: 'Dave Jones', role: 'writer', joinedAt: '2025-03-01' },
            ],
          }
        }
      }
      define(name, Given as unknown as CustomElementConstructor, options)
    }
  }, role)
  await openApp(page, '/account/church/c1')
  await expect(page.locator('church-page church-people')).toBeVisible()
}

/** Whether the page is wider than the window (something runs off the side) */
const overflows = page =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)

for (const { name, width, height, table } of WIDTHS) {
  test.describe(`a church's page on ${name}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true })

    test('runs off neither side, and shows the people as a table only where there is room', async ({
      page,
    }) => {
      await showChurch(page)
      expect(await overflows(page)).toBe(false)
      const heads = page.locator('church-people [role="columnheader"]')
      if (table) await expect(heads).toHaveCount(4)
      else await expect(heads.first()).toBeHidden()
      // (an invitation is a row of the table, whichever way it is laid out)
      await expect(page.locator('church-people [data-invite="i1"]')).toContainText('Invited')
      await expect(page.locator('church-people [data-invite="i1"]')).toContainText('Youth')
      // (each person is shown either way, with the teams they are on)
      await expect(page.locator('church-people [data-member="a2"]')).toContainText('Sunday Worship')
      await expect(page.locator('church-people [data-member="a2"]')).toContainText('Youth')
    })

    test('has every control big enough to hit with a finger', async ({ page }) => {
      await showChurch(page)
      const small = await page.evaluate(() => {
        const found: string[] = []
        const hosts = ['church-teams', 'church-people']
        const root = document.querySelector('church-page')?.shadowRoot
        const here = (host: Element) => [
          ...(host.shadowRoot?.querySelectorAll('button, summary, input, select') ?? []),
        ]
        for (const name of hosts) {
          for (const control of here(root?.querySelector(name) as Element)) {
            const box = control.getBoundingClientRect()
            if (box.width > 0 && box.height < 43.5)
              found.push(
                `${control.tagName} ${control.textContent?.trim()} ${Math.round(box.height)}`
              )
          }
        }
        for (const button of root?.querySelectorAll('button') ?? []) {
          const box = button.getBoundingClientRect()
          if (box.width > 0 && box.height < 43.5) found.push(`BUTTON ${button.textContent?.trim()}`)
        }
        return found
      })
      expect(small).toEqual([])
    })

    test('keeps every control inside the panel it is in', async ({ page }) => {
      await showChurch(page)
      const outside = await page.evaluate(() => {
        const found: string[] = []
        const root = document.querySelector('church-page')?.shadowRoot
        for (const name of ['church-teams', 'church-people']) {
          const host = root?.querySelector(name)
          const panel = host?.shadowRoot?.querySelector('.panel')?.getBoundingClientRect()
          for (const control of host?.shadowRoot?.querySelectorAll('button, input') ?? []) {
            const box = control.getBoundingClientRect()
            if (
              panel &&
              box.width > 0 &&
              (box.right > panel.right + 0.5 || box.left < panel.left - 0.5)
            )
              found.push(`${name} ${control.textContent?.trim() || control.tagName}`)
          }
        }
        return found
      })
      expect(outside).toEqual([])
    })

    test('shows its dialogs inside the window, and the page behind does not move sideways', async ({
      page,
    }) => {
      await showChurch(page)
      const inside = async () =>
        page.evaluate(() => {
          const dialogs = [
            ...(document
              .querySelector('church-page')
              ?.shadowRoot?.querySelectorAll(
                'church-person-dialog, church-invite-dialog, church-details-dialog, church-team-dialog'
              ) ?? []),
          ].flatMap(each =>
            [...(each.shadowRoot?.querySelectorAll('app-modal') ?? [])].flatMap(modal => {
              const dialog = modal.shadowRoot?.querySelector('dialog')
              return dialog?.open ? [dialog.getBoundingClientRect().toJSON()] : []
            })
          )
          return dialogs.map(box => box.left >= 0 && box.right <= window.innerWidth)
        })
      await page.locator('church-people [data-member="a2"] .edit').click()
      await expect.poll(inside).toEqual([true])
      await page.keyboard.press('Escape')
      await expect.poll(inside).toEqual([])
      await page.locator('church-teams li[data-team="t1"] .edit').click()
      await expect.poll(inside).toEqual([true])
      await page.keyboard.press('Escape')
      await expect.poll(inside).toEqual([])
      await page.locator('church-people .invite').click()
      await expect.poll(inside).toEqual([true])
      await page.keyboard.press('Escape')
      await page.locator('church-page .edit-details').click()
      await expect.poll(inside).toEqual([true])
      expect(await overflows(page)).toBe(false)
    })
  })
}

test.describe('a church’s page for someone who is not an admin', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('has no way to change anything, and still fits', async ({ page }) => {
    await showChurch(page, 'reader')
    expect(await overflows(page)).toBe(false)
    await expect(page.locator('church-page .edit-details')).toHaveCount(0)
    await expect(page.locator('church-people .invite')).toHaveCount(0)
    await expect(page.locator('church-people .edit')).toHaveCount(0)
    await expect(page.locator('church-teams form')).toHaveCount(0)
    await expect(page.locator('church-people')).toContainText('Ben Smith')
  })
})
