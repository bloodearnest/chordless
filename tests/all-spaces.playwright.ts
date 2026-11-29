import { expect, openApp, seedSetlist, test } from './fixtures.ts'

test('the home page has a tab for each space, the default first, and opens a setlist of another space', {
  tag: '@logic',
}, async ({ page }) => {
  // Personal has the seeded setlist; a team has one of its own
  await seedSetlist(page, { setlistId: 'personal-setlist' })
  await page.evaluate(async () => {
    const { createSpace, updateSpace } = await import('/js/space.ts')
    const { openSpace, createSetlist } = await import('/js/db.ts')
    const team = await createSpace('Gateway Church')
    await updateSpace(team.id, { team: { id: 'space-tabtest1', role: 'writer' } })
    const db = await openSpace(team.id)
    await db.saveSetlist(
      createSetlist({ date: '2031-03-02', time: '10:30', type: 'sunday-am', name: 'Team set' })
    )
    db.db?.close()
  })

  await openApp(page, '/')
  // A tab for each space, the default (the Team) first and shown: only its setlists
  const tabs = page.getByRole('tablist', { name: 'Setlists of' })
  await expect(tabs.getByRole('tab')).toHaveText(['Gateway Church', 'Personal'])
  await expect(tabs.getByRole('tab', { name: 'Gateway Church' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(page.locator('home-view')).toContainText('2031')
  await tabs.getByRole('tab', { name: 'Personal' }).click()
  await expect(page.locator('home-view')).not.toContainText('2031')
  await tabs.getByRole('tab', { name: 'Gateway Church' }).click()

  // A setlist of the team opens from its id alone, in its own space.
  const group = page.locator('setlist-group').first()
  if ((await group.getAttribute('expanded')) === null) await group.getByRole('button').click()
  await group.getByRole('link').first().click()
  await expect(page).toHaveURL(/\/setlist\//)
  await expect(page.locator('body')).toContainText('Team set')
})
