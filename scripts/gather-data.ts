/**
 * `just gather-data`: move what is kept but never committed from where it was before the worktrees shared one folder (docs/DATA_FOLDER.md)
 * to that folder: each worktree's `.backups/`, `tests/fixtures/private/`, `export/` and `test-export.zip`, and the log in the git directory.
 * Without `--apply` it only says what it would do. Nothing is written over: a file that is there already with other contents stays where
 * it was, and is listed.
 *
 *   node scripts/gather-data.ts [--apply]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir, gitCommonDir } from './data-dir.ts'
import { gather, gatherLines } from './gather-data-lib.ts'

const apply = process.argv.includes('--apply')
const to = dataDir()
const trees = execFileSync('git', ['worktree', 'list', '--porcelain'], { encoding: 'utf8' })
  .split('\n')
  .filter(line => line.startsWith('worktree '))
  .map(line => line.slice('worktree '.length))

/** When a worktree's last backup was made ('' for none) */
const lastBackup = (tree: string): string => {
  const folder = join(tree, '.backups', 'server')
  if (!existsSync(folder)) return ''
  const runs = readdirSync(folder).filter(name => /^\d{8}T\d{6}Z$/.test(name))
  return runs.sort().at(-1) ?? ''
}
// The newest backup first: where two copies of the bucket differ, the newest manifest has to be about the files that are kept
trees.sort((a, b) => lastBackup(b).localeCompare(lastBackup(a)))

const PLACES = [
  ['.backups', 'backups'],
  ['tests/fixtures/private', 'test-data/private'],
  ['export', 'test-data/export'],
  ['test-export.zip', 'test-data/test-export.zip'],
] as const

let clashes = 0
const say = (from: string, result: { moved: number; same: number; left: string[] }) => {
  if (!result.moved && !result.same && !result.left.length) return
  const verb = apply ? 'moved' : 'to move'
  console.log(`${from}: ${result.moved} ${verb}, ${result.same} there already`)
  for (const path of result.left) console.log(`  left, as another is there: ${path}`)
  clashes += result.left.length
}

console.log(`The data folder: ${to}`)
for (const tree of trees)
  for (const [old, now] of PLACES)
    say(join(tree, old), gather(join(tree, old), join(to, now), apply))
const log = join(gitCommonDir(), 'test-catches.jsonl')
say(log, gatherLines(log, join(to, 'test-catches.jsonl'), apply))

if (clashes)
  console.log(`${clashes} files were left where they are: look at each, and keep the one you want.`)
if (!apply) console.log('Nothing was changed. Run `just gather-data --apply` to do it.')
