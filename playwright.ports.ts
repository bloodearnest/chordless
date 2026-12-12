/**
 * The ports of the servers a Playwright run starts (the development server, and the production build's preview), chosen at random
 * for each run: a fixed port was one that two runs on one machine (two worktrees, a session of an agent and one of a person) both
 * used, and the second run then took the first's server for its own and tested the other's code, with nothing to say so.
 *
 * Chosen once, in the process that loads the config, and put in the environment: the workers, and the servers, load the config
 * again, or inherit that environment, and must find the same ports (`scripts/test-all.sh` chooses its own, for the servers it
 * starts first, and says so in the same variables).
 */
import { execFileSync } from 'node:child_process'

/** A port nothing is on, from the operating system (a config cannot wait for an answer: `scripts/free-port.ts` is run for it) */
const free = (): number =>
  Number(execFileSync(process.execPath, ['scripts/free-port.ts'], { encoding: 'utf8' }).trim())

/** The port the environment names, or a free one, which it is then named by */
function port(variable: string, not?: number): number {
  const named = process.env[variable]
  if (named) return Number(named)
  let chosen = free()
  // (the system may give the same port twice, as the first is no longer bound)
  while (chosen === not) chosen = free()
  process.env[variable] = String(chosen)
  return chosen
}

export const DEV_PORT = port('CHORDLESS_E2E_PORT')
export const BUILT_PORT = port('CHORDLESS_E2E_BUILT_PORT', DEV_PORT)
