/**
 * The song bundles a library has now, out of a backup (`just backup`, docs/BACKUP.md): the bucket keeps every revision of a
 * song's bundle, and only the database says which is current (`library_songs.bundle_ref`, of a song not deleted). The reports
 * of `docs/RECONCILE.md` read a folder of bundles: given the whole bucket they read old revisions too (older readings of a lead
 * sheet among them), so they are given this folder.
 *
 *   node scripts/current-bundles.ts [<backup folder>] [--out <folder>]
 *
 * It reads the newest run's `database.sql` and copies each current bundle to `<out>/<library>/songs/<song>.json`. Run on the
 * owner's computer: the bundles hold copyrighted charts. Both are in the data folder (docs/DATA_FOLDER.md) unless given.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dataPath, serverBackup } from './data-dir.ts'

const args = process.argv.slice(2)
const outAt = args.indexOf('--out')
const out = outAt >= 0 ? (args[outAt + 1] as string) : dataPath('backups', 'current')
const backup = args.find((arg, i) => !arg.startsWith('--') && i !== outAt + 1) ?? serverBackup()

const runs = readdirSync(backup)
  .filter(name => existsSync(join(backup, name, 'database.sql')))
  .sort()
const run = runs.at(-1)
if (!run) {
  console.error(`no backup run with a database.sql in ${backup}: run \`just backup\``)
  process.exit(2)
}

// (the export creates and fills its tables in its own order, before every table a key points to is there: keys are not checked)
const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
db.exec(readFileSync(join(backup, run, 'database.sql'), 'utf8'))
const rows = db
  .prepare('SELECT library_id, song_uuid, bundle_ref FROM library_songs WHERE deleted_at IS NULL')
  .all() as { library_id: string; song_uuid: string; bundle_ref: string | null }[]

rmSync(out, { recursive: true, force: true })
let copied = 0
const missing: string[] = []
for (const { library_id, song_uuid, bundle_ref } of rows) {
  if (!bundle_ref) continue
  const from = join(backup, 'r2', bundle_ref)
  if (!existsSync(from)) {
    missing.push(bundle_ref)
    continue
  }
  const to = join(out, library_id, 'songs', `${song_uuid}.json`)
  mkdirSync(join(out, library_id, 'songs'), { recursive: true })
  copyFileSync(from, to)
  copied++
}
console.log(`${copied} current bundles of run ${run} in ${out}`)
if (missing.length)
  console.log(`${missing.length} not in the backup's copy of the bucket:`, missing.join(', '))
