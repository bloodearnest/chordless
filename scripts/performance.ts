// Production build, fresh Chromium profiles, no account or user data.

import { execFile } from 'node:child_process'
import { appendFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { chromium } from '@playwright/test'
import type { Result } from 'lighthouse'
import { preview } from 'vite'
import type { AppSpeedTest } from '../src/components/app-speed-test.ts'

const directory = '.stats/performance'
mkdirSync(directory, { recursive: true })

async function lighthouseRun(url: string, run: number): Promise<Result> {
  const path = `${directory}/home-${run}`
  await promisify(execFile)(
    process.execPath,
    [
      'node_modules/lighthouse/cli/index.js',
      url,
      '--only-categories=performance',
      '--chrome-flags=--headless --no-sandbox',
      '--quiet',
      '--output=json',
      '--output=html',
      `--output-path=${path}`,
    ],
    { env: { ...process.env, CHROME_PATH: chromium.executablePath() } }
  )
  const report: Result = JSON.parse(readFileSync(`${path}.report.json`, 'utf8'))
  if (report.runtimeError) throw new Error(report.runtimeError.message)
  return report
}

async function offlinePerformance(url: string) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ baseURL: url, viewport: { width: 390, height: 844 } })
    await page.addInitScript(() => localStorage.setItem('setup-done', '1'))
    await page.goto('/')
    await page.locator('home-view').waitFor()
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
    await page.context().setOffline(true)
    await page.locator('#welcome-samples button').click()
    await page.locator('setlist-overview song-card').nth(3).waitFor({ state: 'attached' })
    const setlist = page.url()
    const library: number[] = []
    const overview: number[] = []
    const slowestSong: number[] = []
    const longFrames: number[] = []
    for (let i = 0; i < 3; i++) {
      await page.goto('/songs', { waitUntil: 'domcontentloaded' })
      await page.locator('library-view').waitFor()
      library.push(await page.evaluate(() => performance.now()))

      await page.goto(setlist, { waitUntil: 'domcontentloaded' })
      await page.locator('setlist-overview song-card').first().waitFor()
      overview.push(await page.evaluate(() => performance.now()))

      await page.goto('/speed-test')
      await page.locator('app-speed-test').evaluate(element => {
        Object.assign(element, { passes: 1, maxScrollMs: 300 })
      })
      await page.locator('#speed-test-setlists button').click()
      await page.locator('#speed-test-report, #speed-test-failed').waitFor()
      const finished = await page
        .locator('app-speed-test')
        .evaluate(element => (element as AppSpeedTest)._finished)
      const outcome = finished?.outcome
      if (!outcome || outcome.hidden || outcome.stopped || outcome.results.length !== 4) {
        throw new Error(finished?.failure ?? 'Incomplete sample setlist speed test')
      }
      slowestSong.push(
        Math.max(
          ...outcome.results.map(song => {
            if (!song.charted || song.drawMs === null) throw new Error('Sample chart did not paint')
            return song.drawMs
          })
        )
      )
      const frames = outcome.results.flatMap(song => [song.move, song.scroll])
      const total = frames.reduce((sum, sample) => sum + sample.frames, 0)
      longFrames.push((100 * frames.reduce((sum, sample) => sum + sample.long, 0)) / total)
      writeFileSync(`${directory}/setlist-${i + 1}.json`, JSON.stringify(outcome, null, 2))
    }
    return { library, overview, slowestSong, longFrames }
  } finally {
    await browser.close()
  }
}

function javascriptKiB() {
  const files = globSync('dist/client/assets/**/*.js')
  if (!files.length) throw new Error('No built JavaScript found')
  return files.reduce((sum, file) => sum + gzipSync(readFileSync(file)).length, 0) / 1024
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
try {
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('No local preview URL')
  const offline = await offlinePerformance(url)
  const reports: Result[] = []
  for (let run = 1; run <= 3; run++) reports.push(await lighthouseRun(url, run))
  const audit = (id: string) => reports.map(report => report.audits[id].numericValue)
  const rows = [
    '## Production performance',
    '| Metric | Samples | Median | Budget | Result |',
    '| --- | --- | ---: | ---: | --- |',
  ]
  function check(
    name: string,
    samples: (number | undefined)[],
    direction: 'min' | 'max',
    limit: number,
    mode: 'warn' | 'fail'
  ) {
    const values = samples.map(value => {
      if (value === undefined || !Number.isFinite(value)) throw new Error(`Missing ${name}`)
      return value
    })
    const median = values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
    const missed = direction === 'min' ? median < limit : median > limit
    if (missed && process.env.GITHUB_ACTIONS) {
      const level = mode === 'warn' ? 'warning' : 'error'
      console.log(`::${level}::${name} median ${median.toFixed(3)} missed ${direction} ${limit}`)
    }
    if (missed && mode === 'fail') process.exitCode = 1
    const format = (n: number) => Number(n.toFixed(3))
    rows.push(
      `| ${name} | ${values.map(format).join(', ')} | ${format(median)} | ${direction} ${limit} | ${missed ? mode : 'pass'} |`
    )
  }

  check('Offline setlist visible (ms)', offline.overview, 'max', 500, 'warn')
  check('Slowest song change (ms)', offline.slowestSong, 'max', 500, 'warn')
  check('Long frames during moves and scrolling (%)', offline.longFrames, 'max', 5, 'warn')
  check('Offline library visible (ms)', offline.library, 'max', 500, 'warn')
  check(
    'Mobile performance / 100',
    reports.map(r => (r.categories.performance.score ?? NaN) * 100),
    'min',
    80,
    'warn'
  )
  check('Largest contentful paint (ms)', audit('largest-contentful-paint'), 'max', 2500, 'warn')
  check('Total blocking time (ms)', audit('total-blocking-time'), 'max', 200, 'warn')
  check('Cumulative layout shift', audit('cumulative-layout-shift'), 'max', 0.1, 'warn')
  check('All JS assets (gzip KiB)', [javascriptKiB()], 'max', 2775, 'fail')

  const summary = `${rows.join('\n')}\n`
  console.log(summary)
  writeFileSync(`${directory}/summary.md`, summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
} finally {
  await server.close()
}
