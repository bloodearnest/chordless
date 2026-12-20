// Check the public, signed-out home page as Cloudflare serves it.
import { execFile } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { chromium } from '@playwright/test'
import type { Result } from 'lighthouse'
import { lighthouseBudget } from './lighthouse-budget.ts'

const directory = '.stats/lighthouse'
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

const reports: Result[] = []
for (let run = 1; run <= 3; run++) {
  console.log(`Measuring https://chordless.app/ (run ${run} of 3)`)
  reports.push(await lighthouseRun('https://chordless.app/', run))
}

const previous: Record<string, number> = process.env.PREVIOUS_LIGHTHOUSE
  ? JSON.parse(readFileSync(process.env.PREVIOUS_LIGHTHOUSE, 'utf8'))
  : {}
const medians: Record<string, number> = {}
const rows = [
  '## Mobile Lighthouse · https://chordless.app/',
  '| Metric | Samples | Median | Previous scheduled median | Budget | Result |',
  '| --- | --- | ---: | ---: | ---: | --- |',
]
function measure(
  name: string,
  samples: (number | undefined)[],
  direction: 'min' | 'max',
  limit: number,
  alert = limit
) {
  const prior = previous[name]
  const { values, median, result } = lighthouseBudget(samples, prior, direction, limit, alert)
  medians[name] = median
  if (result === 'fail') process.exitCode = 1
  if (result !== 'pass' && process.env.GITHUB_ACTIONS) {
    const failure = result === 'fail'
    console.log(
      `::${failure ? 'error' : 'warning'}::${name} median ${median.toFixed(3)} missed ${direction} ${failure ? alert : limit}${failure ? ' on consecutive scheduled runs' : ''}`
    )
  }
  const format = (n: number) => Number(n.toFixed(3))
  rows.push(
    `| ${name} | ${values.map(format).join(', ')} | ${format(median)} | ${Number.isFinite(prior) ? format(prior) : '—'} | ${direction} ${limit} | ${result} |`
  )
}

const audit = (id: string) => reports.map(report => report.audits[id].numericValue)
measure(
  'Mobile performance / 100',
  reports.map(r => (r.categories.performance.score ?? NaN) * 100),
  'min',
  80
)
measure('Largest contentful paint (ms)', audit('largest-contentful-paint'), 'max', 2500, 4000)
measure('Total blocking time (ms)', audit('total-blocking-time'), 'max', 200)
measure('Cumulative layout shift', audit('cumulative-layout-shift'), 'max', 0.1)

const summary = `${rows.join('\n')}\n`
console.log(summary)
writeFileSync(`${directory}/medians.json`, JSON.stringify(medians, null, 2))
writeFileSync(`${directory}/summary.md`, summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
