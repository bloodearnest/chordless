// Check the public, signed-out home page as Cloudflare serves it.
import { execFile } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { chromium } from '@playwright/test'
import type { Result } from 'lighthouse'
import { lighthouseBudget } from './lighthouse-budget.ts'
import { type LighthouseSample, lighthouseTrace } from './lighthouse-trace.ts'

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
const samples: LighthouseSample[] = []
const traceMedians: Record<string, number> = {}
let warning = false
for (let run = 1; run <= 3; run++) {
  console.log(`Measuring https://chordless.app/ (run ${run} of 3)`)
  const start = Date.now()
  reports.push(await lighthouseRun('https://chordless.app/', run))
  samples.push({ start, end: Date.now(), metrics: {} })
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
const budgets: Record<string, { name: string; direction: 'min' | 'max'; limit: number }> =
  JSON.parse(readFileSync('infra/honeycomb-alerts/lighthouse.json', 'utf8'))
const audit = (id: string) => reports.map(report => report.audits[id].numericValue)
const measurements: Record<string, (number | undefined)[]> = {
  score: reports.map(r => (r.categories.performance.score ?? NaN) * 100),
  lcp_ms: audit('largest-contentful-paint'),
  tbt_ms: audit('total-blocking-time'),
  cls: audit('cumulative-layout-shift'),
}

for (const [key, { name, direction, limit }] of Object.entries(budgets)) {
  const prior = previous[name]
  const { values, median, missed } = lighthouseBudget(measurements[key], direction, limit)
  medians[name] = median
  traceMedians[key] = median
  warning ||= missed
  values.forEach((value, i) => {
    samples[i].metrics[key] = value
  })
  const format = (n: number) => Number(n.toFixed(3))
  rows.push(
    `| ${name} | ${values.map(format).join(', ')} | ${format(median)} | ${Number.isFinite(prior) ? format(prior) : '—'} | ${direction} ${limit} | ${missed ? 'warn' : 'pass'} |`
  )
}

const summary = `${rows.join('\n')}\n`
console.log(summary)
writeFileSync(`${directory}/medians.json`, JSON.stringify(medians, null, 2))
writeFileSync(`${directory}/summary.md`, summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)

const outcome = warning ? 'warn' : 'pass'
const trace = lighthouseTrace(samples, traceMedians, outcome, process.env)
writeFileSync(`${directory}/trace.json`, JSON.stringify(trace))
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'measured=true\n')
