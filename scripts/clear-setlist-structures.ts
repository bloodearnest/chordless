/**
 * Take the structures out of the songs of a church's setlists (docs/RECONCILE.md, "Structures"). From #680 until structures became a
 * leader's choice, a song added to a setlist was given a copy of its default structure, and some setlists were given one by a
 * backfill: nobody chose those. A song with no structure in a setlist is unstructured, as a leader who has not chosen one expects. A
 * one-off, run by hand.
 *
 *   node scripts/clear-setlist-structures.ts --library <id> [--backup <folder>] [--apply]
 *
 * It reads the newest run of a backup (`just backup`): the setlists of the teams of the library's church. Without `--apply` it changes
 * nothing: it prints what it would take out and writes the SQL it would run to `.work/clear-setlist-structures/clear-setlist-structures.sql`. With
 * `--apply` it runs that SQL on the remote database (`wrangler d1 execute --remote`). Each update names the version of the setlist it
 * was worked out from, so a setlist changed since the backup is left as it is (run a backup and this again for it); each takes the
 * setlist's version up, so every device takes it at its next sync.
 *
 * It prints dates and names of setlists, and counts, only.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { serverBackup, workDir } from './data-dir.ts'

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const library = option('--library')
const backup = option('--backup') ?? serverBackup()
const apply = args.includes('--apply')
if (!library) {
  console.error(
    'usage: node scripts/clear-setlist-structures.ts --library <id> [--backup <folder>] [--apply]'
  )
  process.exit(2)
}

const run = readdirSync(backup)
  .filter(name => existsSync(join(backup, name, 'database.sql')))
  .sort()
  .at(-1)
if (!run) {
  console.error(`no backup run with a database.sql in ${backup}: run \`just backup\``)
  process.exit(2)
}

// (the export creates and fills its tables in its own order: keys are not checked)
const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
db.exec(readFileSync(join(backup, run, 'database.sql'), 'utf8'))

const setlists = db
  .prepare(
    `SELECT s.setlist_id, s.date, s.name, s.songs, s.version FROM setlists s JOIN teams t ON t.space_id = s.space_id
     JOIN libraries l ON l.church_id = t.church_id WHERE l.library_id = ? ORDER BY s.date`
  )
  .all(library) as {
  setlist_id: string
  date: string
  name: string
  songs: string
  version: number
}[]

interface Entry {
  extra?: Record<string, unknown>
}

const sql = (text: string) => `'${text.replaceAll("'", "''")}'`
const now = new Date().toISOString()
const statements: string[] = []
let taken = 0

console.log(
  `Library ${library}, backup run ${run}: ${setlists.length} setlists of its church's teams`
)
for (const setlist of setlists) {
  let here = 0
  const entries = (JSON.parse(setlist.songs) as Entry[]).map(entry => {
    if (!entry.extra || !('structure' in entry.extra)) return entry
    here++
    const { structure: _structure, ...extra } = entry.extra
    return { ...entry, extra }
  })
  if (!here) continue
  taken += here
  console.log(`  ${setlist.date} ${setlist.name || '(no name)'}: ${here}`)
  statements.push(
    `UPDATE setlists SET songs = ${sql(JSON.stringify(entries))}, version = version + 1, modified_at = ${sql(now)} WHERE setlist_id = ${sql(setlist.setlist_id)} AND version = ${setlist.version};`
  )
}
console.log(`Structures to take out: ${taken}, in ${statements.length} setlists`)

const out = workDir('clear-setlist-structures')
mkdirSync(out, { recursive: true, mode: 0o700 })
const file = join(out, 'clear-setlist-structures.sql')
writeFileSync(file, `${statements.join('\n')}\n`)
console.log(`\n${statements.length} setlist updates written to ${file}`)
if (!apply) {
  console.log('A dry run: nothing changed. Run again with --apply to write them.')
  process.exit(0)
}
if (!statements.length) process.exit(0)
console.log('Applying to the remote database…')
execFileSync(
  'npx',
  ['wrangler', 'd1', 'execute', 'chordless-teams', '--remote', '--file', file, '--yes'],
  { stdio: 'inherit' }
)
console.log(
  'Applied. Run `just backup` and this again (a dry run) to see which, if any, a change since left out.'
)
