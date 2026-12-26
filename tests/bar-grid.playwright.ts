// The instrumentals of a song that has a lead sheet are drawn by the bar (docs/JAZZ_CHARTS.md), however the song comes to be on the screen. A
// setlist gave a song its lead sheet only when it was opened, and not when it was swiped to: its instrumentals were then a line of chords.
import { writeMusicXml } from '../src/js/score-musicxml.ts'
import { expect, openApp, seedSetlist, test } from './fixtures.ts'
import { measure, melodyOf } from './score-build.ts'

const SHEET = writeMusicXml(
  melodyOf('Song', [
    measure(1, ['C4:4'], {
      section: 'INTRO',
      chords: [
        [0, 'C'],
        [2, 'F'],
      ],
    }),
    measure(2, ['C4:4'], { chords: [[0, 'G']] }),
    measure(3, ['C4:4:Holy'], { section: 'VERSE', chords: [[0, 'C']] }),
  ])
)

test('a song that is swiped to has the bars of its lead sheet, as one that is opened has', async ({
  page,
}) => {
  const url = await seedSetlist(page)
  await page.evaluate(async sheet => {
    const { openDefaultSpace } = await import('/js/all-spaces.ts')
    const { scoreRecord } = await import('/js/score-record.ts')
    const db = await openDefaultSpace()
    for (const song of await db.getAllSongs()) {
      const chart = await db.getChordPro(song.chordproFileId)
      if (!chart) continue
      const content = `{title: ${song.title}}\n{key: C}\n\n{comment: INTRO}\n{x_chordless_part: 1/1}\n[C] [F] [G]\n\n{comment: VERSE}\n{x_chordless_part: 3/1}\n[C]Holy\n`
      await db.saveChordPro({ ...chart, content })
      await db.saveScore(scoreRecord(song.uuid, sheet, 'C'))
    }
  }, SHEET)
  await openApp(page, `${url}/song/0`)
  const bars = (song: number) =>
    page.locator(`#song-${song} song-section[data-label="INTRO"] bar-grid`).locator('.bar')
  await expect(bars(0)).toHaveCount(2)

  // (as a finger does: the row is scrolled, and the page is told of nothing)
  for (const song of [1, 2]) {
    await page.locator('.song-container').evaluate((row, song) => {
      const place = row.querySelector<HTMLElement>(`#song-${song}`)
      row.scrollTo({ left: place?.offsetLeft, behavior: 'instant' })
    }, song)
    await expect(page).toHaveURL(new RegExp(`/song/${song}$`))
    await expect(bars(song)).toHaveCount(2)
  }
})
