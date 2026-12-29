// A setlist says that what was changed in it here is not on the server (src/components/setlist-sync-mark.ts): in the list, and in its
// header, on the narrowest phone, with all else that is there
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test.use({ viewport: { width: 320, height: 568 } })

test('is in the list and in the header of a song on a small phone, says why, and fits', async ({
  page,
}) => {
  await seedSetlist(page)
  await openApp(page, '/')
  await page.evaluate(async () => {
    const [{ openDefaultSpace }, { requestResult, transactionDone }] = await Promise.all([
      import('/js/spaces/all-spaces.ts' as string),
      import('/js/utils/idb.ts' as string),
    ])
    const db = await openDefaultSpace()
    const [setlist] = await db.getAllSetlists()
    const tx = db.db.transaction('space_outbox', 'readwrite')
    await requestResult(
      tx.objectStore('space_outbox').put({
        id: 'refused',
        base: null,
        change: { kind: 'setlist', id: setlist.id, op: 'put', baseVersion: null, record: setlist },
        refusal: { status: 'invalid', reason: 'A song is not in the library' },
      })
    )
    await transactionDone(tx)
    db.db.close()
  })
  await page.reload()
  const inList = page.locator('setlist-group setlist-sync-mark')
  await expect(inList).toBeVisible()

  await openApp(page, '/setlist/seeded-setlist/song/0')
  const mark = page.locator('#setlist-sync').getByRole('button', { name: 'Not synced' })
  await expect(mark).toBeInViewport({ ratio: 1 })
  // (nothing is pushed off: the menu, and the edit button beside it, are still there)
  for (const control of ['nav-button', 'edit-toggle'])
    await expect(page.locator(`app-header [part~="${control}"]`)).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

  await mark.click()
  const toast = page.locator('app-toast')
  await expect(toast).toContainText('Chordless could not accept them')
  await toast.getByText('Details').click()
  await expect(toast).toContainText('A song is not in the library')
})
