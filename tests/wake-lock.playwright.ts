// Keeping the screen awake while a setlist is open, and the Preferences panel for it
import { expect, openApp, seedSetlist, test } from './fixtures.ts'

/** A navigator.wakeLock that counts the locks asked for and let go */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // On battery unless a test plugs it in (a desktop browser says it is on mains)
    const battery = Object.assign(new EventTarget(), { charging: false })
    ;(window as unknown as { battery: typeof battery }).battery = battery
    Object.defineProperty(navigator, 'getBattery', {
      configurable: true,
      value: async () => battery,
    })
    const log = { requested: 0, released: 0, refuse: false }
    ;(window as unknown as { wakeLockLog: typeof log }).wakeLockLog = log
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          if (log.refuse) throw new DOMException('refused', 'NotAllowedError')
          log.requested++
          const lock = new EventTarget() as EventTarget & { release: () => Promise<void> }
          lock.release = async () => {
            log.released++
            lock.dispatchEvent(new Event('release'))
          }
          return lock
        },
      },
    })
  })
})

/** The Preferences modal over an open setlist, which holds the screen: its panel */
async function preferencesOverSetlist(page) {
  await seedSetlist(page)
  await page.goto('/setlist/seeded-setlist')
  await page.getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('button', { name: 'Preferences' }).click()
  return page.locator('nav-menu app-preferences')
}

const log = page => page.evaluate(() => (window as unknown as { wakeLockLog: object }).wakeLockLog)

test('a setlist keeps the screen awake, and leaving it lets go', async ({ page }) => {
  await seedSetlist(page)
  await page.goto('/setlist/seeded-setlist')
  await expect.poll(() => log(page)).toMatchObject({ requested: 1, released: 0 })

  // Moving to a song in the same setlist keeps the one lock
  await page.locator('setlist-overview song-card').first().click()
  await expect(page).toHaveURL(/\/song\/0$/)
  expect(await log(page)).toMatchObject({ requested: 1, released: 0 })

  // Another page of the app, reached in place (a page load would drop the document), lets go
  await page.locator('#app-header').getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('link', { name: 'Song Library' }).click()
  await expect(page).toHaveURL(/\/songs$/)
  await expect.poll(() => log(page)).toMatchObject({ released: 1 })
})

test('the library and the home page do not ask for the screen', { tag: '@logic' }, async ({
  page,
}) => {
  await openApp(page, '/')
  await openApp(page, '/songs')
  expect(await log(page)).toMatchObject({ requested: 0 })
})

test('the Preferences panel says the screen is awake over a setlist, and nothing when the checkbox says it all', async ({
  page,
}) => {
  await openApp(page, '/preferences')
  await expect(page.locator('app-preferences #toggle-keep-awake')).toBeChecked()
  await expect(page.locator('app-preferences #wake-lock-status')).toHaveCount(0)

  const panel = await preferencesOverSetlist(page)
  const status = panel.locator('#wake-lock-status')
  await expect(status).toHaveAttribute('data-state', 'active')
  await expect(status).toHaveAttribute('data-look', 'good')
  await expect(status).toContainText('Awake')
  expect(await log(page)).toMatchObject({ requested: 1, released: 0 })

  await panel.getByRole('checkbox', { name: 'Keep the screen awake' }).uncheck()
  await expect(panel.locator('#keep-awake-limit')).toBeDisabled()
  await expect(status).toHaveCount(0)
  expect(await log(page)).toMatchObject({ released: 1 })
})

test('when the device refuses, it says so, and offers to ask again', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as unknown as { wakeLockLog: { refuse: boolean } }).wakeLockLog.refuse = true
  })
  const panel = await preferencesOverSetlist(page)
  const status = panel.locator('#wake-lock-status')
  await expect(status).toHaveAttribute('data-state', 'failed')
  await expect(status).toHaveAttribute('data-look', 'bad')
  // (what the browser called the refusal is for a developer: the page says what the device did)
  await expect(status).toContainText('The device refused it')
  await expect(status).not.toContainText('NotAllowedError')
  await expect(panel.getByRole('button', { name: 'Ask again' })).toBeVisible()
})

test('the longest time with no touch is chosen in Preferences, and is half an hour at first', async ({
  page,
}) => {
  const panel = await preferencesOverSetlist(page)
  const limit = panel.locator('#keep-awake-limit')
  await expect(limit).toHaveValue('30')
  await expect(limit.locator('option')).toHaveText([
    '15 minutes',
    '30 minutes',
    '1 hour',
    '2 hours',
    '4 hours',
    'No limit',
  ])

  await expect(panel.locator('#wake-lock-status')).toContainText('30 minutes')
  await limit.selectOption('60')
  await expect(panel.locator('#wake-lock-status')).toContainText('1 hour')
  expect(await page.evaluate(() => localStorage.getItem('keep_awake_minutes'))).toBe('60')
  await limit.selectOption('0')
  await expect(panel.locator('#wake-lock-status')).not.toContainText('no touch for')
})

test('there is no time limit on mains power', async ({ page }) => {
  const panel = await preferencesOverSetlist(page)
  const status = panel.locator('#wake-lock-status')
  await expect(panel.locator('#wake-power')).toContainText('On battery')
  await expect(status).toContainText('until there is no touch for 30 minutes')

  await page.evaluate(() => {
    const { battery } = window as unknown as { battery: EventTarget & { charging: boolean } }
    battery.charging = true
    battery.dispatchEvent(new Event('chargingchange'))
  })
  // Said once, under the setting, not in the status as well
  await expect(status).not.toContainText('mains power')
  await expect(panel.locator('#wake-power')).toContainText('On mains power')
  await expect(status).not.toContainText('no touch for')
})

test('turning it off in Preferences stops a setlist from asking', { tag: '@logic' }, async ({
  page,
}) => {
  await seedSetlist(page)
  await page.goto('/preferences')
  await page
    .locator('app-preferences')
    .getByRole('checkbox', { name: 'Keep the screen awake' })
    .uncheck()
  await page.goto('/setlist/seeded-setlist')
  await expect(page.locator('setlist-overview song-card').first()).toBeVisible()
  expect(await log(page)).toMatchObject({ requested: 0 })
})

test("the menu's Preferences modal shows the state of the page under it", {
  tag: '@logic',
}, async ({ page }) => {
  await seedSetlist(page)
  await page.goto('/setlist/seeded-setlist')
  await expect.poll(() => log(page)).toMatchObject({ requested: 1 })
  const openPreferences = async () => {
    await page.getByRole('button', { name: 'Navigation menu' }).click()
    await page.locator('nav-menu').getByRole('button', { name: 'Preferences' }).click()
    return page.locator('nav-menu app-preferences #wake-lock-status')
  }

  // Over a setlist, the screen is being held
  const status = await openPreferences()
  await expect(status).toHaveAttribute('data-state', 'active')
  await expect(status).toHaveAttribute('data-look', 'good')
  await expect(status).toContainText('Awake')
  await page.keyboard.press('Escape')

  // Over the library, it is not: the checkbox says all there is to say
  await page.getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('link', { name: 'Song Library' }).click()
  await expect(page).toHaveURL(/\/songs$/)
  await expect.poll(() => log(page)).toMatchObject({ released: 1 })
  await page.getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('button', { name: 'Preferences' }).click()
  await expect(page.locator('nav-menu app-preferences #toggle-keep-awake')).toBeVisible()
  await expect(status).toHaveCount(0)
})
