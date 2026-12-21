// Drive the production build in a new profile per size, with no account or external data.
import { readFileSync, writeFileSync } from 'node:fs'
import type { Browser, CDPSession, Page } from '@playwright/test'
import type { AppSpeedTest } from '../src/components/app-speed-test.ts'

type MeasuredWindow = typeof window & { webVitals: typeof import('web-vitals'); inp?: number }

// Only the setup document sees this fixture. Give each copy a different title so the
// sample importer creates a separate song, even when two charts have the same music.
async function sampleSetlist(page: Page, size: number) {
  await page.goto('/')
  await page.waitForFunction(
    () =>
      navigator.serviceWorker.controller?.state === 'activated' &&
      !sessionStorage.getItem('sw-first-load') &&
      window.chordlessBooted
  )
  await page.context().setOffline(true)
  await page.evaluate(async count => {
    const root = '/samples/'
    const index = await (await fetch(`${root}index.json`)).json()
    const charts = await Promise.all(
      index.songs.map(async (file: string) => (await fetch(root + file)).text())
    )
    const songs = Array.from({ length: count }, (_, i) => `${i}.chordpro`)
    const original = window.fetch
    window.fetch = async (input, init) => {
      if (input === `${root}index.json`) return Response.json({ ...index, songs })
      const i = songs.findIndex(file => root + file === input)
      if (i < 0) return original(input, init)
      return new Response(charts[i % charts.length].replace('{title: ', `{title: Song ${i + 1} `))
    }
  }, size)
  await page.locator('#welcome-samples button').click()
  await page
    .locator('setlist-overview song-card')
    .nth(size - 1)
    .waitFor({ state: 'attached' })
  return page.url()
}

async function speedTest(page: Page, size: number) {
  await page.goto('/speed-test')
  await page.locator('app-speed-test').evaluate(element => {
    Object.assign(element, { passes: 1, maxScrollMs: 300 })
  })
  await page.locator('#speed-test-setlists button').click()
  await page.locator('#speed-test-report, #speed-test-failed').waitFor({ timeout: 90000 })
  const finished = await page
    .locator('app-speed-test')
    .evaluate(element => (element as AppSpeedTest)._finished)
  const outcome = finished?.outcome
  if (!outcome || outcome.hidden || outcome.stopped || outcome.results.length !== size) {
    throw new Error(finished?.failure ?? 'Incomplete sample setlist speed test')
  }
  const draws = outcome.results
    .map(song => {
      if (!song.charted || song.drawMs === null) throw new Error('Sample chart did not paint')
      return song.drawMs
    })
    .sort((a, b) => a - b)
  const frames = outcome.results.flatMap(song => [song.move, song.scroll])
  const total = frames.reduce((sum, sample) => sum + sample.frames, 0)
  const longFrames = (100 * frames.reduce((sum, sample) => sum + sample.long, 0)) / total
  return {
    outcome,
    slowestSong: Math.max(...draws),
    medianSong: (draws[Math.floor((size - 1) / 2)] + draws[Math.floor(size / 2)]) / 2,
    p95: draws[Math.ceil(size * 0.95) - 1],
    longFrames,
  }
}

// The speed test changes routes programmatically. INP needs real input on one document.
async function play(page: Page, cdp: CDPSession, size: number) {
  const vitals = new URL('./web-vitals.iife.js', import.meta.resolve('web-vitals'))
  await page.evaluate(`${readFileSync(vitals, 'utf8')}\nwindow.webVitals = webVitals; void 0`)
  await page.evaluate(() => {
    const measured = window as MeasuredWindow
    measured.webVitals.onINP(
      metric => {
        measured.inp = metric.value
      },
      { reportAllChanges: true, durationThreshold: 16 }
    )
  })
  const heapMiB: number[] = []
  for (let pass = 0; pass < 5; pass++) {
    const forward = pass % 2 === 0
    for (let step = pass ? 1 : 0; step < size; step++) {
      const index = forward ? step : size - 1 - step
      await page.keyboard.press(forward ? 'ArrowRight' : 'ArrowLeft')
      await page.waitForURL(`**/song/${index}`, { timeout: 10000 })
      await page.waitForFunction(
        i => {
          const song = document.getElementById(`song-${i}`)
          return (
            song?.querySelector('song-display') &&
            song.parentElement &&
            Math.abs(song.parentElement.scrollLeft - song.offsetLeft) <= 2
          )
        },
        index,
        { timeout: 10000 }
      )
    }
    // Let the final key's paint finish before forcing collection between passes.
    await page.evaluate(
      () =>
        new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    )
    await cdp.send('HeapProfiler.collectGarbage')
    heapMiB.push((await cdp.send('Runtime.getHeapUsage')).usedSize / 1024 ** 2)
  }
  await page.waitForFunction(() => (window as MeasuredWindow).inp !== undefined)
  const inp = await page.evaluate(() => (window as MeasuredWindow).inp)
  return { inp, heapMiB, growth: heapMiB[4] - heapMiB[0] }
}

