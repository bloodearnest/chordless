/**
 * Give the songs in setlists that have no tempo of their own the library's (docs/DATA_MODEL.md, "Setlist"), so that changing a song's
 * tempo in the library changes no setlist there is. The app copies it when a song goes in a setlist; these went in before it always did.
 * A one-off, run by hand. It is not a migration as the tempo is in the song's chart in R2, and no column of the Cloudflare D1 database
 * holds it (the keys were: migrations/0040_setlist_keys.sql).
 *
 *   node scripts/fill-setlist-tempos.ts [--backup <folder>] [--apply]
 *
 * It reads the newest run of a backup (`just backup`): every setlist, and the charts of the songs in them from the copy of the bucket.
 * Without `--apply` it changes nothing: it prints what it would fill and writes the SQL it would run to
 * `.work/fill-setlist-tempos/fill-setlist-tempos.sql`. With `--apply` it runs that SQL on the remote database (`wrangler d1 execute --remote`). Each
 * update names the version of the setlist it was worked out from, so a setlist changed since the backup is left as it is (run a backup
 * and this again for it); each takes the setlist's version up, so every device takes it at its next sync.
 *
 * It prints counts only.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { mirrorPath } from './backup-lib.ts'
import { serverBackup, workDir } from './data-dir.ts'
import { fillTempos, type StoredSetlist, tempoOfChart } from './setlist-tempos.ts'

const args = process.argv.slice(2)
const at = args.indexOf('--backup')
const backup = (at >= 0 && args[at + 1]) || serverBackup()
const apply = args.includes('--apply')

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
    `SELECT s.setlist_id, s.date, s.songs, s.version, l.library_id FROM setlists s
     LEFT JOIN teams t ON t.space_id = s.space_id
     JOIN libraries l ON l.account_id = s.account_id OR l.church_id = t.church_id ORDER BY s.date`
  )
  .all() as unknown as StoredSetlist[]

const bundleOf = db.prepare(
  'SELECT bundle_ref FROM library_songs WHERE library_id = ? AND song_uuid = ? AND bundle_ref IS NOT NULL'
)
const tempos = new Map<string, number | null>()
/** (a chart that should be in the copy of the bucket and is not stops this: the backup is not whole) */
function tempoOf(library: string, songUuid: string): number | null {
  const id = `${library} ${songUuid}`
  let tempo = tempos.get(id)
  if (tempo === undefined) {
    const row = bundleOf.get(library, songUuid) as { bundle_ref: string } | undefined
    const bundle = row && readFileSync(mirrorPath(join(backup, 'r2'), row.bundle_ref), 'utf8')
    tempo = bundle ? tempoOfChart((JSON.parse(bundle) as { chordpro: string }).chordpro) : null
    tempos.set(id, tempo)
  }
  return tempo
}

const now = new Date().toISOString()
const statements: string[] = []
let filled = 0
let left = 0
for (const setlist of setlists) {
  const result = fillTempos(setlist, tempoOf, now)
  filled += result.filled
  left += result.left
  if (result.statement) statements.push(result.statement)
}
console.log(`Backup run ${run}: ${setlists.length} setlists`)
console.log(`Tempos to fill in: ${filled}, in ${statements.length} setlists`)
console.log(`Left with none, as the song's chart gives none: ${left}`)

const out = workDir('fill-setlist-tempos')
mkdirSync(out, { recursive: true, mode: 0o700 })
const file = join(out, 'fill-setlist-tempos.sql')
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
