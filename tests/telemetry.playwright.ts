// The page's usage reports (docs/OBSERVABILITY.md): what it sends to our Worker, with nothing
// going further (the route is answered here, as the Worker would, 204)
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

interface Batch {
  resourceSpans: {
    resource: { attributes: { key: string; value: { stringValue?: string } }[] }
    scopeSpans: {
      spans: { name: string; attributes: { key: string; value: Record<string, unknown> }[] }[]
    }[]
  }[]
}

// (no service worker: it would answer for the page, and the route below would not see the request)
test.use({ serviceWorkers: 'block' })

/** An error in the page, and the page leaving, which sends what is waiting */
async function throwAndLeave(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(
      new ErrorEvent('error', { error: new Error('a test error'), message: 'a test error' })
    )
    window.dispatchEvent(new Event('pagehide'))
  })
}

test('the app starts when the telemetry module cannot be loaded', { tag: '@logic' }, async ({
  page,
}) => {
  await page.route(
    url => url.pathname === '/js/telemetry/start.ts',
    route => route.abort('internetdisconnected')
  )
  const handled = page.waitForEvent('console', {
    predicate: message =>
      message.type() === 'warning' && message.text().startsWith('[telemetry] could not load'),
  })
  await page.goto('/')
  await handled
  await expect(page.locator('home-view')).toBeVisible()
  await page.getByRole('button', { name: 'Navigation menu' }).click()
  await page.locator('nav-menu').getByRole('link', { name: 'Song Library' }).click()
  await expect(page.locator('library-view')).toBeVisible()
})

test('an error in the page is reported, with the device and the page it was on', async ({
  page,
}) => {
  const batches: Batch[] = []
  await page.route('**/api/otlp/v1/traces', async route => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers()['content-type']).toContain('application/json')
    batches.push(route.request().postDataJSON() as Batch)
    await route.fulfill({ status: 204 })
  })
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('nav-menu'))

  // Startup spans may arrive first, or in a separate batch.
  const errorReport = () => {
    for (const batch of batches) {
      for (const group of batch.resourceSpans) {
        const span = group.scopeSpans
          .flatMap(scope => scope.spans)
          .find(s => s.name === 'chordless.error')
        if (span) return { group, span }
      }
    }
    return undefined
  }
  // (the reports start when the page is idle: an error is thrown until one is heard. The page
  // flushes when it is left, and the tests' clock is not running, so they leave it)
  await expect
    .poll(
      async () => {
        await throwAndLeave(page)
        return errorReport()
      },
      { timeout: 30_000, intervals: [500] }
    )
    .toBeDefined()

  const report = errorReport()
  if (!report) throw new Error('Missing error span')
  const resource = Object.fromEntries(
    report.group.resource.attributes.map(a => [a.key, a.value.stringValue])
  )
  expect(resource['service.name']).toBe('chordless-web')
  expect(resource['user_agent.original']).toContain('Mozilla')
  const attributes = Object.fromEntries(report.span.attributes.map(a => [a.key, a.value]))
  expect(attributes['chordless.route']).toEqual({ stringValue: expect.any(String) })
  expect(attributes['chordless.online']).toEqual({ boolValue: true })
  const device = (attributes['device.id'] as { stringValue: string }).stringValue
  expect(device).toMatch(/^[0-9a-f-]{36}$/)
  // The id is the one kept on this device, which Preferences' switch forgets when it is turned off
  expect(await page.evaluate(() => localStorage.getItem('telemetry-device-id'))).toBe(device)
})

test('turning the reports off in Preferences forgets this device’s id', { tag: '@logic' }, async ({
  page,
}) => {
  await page.route('**/api/otlp/v1/traces', route => route.fulfill({ status: 204 }))
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('nav-menu'))
  // (the id is made when the first span starts: an error is thrown until there is one)
  await expect
    .poll(
      async () => {
        await throwAndLeave(page)
        return page.evaluate(() => localStorage.getItem('telemetry-device-id'))
      },
      { timeout: 30_000, intervals: [500] }
    )
    .not.toBeNull()
  await page.evaluate(async () => {
    const { setTelemetryPreference } = await import('/js/preferences.ts')
    setTelemetryPreference(false)
  })
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('telemetry-device-id')))
    .toBeNull()
})

test('the privacy page has the switch for the reports, and it forgets the id', {
  tag: '@logic',
}, async ({ page }) => {
  await page.route('**/api/otlp/v1/traces', route => route.fulfill({ status: 204 }))
  await page.goto('/privacy.html')
  const toggle = page.getByLabel('Send anonymous usage reports from this device')
  await expect(toggle).toBeChecked()
  await expect(page.locator('usage-reports-setting #support-id')).toHaveText(/^[0-9a-f]{8}$/)
  await toggle.uncheck()
  await expect(page.locator('usage-reports-setting #support-id')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('telemetry'))).toBe('false')
  expect(await page.evaluate(() => localStorage.getItem('telemetry-device-id'))).toBeNull()
})

