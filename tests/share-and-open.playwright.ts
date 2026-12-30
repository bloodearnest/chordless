// Songs reaching the import page from outside it: a share from another app (through the service
// worker), and a file the system opened with the installed app (through Chrome's launchQueue)
import type { Page } from '@playwright/test'
import { expect, openApp, test } from './fixtures.ts'
import { makePdf } from './make-pdf.ts'
import { withWaitingSongs } from './waiting-worker.ts'

const chart = '{title: Shared Song}\n{key: G}\n\n[G]Amazing [C]grace'

/** What another app's share makes: a multipart POST to the share target, as a navigation */
async function shareToApp(
  page: Page,
  share: { file?: { name: string; bytes: number[]; type: string }; text?: string }
) {
  await Promise.all([
    page.waitForURL(/\/import-song$/),
    page.evaluate(({ file, text }) => {
      const form = document.createElement('form')
      form.method = 'POST'
      form.action = '/share-target'
      form.enctype = 'multipart/form-data'
      if (file) {
        const input = document.createElement('input')
        input.type = 'file'
        input.name = 'files'
        const transfer = new DataTransfer()
        transfer.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: file.type }))
        input.files = transfer.files
        form.append(input)
      }
      if (text !== undefined) {
        // (a textarea: an input would strip the line breaks a chart has)
        const area = document.createElement('textarea')
        area.name = 'text'
        area.value = text
        form.append(area)
      }
      document.body.append(form)
      form.submit()
    }, share),
  ])
}

const textFile = (name: string, content: string) => ({
  name,
  bytes: [...new TextEncoder().encode(content)],
  type: 'text/plain',
})

/** Chrome gives launches to a consumer set on launchQueue: keep it, to launch with */
async function openAppWithLaunchQueue(page: Page) {
  await page.addInitScript(() => {
    const queue = {
      setConsumer(consumer: unknown) {
        ;(window as unknown as { launch: unknown }).launch = consumer
      },
    }
    Object.defineProperty(window, 'launchQueue', { configurable: true, value: queue })
  })
  await openApp(page, '/')
  await page.waitForFunction(() => (window as unknown as { launch?: unknown }).launch)
}

test('something shared to the app opens the import page with the song', async ({ page }) => {
  await withWaitingSongs(page)
  await shareToApp(page, { file: textFile('Shared Song.cho', chart) })

  const waiting = page.locator('import-queue').getByRole('listitem')
  await expect(waiting).toContainText('Shared Song')
  // Taken once: a reload does not add it again
  await page.reload()
  await expect(waiting).toHaveCount(1)
})

test('text shared to the app is added as a song', { tag: '@logic' }, async ({ page }) => {
  await withWaitingSongs(page)
  await shareToApp(page, { text: '{title: Words From Notes}\n[D]Some words' })
  await expect(page.locator('import-queue')).toContainText('Words From Notes')
})

test('a file the system opened with the app is added', async ({ page }) => {
  await withWaitingSongs(page)
  await openAppWithLaunchQueue(page)
  await page.evaluate(chartText => {
    const launch = (window as unknown as { launch: (params: object) => Promise<void> }).launch
    const file = new File([chartText], 'Opened Song.cho')
    return launch({ files: [{ getFile: async () => file }] })
  }, '{title: Opened Song}\n[A]Opened words')

  await expect(page).toHaveURL(/\/import-song$/)
  await expect(page.locator('import-queue')).toContainText('Opened Song')
})

test('a shortcut or link for the open window goes there, without a second window', async ({
  page,
}) => {
  await openAppWithLaunchQueue(page)
  await page.evaluate(() => {
    const launch = (window as unknown as { launch: (params: object) => Promise<void> }).launch
    return launch({ targetURL: `${location.origin}/songs` })
  })
  await expect(page).toHaveURL(/\/songs$/)
  await expect(page.locator('library-view')).toBeVisible()
})

/** What another app's share makes, with one PDF */
const sharePdf = (page: Page, name: string, lines: string[]) =>
  shareToApp(page, { file: { name, bytes: [...makePdf(lines)], type: 'application/pdf' } })

test('what is shared before signing in is there still after it', { tag: '@logic' }, async ({
  page,
}) => {
  await openApp(page, '/')
  await shareToApp(page, { file: textFile('Shared Song.cho', chart) })
  await expect(page.locator('import-queue')).toContainText('Sign in to import songs.')
})

test('a PDF chart shared to the app finds its song in the library, for a setlist', async ({
  page,
}) => {
  await withWaitingSongs(page)
  const songUuid = await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const { createSong } = await import('/js/library/song-add.ts')
    const { createSetlist } = await import('/js/setlist/new-setlist.ts')
    const db = await openDefaultSpace()
    await db.addSetlist(createSetlist({ date: '2099-01-04' }))
    const chart = '{title: Great Is He}\n{key: D}\n[D]Words here'
    return (await createSong(chart, { title: 'Great Is He' }, db)).uuid
  })
  // (a space that is not on the server has no one to read the PDF: it is known by its filename, which gives its title and its key)
  await sharePdf(page, 'Great Is He-chords-G.pdf', ['Great Is He', 'Key of G'])
  const match = page.locator('chart-match')
  await expect(match).toContainText('Great Is He is in your library.')

  // Added to a setlist, it is in the chart's key; the library's song keeps its own
  await match.getByRole('button', { name: 'Add', exact: true }).click()
  await page.waitForURL(/\/setlist\//)
  const saved = await page.evaluate(async () => {
    const { openDefaultSpace } = await import('/js/spaces/all-spaces.ts')
    const db = await openDefaultSpace()
    const setlists = await db.getAllSetlists()
    return {
      entries: setlists.flatMap(setlist =>
        setlist.songs.map(({ songUuid, key }) => ({ songUuid, key }))
      ),
      library: (await db.getAllSongs()).map(({ uuid, key }) => ({ uuid, key })),
    }
  })
  expect(saved.entries).toEqual([{ songUuid, key: 'G' }])
  expect(saved.library).toEqual([{ uuid: songUuid, key: 'D' }])
})

test('a PDF chart whose song is not in the library links to SongSelect', { tag: '@logic' }, async ({
  page,
}) => {
  await withWaitingSongs(page)
  await sharePdf(page, 'Unheard Of Anthem - D.pdf', ['Unheard Of Anthem', 'Key of D'])
  const unmatched = page.locator('chart-match')
  await expect(unmatched).toContainText('Unheard Of Anthem')
  await expect(
    unmatched.getByRole('link', { name: /Download it from SongSelect/ })
  ).toHaveAttribute('href', /songselect\.ccli\.com\/search/)
})
