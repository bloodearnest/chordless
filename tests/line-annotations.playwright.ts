// Annotations on a line, and on a bar of the grid (docs/ANNOTATIONS.md): made with a tap in edit mode, and at the same place in the song whichever way
// a section is shown
import type { Locator, Page } from '@playwright/test'
import { makeEntry, makeSetlist, makeSong } from './builders.ts'
import { enterEditMode, expect, hold, openApp, test } from './fixtures.ts'
import { measure, melodyOf } from './score-build.ts'

const sung = (n: number, words: string, chords: [number, string][], section?: string) =>
  measure(
    n,
    words.split(' ').map(word => `G4:1:${word}`),
    { chords, ...(section ? { section } : {}) }
  )
const sheet = melodyOf(null, [
  ...['G', 'C', 'D', 'G'].map((chord, i) =>
    measure(i + 1, ['r:4'], { chords: [[0, chord]], ...(i ? {} : { section: 'INTRO' }) })
  ),
  sung(
    5,
    'Morning light is here.',
    [
      [0, 'G'],
      [2, 'D'],
    ],
    'VERSE'
  ),
  sung(6, 'Every star has gone', [[0, 'Em']]),
  sung(7, 'far away from me.', [
    [0, 'C'],
    [2, 'G'],
  ]),
  sung(
    8,
    'Sing it out now',
    [
      [0, 'C'],
      [2, 'D'],
    ],
    'CHORUS'
  ),
])

async function seed(page: Page): Promise<void> {
  await openApp(page, '/songs')
  const song = makeSong({
    uuid: 'sheet-song',
    id: 'title-morninglight',
    title: 'Morning Light',
    titleNormalized: 'morninglight',
    key: 'G',
    originalKey: 'G',
    importSource: 'songselect-lead-sheet',
    chordproFileId: 'chordpro-sheet',
  })
  const setlist = makeSetlist({
    id: 'sheet-setlist',
    songs: [makeEntry({ songId: song.id, songUuid: song.uuid, key: 'A' })],
  })
  await page.evaluate(
    async ({ sheet, song, setlist }) => {
      const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
      const { sheetChart } = await import('/js/chart/sheet-chart.ts')
      const { writeMusicXml } = await import('/js/score/score-musicxml.ts')
      const { scoreRecord } = await import('/js/score/score-record.ts')
      const db = await openDefaultSpace()
      await db.saveChordPro({
        id: song.chordproFileId,
        content: `{title: ${song.title}}\n{key: G}\n\n${sheetChart(sheet, null, { key: 'G' })}`,
        contentHash: 'sheet',
      })
      await db.saveSong(song)
      await db.saveScore(scoreRecord(song.uuid, writeMusicXml(sheet), 'G'))
      await db.saveSetlist(setlist)
    },
    { sheet, song, setlist }
  )
  await openApp(page, '/setlist/sheet-setlist/song/0')
  await enterEditMode(page)
}

const section = (page: Page, label: string) => page.locator(`song-section[data-label="${label}"]`)
const editor = (page: Page) => page.locator('annotation-editor dialog')
async function write(page: Page, about: string, text: string) {
  await expect(editor(page)).toContainText(about)
  await editor(page).getByRole('textbox').fill(text)
  await editor(page).getByRole('button', { name: 'Done' }).click()
  await expect(editor(page)).toBeHidden()
}
/** A chord: as wide as its text, and as tall as its row (a font is taller than that, by as much as the browser likes) */
const boxOfChord = async (chord: Locator) => {
  const [text, row] = [await boxOf(chord.locator('chord-display')), await boxOf(chord)]
  return { x: text.x, width: text.width, y: row.y, height: row.height }
}
const boxOf = async (locator: Locator) =>
  (await locator.boundingBox()) as { x: number; y: number; width: number; height: number }

