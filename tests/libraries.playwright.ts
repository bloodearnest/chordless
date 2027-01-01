/**
 * The device on libraries (docs/DEVICE_LIBRARIES.md), in a browser: a church with two teams, each holding a copy of the
 * church's library in a database of its own, is moved into one library at the app's start with the flag on, and the pages read
 * it: each team's setlists in its own tab, the church's songs once, an edit kept under its team. Not signed in, so the check
 * against the server is left for later (and said); the move itself, and what reads the libraries, is what is tried here.
 */
import { expect, openApp, test } from './fixtures.ts'

test('a church with two teams is moved into one library, and the pages read it', {
  tag: '@logic',
}, async ({ page }) => {
  // Two teams of one church, each with the church's one song (the same uuid) and a setlist of its own, laid out the old way.
  // Libraries are on unless a device says not, so this device says not from its first load: a start still running while they are
  // made would make the library from spaces half made
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('laid-out')) localStorage.setItem('libraries', '0')
  })
  await openApp(page, '/')
  const ids = await page.evaluate(async () => {
    const { createSpace, updateSpace } = await import('/js/spaces/space.ts')
    const { openSpace } = await import('/js/db.ts')
    const { createSetlist } = await import('/js/setlist/new-setlist.ts')
    const { addChart } = await import('/js/library/song-add.ts')
    const sunday = await createSpace('Sunday')
    const youth = await createSpace('Youth')
    await updateSpace(sunday.id, {
      team: { id: 't-sunday', role: 'writer', churchId: 'c9', followed: true },
    })
    await updateSpace(youth.id, {
      team: { id: 't-youth', role: 'writer', churchId: 'c9', followed: true },
    })
    const a = await openSpace(sunday.id)
    const song = await addChart(a, '{title: Shared Song}\n{key: G}\n[G]Shared words', {
      versionLabel: 'x',
      importSource: 't',
      makeDefault: 'first',
    })
    await a.saveSetlist(createSetlist({ name: 'Sunday set', date: '2031-03-02' }))
    const b = await openSpace(youth.id)
    await b.saveChordPro((await a.getChordPro(song.chordproFileId)) as never)
    await b.saveSong((await a.getSong(song.uuid)) as never)
    await b.saveSetlist(createSetlist({ name: 'Youth set', date: '2031-03-09' }))
    a.db?.close()
    b.db?.close()
    return { sunday: sunday.id, youth: youth.id }
  })

  // Off no more, and the app started again: the move runs before any page opens a space
  await page.evaluate(() => {
    sessionStorage.setItem('laid-out', '1')
    localStorage.removeItem('libraries')
  })
  await page.reload()
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          // (opening a database that is not there makes it, empty: look first)
          if (!(await indexedDB.databases()).some(each => each.name === 'chordless')) return []
          const request = indexedDB.open('chordless')
          return new Promise<string[]>(resolve => {
            request.onsuccess = () => {
              const tx = request.result
                .transaction('libraries')
                .objectStore('libraries')
                .getAllKeys()
              tx.onsuccess = () => {
                request.result.close()
                resolve(tx.result.map(String))
              }
            }
            request.onerror = () => resolve([])
          })
        }),
      { timeout: 15000 }
    )
    .toContain('church-c9')

  // The old databases are left as they were
  const databases = await page.evaluate(async () =>
    (await indexedDB.databases()).map(each => each.name)
  )
  expect(databases).toContain('church-c9')
  expect(databases).toContain(ids.sunday)
  expect(databases).toContain(ids.youth)

  // Home: every team's setlists in one list, and a chip for each team that narrows it to that team's
  await openApp(page, '/')
  const chips = page.getByRole('group', { name: 'Show setlists of' })
  await expect(chips.getByRole('button', { name: 'Sunday' })).toBeVisible()
  await expect(page.locator('home-view')).toContainText('2031')
  await expect(page.locator('home-view')).toContainText('Sunday set')
  await expect(page.locator('home-view')).toContainText('Youth set')
  await chips.getByRole('button', { name: 'Youth' }).click()
  await expect(page.locator('home-view')).toContainText('Youth set')
  await expect(page.locator('home-view')).not.toContainText('Sunday set')

  // Library: the church's song is listed once, though both teams held it
  await page.goto('/songs')
  await expect(page.locator('library-view')).toContainText('Shared Song')
  await expect(page.locator('library-view song-list').getByText('Shared Song')).toHaveCount(1)

  // An edit under a team is kept in the one library, marked with that team, and the other team does not see it
  const kept = await page.evaluate(async youth => {
    const { openSpace } = await import('/js/db.ts')
    const { createSetlist } = await import('/js/setlist/new-setlist.ts')
    const db = await openSpace(youth)
    await db.saveSetlist(createSetlist({ name: 'Youth, added', date: '2031-03-16' }))
    const own = (await db.getAllSetlists()).map(setlist => setlist.name).sort()
    db.db?.close()
    return { own, library: db.dbName }
  }, ids.youth)
  expect(kept.library).toBe('church-c9')
  expect(kept.own).toEqual(['Youth set', 'Youth, added'])
  const sundays = await page.evaluate(async sunday => {
    const { openSpace } = await import('/js/db.ts')
    const db = await openSpace(sunday)
    const names = (await db.getAllSetlists()).map(setlist => setlist.name)
    db.db?.close()
    return names
  }, ids.sunday)
  expect(sundays).toEqual(['Sunday set'])

  // And it all holds after the app starts again (the move does not run twice)
  await page.goto('/')
  await page.reload()
  await expect(page.locator('home-view')).toContainText('Sunday set')
  await expect(page.locator('home-view')).toContainText('Youth set')
  await expect(page.locator('home-view')).toContainText('Youth, added')
})
