import { execFileSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import { esbuildPlugin } from '@web/dev-server-esbuild'
import { defaultReporter } from '@web/test-runner'
import { playwrightLauncher } from '@web/test-runner-playwright'
import { testWorkers } from './scripts/test-workers.ts'
import { d1Plugin } from './scripts/wtr-d1-plugin.js'
import { fileTimesReporter } from './scripts/wtr-file-times-reporter.js'

// What Vite gives the page from .env.development (npm run dev), which the unit tests run with too
const devEnv = Object.fromEntries(
  readFileSync('.env.development', 'utf8')
    .split('\n')
    .filter(line => /^VITE_\w+=/.test(line))
    .map(line => line.split(/=(.*)/s).slice(0, 2))
)

// Every test file except the node ones (*.node.test.js, run by just test-node), the slowest first
// (by the last full run, .stats/unit-files.json): files start in this order, and a slow one that
// started last would hold up the end of the run on its own
const lastTimes = (() => {
  try {
    return JSON.parse(readFileSync('.stats/unit-files.json', 'utf8'))
  } catch {
    return {}
  }
})()
const testFiles = globSync('tests/*.test.{js,ts}')
  .filter(file => !/\.node\.test\./.test(file))
  .sort((a, b) => (lastTimes[b] ?? 0) - (lastTimes[a] ?? 0) || a.localeCompare(b))

export default {
  files: testFiles,
  // Pages at a time
  concurrency: testWorkers(),
  // (as a browser resolves: OpenTelemetry's packages have a node and a browser build of some files)
  nodeResolve: { browser: true, exportConditions: ['browser'] },
  // Types are erased, nothing else: the browser gets the same code it would from Vite
  plugins: [
    // A SQLite for the tests of the Worker's D1 code, which a page cannot run itself
    d1Plugin(),
    // Node's own modules, which the Worker's code (loaded by some of these tests) imports
    {
      name: 'node-builtins',
      resolveImport: ({ source }) =>
        source === 'async_hooks' || source === 'events'
          ? '/tests/shims/node-builtins.js'
          : undefined,
    },
    esbuildPlugin({
      ts: true,
      target: 'auto',
      define: {
        'import.meta.env': JSON.stringify(devEnv),
        __MODEL_SEED__: JSON.stringify(process.env.CHORDLESS_FUZZ_SEED ?? null),
      },
    }),
  ],
  // Used by just coverage (--coverage): the app's own code, not its dependencies
  coverageConfig: {
    include: ['src/**/*.{js,ts}'],
    exclude: ['node_modules/**'],
    reportDir: 'coverage',
    // lcov is read by scripts/coverage.ts
    reporters: ['html', 'text-summary', 'lcov'],
  },
  // A full run (FILE_TIMES=1) also writes how long each file took, for the order of the next one
  ...(process.env.FILE_TIMES && { reporters: [defaultReporter(), fileTimesReporter()] }),
  browsers: [
    playwrightLauncher({
      product: 'chromium',
    }),
  ],
  hostname: '127.0.0.1',
  // (a free one, as another worktree's run may be serving its own; CHORDLESS_WTR_PORT for one that is known)
  port: Number(process.env.CHORDLESS_WTR_PORT || execFileSync('node', ['scripts/free-port.ts'])),
  // (for all the tests of a file together: two minutes, its default, is what some of them may take alone, and a busy machine went over it.
  // A test that hangs still fails at a limit of its own)
  testsFinishTimeout: 300_000,
  testFramework: {
    config: {
      ui: 'bdd',
    },
  },
}
