import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test('the home page lists every space’s setlists with a chip for each space, and opens a setlist of another space', {
  tag: '@logic',
}, async ({ page }) => {
  // Personal has the seeded setlist; a team has one of its own
  await seedSetlist(page, { setlistId: 'personal-setlist' })
  await page.evaluate(async () => {
    const { createSpace, updateSpace } = await import('/js/spaces/space.ts')
    const { openSpace } = await import('/js/db.ts')
    const { createSetlist } = await import('/js/setlist/new-setlist.ts')
    const team = await createSpace('Gateway Church')
    await updateSpace(team.id, { team: { id: 'space-tabtest1', role: 'writer' } })
    const db = await openSpace(team.id)
    await db.saveSetlist(
      createSetlist({ date: '2031-03-02', time: '10:30', type: 'sunday-am', name: 'Team set' })
    )
    db.db?.close()
  })

  await openApp(page, '/')
  // All the setlists at once, each tagged with its space, and a chip for each space after All
  const chips = page.getByRole('group', { name: 'Show setlists of' })
  await expect(chips.getByRole('button')).toHaveText(['All', 'Gateway Church', 'Personal'])
  await expect(chips.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('home-view')).toContainText('2031')
  await expect(page.locator('home-view')).toContainText('Personal')
  await chips.getByRole('button', { name: 'Personal' }).click()
  await expect(page.locator('home-view')).not.toContainText('2031')
  await chips.getByRole('button', { name: 'Gateway Church' }).click()
  await expect(page.locator('home-view')).toContainText('2031')

  // A setlist of the team opens from its id alone, in its own space.
  const group = page.locator('setlist-group').first()
  if ((await group.getAttribute('expanded')) === null) await group.getByRole('button').click()
  await group.getByRole('link').first().click()
  await expect(page).toHaveURL(/\/setlist\//)
  await expect(page.locator('body')).toContainText('Team set')
})

test('on a narrow screen a setlist’s team tag is stacked under its song count, and beside it on a wide one', {
  tag: '@logic',
}, async ({ page }) => {
  await seedSetlist(page, { setlistId: 'personal-setlist' })
  await page.evaluate(async () => {
    const { createSpace, updateSpace } = await import('/js/spaces/space.ts')
    const { openSpace } = await import('/js/db.ts')
    const { createSetlist } = await import('/js/setlist/new-setlist.ts')
    const team = await createSpace('Gateway Church')
    await updateSpace(team.id, { team: { id: 'space-tagtest1', role: 'writer' } })
    const db = await openSpace(team.id)
    await db.saveSetlist(
      createSetlist({ date: '2031-03-02', time: '10:30', type: 'sunday-am', name: 'Team set' })
    )
    db.db?.close()
  })
  const boxes = async () => {
    const row = page.locator('setlist-group .setlist-button').first()
    const tag = await row.locator('.setlist-space').boundingBox()
    const count = await row.locator('.setlist-song-count').boundingBox()
    if (!tag || !count) throw new Error('no tag or count')
    return { tag, count }
  }

  await page.setViewportSize({ width: 360, height: 700 })
  await openApp(page, '/')
  await expect(page.locator('setlist-group .setlist-space').first()).toBeVisible()
  const narrow = await boxes()
  // (under the song count, both against the right edge)
  expect(narrow.tag.y).toBeGreaterThanOrEqual(narrow.count.y + narrow.count.height - 1)
  expect(
    Math.abs(narrow.tag.x + narrow.tag.width - (narrow.count.x + narrow.count.width))
  ).toBeLessThan(2)

  await page.setViewportSize({ width: 1000, height: 700 })
  const wide = await boxes()
  // (beside it, before it, on the same line)
  expect(wide.tag.x + wide.tag.width).toBeLessThanOrEqual(wide.count.x + 1)
  expect(
    Math.abs(wide.tag.y + wide.tag.height / 2 - (wide.count.y + wide.count.height / 2))
  ).toBeLessThan(4)
})

test('on a narrow screen a long team name in the tag wraps into two even lines', {
  tag: '@logic',
}, async ({ page }) => {
  await seedSetlist(page, { setlistId: 'personal-setlist' })
  await page.evaluate(async () => {
    const { createSpace, updateSpace } = await import('/js/spaces/space.ts')
    const { openSpace } = await import('/js/db.ts')
    const { createSetlist } = await import('/js/setlist/new-setlist.ts')
    const team = await createSpace('Gateway Leeds Worship Team')
    await updateSpace(team.id, { team: { id: 'space-balance1', role: 'writer' } })
    const db = await openSpace(team.id)
    await db.saveSetlist(
      createSetlist({ date: '2031-03-02', time: '10:30', type: 'sunday-am', name: 'Team set' })
    )
    db.db?.close()
  })
  await page.setViewportSize({ width: 360, height: 700 })
  await openApp(page, '/')
  const tag = page
    .locator('setlist-group .setlist-space', { hasText: 'Gateway Leeds Worship Team' })
    .first()
  await expect(tag).toBeVisible()
  // (the widths of the lines of the name, as the browser laid them out)
  const lines = await tag.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const widths = new Map<number, number>()
    for (const rect of range.getClientRects()) {
      const top = Math.round(rect.top)
      widths.set(top, Math.max(widths.get(top) ?? 0, rect.width))
    }
    return [...widths.entries()].sort((a, b) => a[0] - b[0]).map(([, width]) => width)
  })
  expect(lines).toHaveLength(2)
  // ("Gateway Leeds" and "Worship Team", not "Gateway Leeds Worship" and "Team")
  expect(Math.min(...lines) / Math.max(...lines)).toBeGreaterThan(0.7)
})