test('a setlist session: opened, then left, with the same session id on both and what happened between', async ({
  page,
}) => {
  const spans: { name: string; attributes: Record<string, Record<string, unknown>> }[] = []
  await page.route('**/api/otlp/v1/traces', async route => {
    const batch = route.request().postDataJSON() as Batch
    for (const { scopeSpans } of batch.resourceSpans) {
      for (const span of scopeSpans.flatMap(scope => scope.spans)) {
        spans.push({
          name: span.name,
          attributes: Object.fromEntries(span.attributes.map(a => [a.key, a.value])),
        })
      }
    }
    await route.fulfill({ status: 204 })
  })
  await page.goto('/')
  await page.waitForFunction(() => document.querySelector('nav-menu'))

  // (a setlist opened before the reports have started is not reported: wait for them with an error)
  await expect
    .poll(
      async () => {
        await throwAndLeave(page)
        return spans.find(span => span.name === 'chordless.error')
      },
      { timeout: 30_000, intervals: [500] }
    )
    .toBeDefined()

  await page.locator('welcome-card').getByRole('button', { name: 'Add a sample setlist' }).click()
  await expect(page.locator('setlist-overview song-card')).toHaveCount(4)
  await page.locator('setlist-overview song-card').nth(1).click()
  await expect(page).toHaveURL(/\/song\/1$/)

  // The screen turned: the layout is checked once it has settled (and late), and agrees with itself
  await page.setViewportSize({ width: 1366, height: 1024 })
  await page.waitForTimeout(2000)

  // The tab closed: the session ends, and what is waiting is sent
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await expect
    .poll(() => spans.filter(span => span.name.startsWith('chordless.setlist.')).length, {
      timeout: 15_000,
    })
    .toBe(2)

  // (three: the two after the turn, and the one the page asks for, late, when a setlist opens)
  const checks = () => spans.filter(span => span.name === 'chordless.layout.check')
  await expect.poll(() => checks().length).toBe(3)
  const phaseOf = (check: (typeof spans)[number]) =>
    (check.attributes['chordless.layout.phase'] as { stringValue: string }).stringValue
  expect(checks().map(phaseOf).sort()).toEqual(['late', 'open', 'settled'])
  for (const check of checks()) {
    expect(check.attributes['chordless.layout.ok']).toEqual({ boolValue: true })
  }
  // (the two after the turn read the window as it was turned to; the one at opening may be before it)
  for (const check of checks().filter(check => phaseOf(check) !== 'open')) {
    expect(check.attributes['chordless.layout.inner_width']).toEqual({ intValue: 1366 })
  }

  const open = spans.find(span => span.name === 'chordless.setlist.open')
  const leave = spans.find(span => span.name === 'chordless.setlist.leave')
  expect(open?.attributes['chordless.setlist.songs']).toEqual({ intValue: 4 })
  expect(open?.attributes['chordless.setlist.source']).toEqual({ stringValue: 'library' })
  // (what drawing cost, and how smoothly it ran, are measured: their size is the device's)
  expect(open?.attributes['chordless.setlist.first_paint_ms']).toEqual({
    intValue: expect.any(Number),
  })
  expect(open?.attributes['chordless.setlist.settled_ms']).toEqual({ intValue: expect.any(Number) })
  expect(open?.attributes['chordless.setlist.dom_elements']).toEqual({
    intValue: expect.any(Number),
  })
  expect(leave?.attributes['chordless.perf.frames']).toEqual({ intValue: expect.any(Number) })
  expect(leave?.attributes['chordless.perf.open_long_frames']).toEqual({
    intValue: expect.any(Number),
  })
  // (how many songs were drawn at first, and the frames on each song in turn: the overview, then the song)
  // (a device with no history starts at the widest window, three ahead, and the tuner steps it in when frames run long as songs
  // are drawn: a busy machine makes them, so this holds that the window is the tuner's and that something, and no more than the
  // widest, was drawn, and not which level it had come to)
  const drawn = open?.attributes['chordless.setlist.drawn'] as { intValue: number } | undefined
  expect(drawn?.intValue).toBeGreaterThanOrEqual(1)
  expect(drawn?.intValue).toBeLessThanOrEqual(3)
  expect(open?.attributes['chordless.setlist.window']).toEqual({
    stringValue: expect.stringMatching(/^auto:[012]$/),
  })
  // A view left before its first frame has no entry. Keep the order when both were measured.
  expect(leave?.attributes['chordless.perf.by_song']).toEqual({
    stringValue: expect.stringMatching(/^(?:-1:\d+\/\d+@\d+(?:,1:\d+\/\d+@\d+)?|1:\d+\/\d+@\d+)$/),
  })
  expect(leave?.attributes['chordless.setlist.songs_viewed']).toEqual({ intValue: 1 })
  expect(leave?.attributes['chordless.setlist.song_changes']).toEqual({ intValue: 1 })
  // (the id is on every span of the session, and the open span began it)
  const session = open?.attributes['session.id']
  expect(session).toEqual({ stringValue: expect.any(String) })
  expect(leave?.attributes['session.id']).toEqual(session)
  expect(leave?.attributes['chordless.setlist.id']).toEqual(
    open?.attributes['chordless.setlist.id']
  )
})
