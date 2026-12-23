/**
 * How many tests a runner has going at once on this machine: `CHORDLESS_WORKERS` if it is set (CI's end-to-end jobs), else
 * one for every two processors (one a core, where each runs two threads) and never more than four. A developer's computer
 * has other sessions' runs on it too: at half of 24 processors, two at once overloaded it, and tests that were right failed.
 *
 *   node scripts/test-workers.ts      prints it, for the node tests (justfile)
 *
 * playwright.config.ts and web-test-runner.config.js ask it too. `just test`, which has two runners going, gives each half
 * (scripts/test-all.sh).
 */
import { availableParallelism } from 'node:os'

const MOST = 4

export function testWorkers({
  atLeast = 1,
  asked = process.env.CHORDLESS_WORKERS,
  processors = availableParallelism(),
}: {
  atLeast?: number
  asked?: string | undefined
  processors?: number
} = {}): number {
  const given = Number(asked)
  if (Number.isInteger(given) && given > 0) return given
  return Math.min(MOST, Math.max(atLeast, Math.floor(processors / 2)))
}

if (import.meta.main) console.log(testWorkers())
