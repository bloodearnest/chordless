/**
 * Adds a line to the log of what the tests catch (docs/TESTING.md, "The log of what the tests catch"): one file for the whole
 * repository, in the data folder that all its worktrees share (docs/DATA_FOLDER.md), so that an agent in any of them adds to the same one. It is not committed.
 *
 *   node scripts/test-catch.ts '{"suite": "node", "test": "file › name", "kind": "regression", ...}'
 *   node scripts/test-catch.ts        says where the file is
 *
 * The date, and the branch as `fix`, are filled in if they are not given.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { dataPath } from './data-dir.ts'

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim()

const ALLOWED: Record<string, string[]> = {
  suite: ['node', 'unit', 'e2e'],
  kind: ['regression', 'existing-bug', 'test-bug', 'flaky'],
}

const file = dataPath('test-catches.jsonl')

const refuse = (why: string): never => {
  console.error(`Not logged: ${why} (docs/TESTING.md, "The log of what the tests catch")`)
  process.exit(1)
}

const parse = (text: string): Record<string, unknown> => {
  try {
    const value = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // (said below)
  }
  return refuse('it is not a JSON object')
}

const given = process.argv[2]
if (!given) {
  console.log(file)
} else {
  const entry: Record<string, unknown> = {
    date: new Date().toISOString().slice(0, 10),
    ...parse(given),
  }
  entry.fix ??= git('branch', '--show-current') || 'none'
  for (const [name, values] of Object.entries(ALLOWED))
    if (!values.includes(String(entry[name]))) refuse(`"${name}" is one of ${values.join(', ')}`)
  for (const name of ['test', 'summary'])
    if (typeof entry[name] !== 'string' || !entry[name]) refuse(`"${name}" is missing`)
  const caught = entry.kind === 'regression' || entry.kind === 'existing-bug'
  if (caught && !['new-test', 'existing-test'].includes(String(entry.caught_by)))
    refuse('"caught_by" is one of new-test, existing-test')
  // (one append, so that two agents at once each keep their line)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  appendFileSync(file, `${JSON.stringify(entry)}\n`)
  console.log(`Logged in ${file}`)
}
