// A Web Test Runner reporter that writes how long each file's tests took to .stats/unit-files.json, which
// web-test-runner.config.js reads to start the slowest first. The config adds it when FILE_TIMES=1 (a full
// run: `just test-unit` with no files).
import { mkdirSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'

/** How long a file's tests took, in ms (not counting the page loading) */
const duration = suite =>
  (suite?.tests ?? []).reduce((total, test) => total + (test.duration ?? 0), 0) +
  (suite?.suites ?? []).reduce((total, child) => total + duration(child), 0)

export function fileTimesReporter(file = '.stats/unit-files.json') {
  return {
    onTestRunFinished({ sessions }) {
      mkdirSync('.stats', { recursive: true })
      const times = Object.fromEntries(
        sessions.map(session => [
          relative(process.cwd(), session.testFile),
          Math.round(duration(session.testResults)),
        ])
      )
      writeFileSync(file, JSON.stringify(times, null, 1))
    },
  }
}
