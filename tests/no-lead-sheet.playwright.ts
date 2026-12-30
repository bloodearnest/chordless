// The library's songs with no lead sheet, and adding one (docs/SONG_VERSIONS.md, "Songs with no lead sheet"), on the narrowest phones:
// what the page shows once a PDF is chosen is only there then, so its fit is tested here. The Worker's reading of the PDF is a stand-in.
import { expect, openApp, seedSetlist, test } from './fixtures.ts'
import { MOBILE_VIEWPORTS } from './mobile-pages.ts'
import { measure, melodyOf } from './score-build.ts'

const sideways = page =>
  page.evaluate(() => {
    const scrolled = [...document.querySelectorAll('add-lead-sheet, library-view')]
    return Math.max(
      document.documentElement.scrollWidth - window.innerWidth,
      ...scrolled.map(element => element.scrollWidth - element.clientWidth)
    )
  })

/** Make the space a church's, on the server, with this person an admin of it: who the songs are shown to, and what takes lead sheets */
const asAdmin = page =>
  page.evaluate(async () => {
    const { findSong } = await import('/js/spaces/all-spaces.ts')
    const { updateSpace } = await import('/js/spaces/space.ts')
    const found = await findSong('song-bravosong')
    await updateSpace(found?.space.id as string, {
      server: { libraryId: 'lib-1', movedAt: '2026-01-01' },
      team: { id: 'team-1', churchId: 'church-1', role: 'admin' },
    })
  })

for (const { width, height } of MOBILE_VIEWPORTS) {
  test(`songs with no lead sheet are found, and one is added, on ${width} x ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await openApp(page, '/')
    await seedSetlist(page)
    await asAdmin(page)
    await page.goto('/songs')
    await page.getByRole('button', { name: 'No lead sheet (3)' }).click()
    await expect(page).toHaveURL(/\/songs\?no-lead-sheet$/)
    await expect(page.locator('sheetless-songs song-card')).toHaveCount(3)
    expect(await sideways(page)).toBeLessThanOrEqual(0)

    const bravo = page.locator('sheetless-songs li', { hasText: 'Bravo Song' })
    await bravo.getByRole('link', { name: 'Add lead sheet' }).click()
    await expect(page).toHaveURL(/\/import-song\?song=song-bravosong$/)
    const add = page.locator('add-lead-sheet')
    await expect(add.getByRole('link', { name: 'Download it from SongSelect' })).toBeVisible()

    /** Choose a PDF, which the Worker reads as a lead sheet of so many sharps, and says is of another song: it is added all the same */
    const addSheet = async (fifths: number) => {
      const score = melodyOf('T', [measure(1, ['D4:2:Ho-', 'E4:2:ly'])])
      for (const each of score.measures) each.fifths = fifths
      await add.evaluate((element, score) => {
        const page = element as HTMLElement & { stage: unknown; keep: unknown }
        page.stage = async () => ({
          stageId: 'stage-1',
          score,
          chart: { title: 'Another Song With A Very Long Title Indeed', ccli: null },
        })
        page.keep = async () => {}
      }, score)
      await add
        .locator('input[type="file"]')
        .setInputFiles([
          { name: 'sheet.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') },
        ])
      await expect(add).toContainText('looks like it is for another song')
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      await add.getByRole('button', { name: 'Add it anyway' }).click()
    }
    // (the song is in D: one in C is not taken, and then one in D is)
    await addSheet(0)
    await expect(add).toContainText('That lead sheet is in C, and this song’s ChordPro is in D.')
    expect(await sideways(page)).toBeLessThanOrEqual(0)
    await addSheet(2)
    await expect(add).toContainText('Lead sheet added: Bravo Song')
    expect(await sideways(page)).toBeLessThanOrEqual(0)

    await add.getByRole('link', { name: 'Songs with no lead sheet' }).click()
    await expect(page.locator('sheetless-songs song-card')).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'No lead sheet (2)' })).toBeVisible()
  })
}
