/**
 * Where the files are that are kept but never committed: backups, real charts and emails to test on, the export a preview starts from,
 * the log of what the tests catch (docs/DATA_FOLDER.md). One folder for every worktree, so an agent in any of them has the same ones:
 *
 *   1. CHORDLESS_DATA, if it is set;
 *   2. AGENT_VM_DATA, or /data where that is a folder shared into an agent VM (a session does not always get the variable);
 *   3. `data/` at the top of the primary checkout, which git ignores.
 *
 *   node scripts/data-dir.ts        says where it is (`just data-dir`)
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const mounted = (): string => {
  try {
    return readFileSync('/proc/mounts', 'utf8')
  } catch {
    return '' // (not Linux)
  }
}

/** The git directory that every worktree of the clone shares */
export const gitCommonDir = (cwd = process.cwd()): string =>
  execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
  }).trim()

export function dataDir(
  env: Record<string, string | undefined> = process.env,
  mounts = mounted(),
  cwd = process.cwd()
): string {
  const named = env.CHORDLESS_DATA || env.AGENT_VM_DATA
  if (named) return resolve(cwd, named)
  // (virtiofs: a /data of some other kind on a developer's computer is not ours)
  if (/^\S+ \/data virtiofs /m.test(mounts)) return '/data'
  return join(dirname(gitCommonDir(cwd)), 'data')
}

/** A file or folder in it */
export const dataPath = (...parts: string[]): string => join(dataDir(), ...parts)

/** The copy of the server `just backup` makes, which the scripts that work from a backup read */
export const serverBackup = (): string => dataPath('backups', 'server')

/**
 * Where a script writes what it is about to run or send: in its own checkout, not the shared folder, where another agent's run of the
 * same script could replace the SQL between its being written and its being applied
 */
export const workDir = (script: string): string => join('.work', script)

if (import.meta.main) console.log(dataDir())