for (const width of [320, 375, 1100])
  test(`a line, a bar and a section are annotated by holding them, and are where they were in the other view, at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await seed(page)
    const verse = section(page, 'VERSE')
    const intro = section(page, 'INTRO')
    const lines = verse.locator('.chord-line')
    const before = await boxOf(lines.nth(1))

    await hold(lines.nth(1).locator('.lyrics', { hasText: 'star' }), editor(page))
    await write(page, 'Every star has gone far away from me', 'drums in')
    await hold(lines.nth(0).locator('.lyrics', { hasText: 'light' }), editor(page))
    await write(
      page,
      'Morning light is here',
      'a long one that has far too much to say to go beside any line'
    )
    await hold(verse.locator('.section-title'), editor(page))
    await write(page, 'VERSE', 'quietly')
    await hold(intro.locator('.bar').nth(2), editor(page), { x: 8, y: 4 })
    await write(page, 'a bar of INTRO', 'big hit')
    const shot = async (name: string) =>
      process.env.EDITOR_SHOTS &&
      page.screenshot({ path: `${process.env.EDITOR_SHOTS}/lines-${name}-${width}.png` })
    await page.waitForTimeout(200)
    await shot('words')

    // The short one takes no height where there is room for it at the end of its first row, which on a phone goes by the font. Else it has a row above, as
    // the long one has
    const note = lines.nth(1).locator('.annotation')
    await expect(note).toHaveText('drums in')
    await expect(async () => {
      const taller = (await boxOf(lines.nth(1))).height - before.height
      const own = (await boxOf(note)).height
      const isBeside = Math.abs(taller) <= 6
      expect(isBeside || Math.abs(taller - own) <= 6, `${taller} taller`).toBe(true)
      if (width === 1100) expect(isBeside).toBe(true)
    }).toPass()
    const clear = async () => {
      const own = await boxOf(note.first())
      for (const chord of await lines.nth(1).locator('.chord:not(.chord-empty)').all()) {
        const { x, y, width, height } = await boxOfChord(chord)
        const isApart =
          own.x >= x + width ||
          own.x + own.width <= x ||
          own.y >= y + height - 4 ||
          own.y + own.height <= y + 4
        expect(isApart).toBe(true)
      }
    }
    await expect(clear).toPass()
    if (width < 400) {
      const long = await boxOf(lines.nth(0).locator('.annotation'))
      const chord = await boxOfChord(lines.nth(0).locator('.chord:not(.chord-empty)').first())
      expect(long.y + long.height).toBeLessThanOrEqual(chord.y + 4)
    }
    const overBar = async (grid: Locator, bar: number, text: string) => {
      const [a, b] = [
        await boxOf(grid.locator('.annotation', { hasText: text })),
        await boxOf(grid.locator('.bar').nth(bar)),
      ]
      expect(a.y + a.height).toBeLessThanOrEqual(b.y + 2)
      expect(a.x).toBeGreaterThanOrEqual(b.x - 2)
      expect(a.x).toBeLessThan(b.x + b.width)
    }
    await overBar(intro.locator('bar-grid'), 2, 'big hit')

    // Chords only: each is over the bar its line starts in, and one more is put on a bar
    await verse.getByRole('button', { name: 'Show chords in VERSE' }).click()
    const grid = verse.locator('bar-grid')
    await expect(grid.locator('.bar')).toHaveCount(3)
    await overBar(grid, 0, 'a long one')
    await overBar(grid, 1, 'drums in')
    await hold(grid.locator('.bar').nth(2), editor(page), { x: 4, y: 3 })
    await write(page, 'a bar of VERSE', 'stop')
    await overBar(grid, 2, 'stop')
    await shot('chords')
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    ).toBeLessThanOrEqual(0)

    // And in the words again it is on the line that bar is in
    await verse
      .getByRole('button', { name: /^Show (all|lyrics and chords|everything).* in VERSE/i })
      .click()
    await expect(lines.nth(1).locator('.annotation')).toHaveText(['drums in', 'stop'])
    await expect(clear).toPass()
    await shot('both')

    // Holding one changes it, and nothing else opens
    await hold(lines.nth(1).locator('.annotation', { hasText: 'drums' }), editor(page))
    await expect(editor(page).getByRole('textbox')).toHaveValue('drums in')
    await editor(page).getByRole('button', { name: 'Delete' }).click()
    await expect(lines.nth(1).locator('.annotation')).toHaveText(['stop'])
    await hold(lines.nth(1).locator('chord-display').first(), editor(page))
    await expect(editor(page)).toContainText('New annotation')
  })
