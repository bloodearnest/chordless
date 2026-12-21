// Production build, fresh Chromium profiles, no account or user data.

import { appendFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { offlinePerformance } from './setlist-performance.ts'

const directory = '.stats/performance'
mkdirSync(directory, { recursive: true })

function javascriptKiB() {
  const files = globSync('dist/client/assets/**/*.js')
  if (!files.length) throw new Error('No built JavaScript found')
  return files.reduce((sum, file) => sum + gzipSync(readFileSync(file)).length, 0) / 1024
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
try {
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('No local preview URL')

  const rows = [
    '## Offline performance and bundle size',
    '| Metric | Samples | Median | Budget | Result |',
    '| --- | --- | ---: | ---: | --- |',
  ]
  function check(
    name: string,
    samples: (number | undefined)[],
    limit: number,
    mode: 'warn' | 'fail'
  ) {
    const values = samples.map(value => {
      if (value === undefined || !Number.isFinite(value)) throw new Error(`Missing ${name}`)
      return value
    })
    const median = values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
    const missed = median > limit
    if (missed && process.env.GITHUB_ACTIONS) {
      const level = mode === 'warn' ? 'warning' : 'error'
      console.log(`::${level}::${name} median ${median.toFixed(3)} missed max ${limit}`)
    }
    if (missed && mode === 'fail') process.exitCode = 1
    const format = (n: number) => Number(n.toFixed(3))
    rows.push(
      `| ${name} | ${values.map(format).join(', ')} | ${format(median)} | max ${limit} | ${missed ? mode : 'pass'} |`
    )
  }

  const browser = await chromium.launch()
  try {
    for (const size of [8, 20]) {
      console.log(`Offline performance with ${size} songs`)
      const { runs, reload, overview, interactions, changes } = await offlinePerformance(
        browser,
        url,
        size,
        directory
      )
      const budget = (metric: string, values: (number | undefined)[], limit: number) =>
        check(`${size} songs · ${metric}`, values, limit, 'warn')
      budget('Open setlist from Home (ms)', overview, 500)
      budget('Reload setlist (ms)', reload, 500)
      budget(
        'Library visible (ms)',
        runs.map(r => r.library),
        500
      )
      budget(
        'Median song change (ms)',
        runs.map(r => r.medianSong),
        500
      )
      budget(
        'p95 song change (ms)',
        runs.map(r => r.p95),
        500
      )
      budget(
        'Slowest song change (ms)',
        runs.map(r => r.slowestSong),
        500
      )
      budget(
        'Long frames (%)',
        runs.map(r => r.longFrames),
        5
      )
      budget('Key update from another tab (ms)', [changes.transpose], 500)
      budget('Section starts closing (ms)', [changes.shrink], 200)
      budget('Section closed (ms)', [changes.collapse], 500)
      budget('Hide chords (ms)', [changes.lyrics], 200)
      budget('INP (ms)', [interactions.inp], 200)
      budget('Retained heap growth (MiB)', [interactions.growth], 5)
    }
  } finally {
    await browser.close()
  }
  check('All JS assets (gzip KiB)', [javascriptKiB()], 2775, 'fail')

  const summary = `${rows.join('\n')}\n`
  console.log(summary)
  writeFileSync(`${directory}/summary.md`, summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
} finally {
  await server.close()
}
