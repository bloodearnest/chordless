// The steps of importing a song (src/components/import-steps.ts) on a phone: they only have their content once the Worker has given the
// song, so the layout test does not see them (CLAUDE.md, "UI is fluid"). What each does is in import-steps.test.ts.
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { expect, openApp, seedSetlist, test } from './fixtures.ts'
import { keepSignIn } from './held-import.ts'
import { MOBILE_VIEWPORTS } from './mobile-pages.ts'
import { measure as m, melodyOf } from './score-build.ts'

const ID = '01WAITING0000000000000000A'
const TITLE = 'Praise The Lord The Almighty (The King Of Creation)'
const verse = (from: number, name: string) => [
  m(from, ['C4:1:Praise', 'D4:1:to', 'E4:2:the'], {
    section: name,
    chords: [[0, 'C']],
  }),
  m(from + 1, ['F4:1:Lord', 'G4:1:the', 'E4:2:Almighty'], { chords: [[0, 'F']] }),
]
const WHOLE = {
  import: {
    id: ID,
    version: 2,
    createdAt: '',
    expiresAt: '',
    title: TITLE,
    ccli: '1234567',
    songSelect: true,
    pickedKey: 'D',
    lacks: [],
    chart: { key: 'C', name: null },
    sheet: { key: 'C', name: null },
  },
  // (a chord that clashes with the sheet's, so that it asks which is the default)
  chordpro: `{title: ${TITLE}}\n{key: C}\n{ccli: 1234567}\n\n{comment: Verse 1}\n[F#]Praise to the [F]Lord the Almighty\n\n{comment: Chorus}\n[C]Praise to the [F]Lord the Almighty\n`,
  musicxml: writeMusicXml(
    melodyOf(TITLE, [
      ...verse(1, 'VERSE 1'),
      ...verse(3, 'CHORUS'),
      ...verse(5, 'VERSE 2'),
      ...verse(7, 'CHORUS'),
      ...verse(9, 'INSTRUMENTAL'),
      ...verse(11, 'BRIDGE'),
      ...verse(13, 'CHORUS'),
    ])
  ),
}

for (const { width, height } of MOBILE_VIEWPORTS) {
  test(`the steps of importing a song fit a phone of ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await seedSetlist(page)
    await openApp(page)
    const answers = (whole: typeof WHOLE) => {
      const real = window.fetch
      window.fetch = async (input, init) => {
        const { pathname } = new URL(input instanceof Request ? input.url : input, location.href)
        if (pathname === '/session/cookie') return Response.json({}, { status: 503 })
        if (pathname === `/api/song-imports/${whole.import.id}`)
          return Response.json(init?.method === 'DELETE' ? { ok: true } : whole)
        return real(input, init)
      }
    }
    await page.evaluate(answers, WHOLE)
    await page.addInitScript(answers, WHOLE)
    await keepSignIn(page)
    await page.goto(`/import-queue/${ID}`)

    const steps = page.locator('import-steps')
    const next = steps.locator('footer .next')
    /** Nothing goes off the side, and the buttons are on the screen */
    const fits = async (name: string) => {
      expect(
        await steps.evaluate(host => {
          const body = host.shadowRoot?.querySelector('.body') as HTMLElement
          return body.scrollWidth - body.clientWidth
        }),
        name
      ).toBeLessThanOrEqual(0)
      await expect(next).toBeInViewport({ ratio: 1 })
    }

    await expect(steps.getByText('Which should be the default?')).toBeVisible()
    await fits('the song')
    await steps.getByRole('tab', { name: 'Sheet music' }).click()
    await expect(steps.locator('score-view svg').first()).toBeVisible()
    await fits('its sheet music')
    await next.click()
    await expect(steps.getByText('Is it sung in this order?')).toBeVisible()
    await fits('its order')
    await steps.getByRole('button', { name: 'Change the order' }).click()
    await expect(steps.getByRole('button', { name: 'Save' })).toBeVisible()
    await steps.getByRole('button', { name: 'Cancel' }).click()
    await next.click()
    // The form of a new setlist, in its dialog
    await steps.getByLabel('In the library and a new setlist').check()
    await next.click()
    const dialog = steps.getByRole('dialog', { name: 'Create New Setlist' })
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    // (the form is the dialog's by its slot, so it is found from the steps)
    const create = steps.getByRole('button', { name: 'Create', exact: true })
    if (height >= 667) await expect(create).toBeInViewport({ ratio: 1 })
    await steps.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await steps.getByLabel('In the library and a setlist').check()
    await expect(steps.getByRole('button', { name: 'Key in the setlist: D' })).toBeVisible()
    await fits('where it goes')
    await next.click()
    await expect(page).toHaveURL(/\/setlist\//)
  })
}
