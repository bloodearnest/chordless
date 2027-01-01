/**
 * The gzip size of all the JavaScript in the build in dist/, the lazy chunks too, and a failure if it is over the limit
 * (docs/CI.md, "Performance budgets"). The smoke test runs it on the build it has just made (scripts/ci/smoke-local.sh).
 *
 *   node scripts/bundle-size.ts
 */
import { appendFileSync, globSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

/** Review what grew before raising it */
const LIMIT_KIB = 2775

const files = globSync('dist/client/assets/**/*.js')
if (!files.length) throw new Error('No built JavaScript found')
const kib = files.reduce((sum, file) => sum + gzipSync(readFileSync(file)).length, 0) / 1024
const over = kib > LIMIT_KIB
const line = `All JS assets: ${kib.toFixed(0)} KiB gzipped, ${over ? 'over' : 'within'} the limit of ${LIMIT_KIB}`
console.log(over && process.env.GITHUB_ACTIONS ? `::error::${line}` : line)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)
if (over) process.exitCode = 1
