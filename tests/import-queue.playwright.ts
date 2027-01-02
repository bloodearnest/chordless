// The songs waiting to be imported (src/components/import-queue.ts) on a phone: what they need is only there once the Worker has answered,
// so the layout test, which visits the page signed out, does not see it (CLAUDE.md, "UI is fluid").
import { expect, openApp, test } from './fixtures.ts'
import { keepSignIn } from './held-import.ts'
import { MOBILE_VIEWPORTS } from './mobile-pages.ts'

const file = (key: string) => ({ key, name: null })
const song = (id: string, title: string, over: object = {}) => ({
  id: `01SNG00000000000000000000${id}`,
  version: 1,
  createdAt: '2026-12-26T10:00:00.000Z',
  expiresAt: '2027-01-25T10:00:00.000Z',
  title,
  ccli: '7115744',
  songSelect: true,
  pickedKey: null,
  lacks: [],
  chart: file('G'),
  sheet: file('G'),
  ...over,
})
const SONGS = [
  song('1', 'Amazing Grace', { sheet: null }),
  song('2', 'Praise The Lord The Almighty Supercalifragilisticexpialidociously', {
    chart: file('Bbm'),
    sheet: file('Gb'),
  }),
  song('3', 'Be Thou My Vision', { chart: null }),
  song('4', 'It Is Well'),
  song('5', 'Our Own Song', { songSelect: false, sheet: null }),
]

for (const { width, height } of MOBILE_VIEWPORTS) {
  test(`the songs waiting fit a phone of ${width} x ${height}, with a file added and one removed`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await openApp(page)
    const answers = (songs: typeof SONGS) => {
      const real = window.fetch
      window.fetch = async (input, init) => {
        const { pathname, searchParams } = new URL(
          input instanceof Request ? input.url : input,
          location.href
        )
        if (pathname === '/session/cookie') return Response.json({}, { status: 503 })
        if (pathname === '/api/v2/song-imports') return Response.json({ imports: songs })
        if (pathname === '/api/v2/song-imports/files') {
          const into = songs.find(({ id }) => id === searchParams.get('import'))
          Object.assign(into as object, { version: 2, sheet: { key: 'G', name: null } })
          return Response.json({ import: into })
        }
        if (pathname.startsWith('/api/v2/song-imports/')) {
          songs.splice(
            songs.findIndex(({ id }) => pathname.endsWith(id)),
            1
          )
          return Response.json({ ok: true })
        }
        return real(input, init)
      }
    }
    // (on the page that is open too: signed in, it asks the Worker things, which knows no such session and would end it)
    await page.evaluate(answers, SONGS)
    await page.addInitScript(answers, SONGS)
    await keepSignIn(page)
    await page.goto('/import-song')

    const row = (title: string) => page.getByRole('listitem').filter({ hasText: title })
    await expect(page.getByRole('heading', { name: 'Need something first (3)' })).toBeVisible()
    await expect(row('Amazing Grace')).toContainText('Needs its lead sheet')
    const queue = page.locator('import-queue')
    const fits = async () =>
      expect(await queue.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await fits()

    await row('It Is Well').getByRole('button', { name: 'Remove It Is Well' }).click()
    await fits()
    await row('It Is Well').getByRole('button', { name: 'Remove it', exact: true }).click()
    await expect(row('It Is Well')).toHaveCount(0)

    await row('Amazing Grace')
      .getByLabel('Add lead sheet: Amazing Grace')
      .setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') })
    await expect(page.getByRole('heading', { name: 'Need something first (2)' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Ready to import (2)' })).toBeVisible()

    await page.getByText('Add more songs').click()
    // The two ways in, one open at a time, and why SongSelect's needs both files
    await page.getByText('From SongSelect', { exact: true }).click()
    await expect(page.getByText('Choose both files')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open SongSelect' })).toBeVisible()
    await page.locator('.from-songselect').getByText('Why both?').click()
    await expect(page.locator('.from-songselect why-both p')).toBeVisible()
    await fits()
    await page.getByText('Other ChordPro').click()
    await expect(page.getByLabel('Paste ChordPro')).toBeVisible()
    await expect(page.getByText('Choose both files')).toBeHidden()
    await fits()
  })
}
