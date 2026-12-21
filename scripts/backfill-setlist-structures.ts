/**
 * Give every song of a church's setlists that has no structure a copy of its song's default structure, as a song added to a setlist
 * now gets (docs/RECONCILE.md, "Structures"): kept in the entry's `extra` in the Cloudflare D1 database (`setlists.songs`). A one-off
 * for the setlists made before structures were copied in, run by hand.
 *
 *   node scripts/backfill-setlist-structures.ts --library <id> [--backup .backups/server] [--apply]
 *
 * It reads the newest run of a backup (`just backup`): the setlists of the teams of the library's church, and the forms of the
 * library's songs. Without `--apply` it changes nothing: it prints what it would copy and writes the SQL it would run to
 * `<backup>/<run>/backfill-setlist-structures.sql`. With `--apply` it runs that SQL on the remote database (`wrangler d1 execute
 * --remote`). Each update names the version of the setlist it was worked out from, so a setlist changed since the backup is left as
 * it is (run a backup and this again for it); each takes the setlist's version up, so every device takes it at its next sync.
 *
 * It prints counts and titles only.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { defaultStructure, readStructure } from '../src/js/setlist-structure.ts'

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const library = option('--library')
const backup = option('--backup') ?? '.backups/server'
const apply = args.includes('--apply')
if (!library) {
  console.error(
    'usage: node scripts/backfill-setlist-structures.ts --library <id> [--backup .backups/server] [--apply]'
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

const songs = db
  .prepare(
    'SELECT song_uuid, song_id, is_default, form FROM library_songs WHERE library_id = ? AND deleted_at IS NULL'
  )
  .all(library) as { song_uuid: string; song_id: string; is_default: number; form: string | null }[]
const formOf = new Map(songs.map(song => [song.song_uuid, song.form]))
// (an entry whose variant is gone takes the song's default variant's)
const byId = new Map(
  songs.filter(song => song.is_default).map(song => [song.song_id, song.form] as const)
)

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
  songUuid: string
  songId: string
  title: string
  extra?: Record<string, unknown>
}

const sql = (text: string) => `'${text.replaceAll("'", "''")}'`
const now = new Date().toISOString()
const statements: string[] = []
const counts = { setlists: setlists.length, entries: 0, had: 0, copied: 0, none: 0 }
const from = new Map<string, number>()
const without = new Set<string>()

for (const setlist of setlists) {
  let changed = false
  const entries = (JSON.parse(setlist.songs) as Entry[]).map(entry => {
    counts.entries++
    if (readStructure(entry.extra?.structure)) {
      counts.had++
      return entry
    }
    const form = formOf.get(entry.songUuid) ?? byId.get(entry.songId) ?? null
    const structure = defaultStructure(form ? JSON.parse(form) : null)
    if (!structure) {
      counts.none++
      without.add(entry.title)
      return entry
    }
    counts.copied++
    from.set(structure.from, (from.get(structure.from) ?? 0) + 1)
    changed = true
    return { ...entry, extra: { ...entry.extra, structure } }
  })
  if (!changed) continue
  statements.push(
    `UPDATE setlists SET songs = ${sql(JSON.stringify(entries))}, version = version + 1, modified_at = ${sql(now)} WHERE setlist_id = ${sql(setlist.setlist_id)} AND version = ${setlist.version};`
  )
}

console.log(
  `Library ${library}, backup run ${run}: ${counts.setlists} setlists of its church's teams`
)
console.log(
  `Songs in them: ${counts.entries}; with a structure already ${counts.had}; copied ${counts.copied} (${[...from].map(([name, n]) => `${name} ${n}`).join(', ') || 'none'}); with no form to copy from ${counts.none}`
)
if (without.size) console.log(`  with no form: ${[...without].sort().join(', ')}`)

const file = join(backup, run, 'backfill-setlist-structures.sql')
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