// Timestamp in Chromium. Playwright may notice a change several hundred ms later.
// The next frame after the target state is visible gives the browser a chance to paint.
function watchNavigation(setlist: string) {
  const watch = (selector: string, start: number) => {
    function frame() {
      if (document.querySelector(selector)?.getClientRects().length) {
        requestAnimationFrame(() => performance.measure('visible', { start }))
      } else requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
  const card = 'setlist-overview song-card'
  if (location.href === setlist) watch(card, 0)
  if (location.pathname === '/songs') watch('library-view', 0)
  if (location.pathname === '/') {
    document.addEventListener('click', () => watch(card, performance.now()), {
      capture: true,
      once: true,
    })
  }
}

async function duration(page: Page, name: string) {
  await page.waitForFunction(
    metric => performance.getEntriesByName(metric, 'measure').length > 0,
    name
  )
  return page.evaluate(metric => performance.getEntriesByName(metric, 'measure')[0].duration, name)
}

// A second tab writes the key change. The open page follows the same path it uses
// for a sync write. Start timing at the notification, excluding the other tab's UI.
async function edits(page: Page, setlist: string) {
  await page.goto(setlist)
  const first = page.locator('setlist-overview song-card').first()
  await first.waitFor()
  await page.keyboard.press('ArrowRight')
  await page.waitForURL('**/song/0')
  const verse = page.locator('#song-0 song-section[data-label="Verse 1"]')
  const chord = verse.locator('chord-display').first()
  await chord.filter({ hasText: /^D$/ }).waitFor()
  const editor = await page.context().newPage()
  const editMode = (p: Page) =>
    p.locator('#app-header').getByRole('button', { name: 'Toggle edit mode' }).click()
  await page.evaluate(() => {
    const verseRoot = () =>
      document
        .querySelector('#song-0 song-display')
        ?.shadowRoot?.querySelector('song-section[data-label="Verse 1"]')?.shadowRoot
    const afterChange = (name: string, ready: () => boolean) => {
      const start = performance.now()
      function frame() {
        if (ready()) requestAnimationFrame(() => performance.measure(name, { start }))
        else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }
    window.addEventListener('data:change', ({ change }) => {
      if (change.remote && change.kind === 'setlist') {
        afterChange(
          'transpose',
          () => verseRoot()?.querySelector('chord-display')?.textContent?.trim() === 'A'
        )
      }
    })
    document.addEventListener(
      'click',
      event => {
        const root = verseRoot()
        if (!root) return
        const clicked = (selector: string) =>
          event.composedPath().some(node => node instanceof Element && node.matches(selector))
        if (clicked('[data-action="show-lyrics"]')) {
          afterChange('lyrics', () => !root.querySelector('chord-display')?.getClientRects().length)
        } else if (clicked('summary.section-label')) {
          const details = root.querySelector('details')
          const content = root.querySelector('.section-content')
          if (!details?.open || !content) return
          const height = content.getBoundingClientRect().height
          afterChange('shrink', () => content.getBoundingClientRect().height < height)
          afterChange('collapse', () => !details.open)
        }
      },
      true
    )
  })
  let transpose: number
  try {
    await editor.goto(setlist)
    const card = editor.locator('setlist-overview song-card').first()
    await card.waitFor()
    await editMode(editor)
    const selector = card.locator('key-selector')
    await selector.getByRole('button', { name: /^Key/ }).click()
    await selector.getByRole('option', { name: /^A\s/ }).click()
    await chord.filter({ hasText: /^A$/ }).waitFor()
    transpose = await duration(page, 'transpose')
  } finally {
    await editor.close()
  }
  await verse.locator('summary.section-label').click()
  await verse.locator('details:not([open])').waitFor()
  const shrink = await duration(page, 'shrink')
  const collapse = await duration(page, 'collapse')
  await verse.locator('summary.section-label').click()
  await chord.waitFor()
  await editMode(page)
  await verse.locator('[data-action="show-lyrics"]').click()
  await chord.waitFor({ state: 'hidden' })
  const lyrics = await duration(page, 'lyrics')
  return { transpose, shrink, collapse, lyrics }
}

export async function offlinePerformance(
  browser: Browser,
  url: string,
  size: number,
  directory: string
) {
  const context = await browser.newContext({ baseURL: url, viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    await page.addInitScript(() => localStorage.setItem('setup-done', '1'))
    const setlist = await sampleSetlist(page, size)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.addInitScript(watchNavigation, setlist)
    const reload: number[] = []
    const overview: number[] = []
    for (let i = 0; i < 3; i++) {
      await page.goto(setlist, { waitUntil: 'domcontentloaded' })
      reload.push(await duration(page, 'visible'))
      await page.goto('/')
      await page.locator('a.setlist-button').first().click()
      overview.push(await duration(page, 'visible'))
    }
    const interactions = await play(page, cdp, size)
    writeFileSync(`${directory}/play-${size}.json`, JSON.stringify(interactions, null, 2))
    const runs: (Awaited<ReturnType<typeof speedTest>> & { library: number })[] = []
    for (let i = 0; i < 3; i++) {
      await page.goto('/songs', { waitUntil: 'domcontentloaded' })
      const library = await duration(page, 'visible')
      const timing = await speedTest(page, size)
      runs.push({ library, ...timing })
      writeFileSync(
        `${directory}/setlist-${size}-${i + 1}.json`,
        JSON.stringify(timing.outcome, null, 2)
      )
    }
    console.log(`Testing live edits with ${size} songs`)
    const changes = await edits(page, setlist)
    writeFileSync(
      `${directory}/timings-${size}.json`,
      JSON.stringify({ reload, overview, changes }, null, 2)
    )
    return { runs, reload, overview, interactions, changes }
  } finally {
    await context.close()
  }
}
