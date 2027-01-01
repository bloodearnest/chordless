/**
 * `just clone-church`: one church from the latest backup (`just backup`), written into the LOCAL Cloudflare D1 database and R2
 * bucket that `just serve` runs against, so that it can be tried with its real songs, setlists, teams and people on this
 * computer (docs/BACKUP.md, "Trying the data locally"). It never touches the remote database or bucket: the target is always
 * the local simulation under .wrangler/state. Members are kept as they are (names and emails), but sessions, login codes and
 * Drive credentials are not copied. Run `just db-local` first, so the local database has its tables.
 *
 *   node scripts/clone-church.ts [--church <id or part of its name>] [--backup <folder>]
 *
 * A clone can be made again: rows with the same key are replaced. Sign in locally with a Google account that is a member
 * (the dev project's client; its test users), in a private window if you want to be someone else.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { getPlatformProxy } from 'wrangler'
import { chooseChurch, churchesOf, clearOf, cloneOf, insertOf } from './clone-church-lib.ts'
import { serverBackup } from './data-dir.ts'

const argument = (name: string) => {
  const at = process.argv.indexOf(`--${name}`)
  return at >= 0 ? process.argv[at + 1] : undefined
}

/** The newest backup directory under the root (they are named by the time they were made) */
function latest(root: string): string {
  const made = readdirSync(root)
    .filter(name => existsSync(join(root, name, 'database.sql')))
    .sort()
  if (made.length === 0) throw new Error(`No backup under ${root}: run just backup`)
  return join(root, made[made.length - 1])
}

function files(directory: string): string[] {
  return readdirSync(directory).flatMap(name => {
    const path = join(directory, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

const root = argument('backup') ?? serverBackup()
const directory = existsSync(join(root, 'database.sql')) ? root : latest(root)
console.log(`Backup: ${directory}`)

const dump = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
dump.exec(readFileSync(join(directory, 'database.sql'), 'utf8'))
const church = chooseChurch(churchesOf(dump), argument('church'))
const clone = cloneOf(dump, church.churchId)
console.log(`Church: ${church.name} (${church.churchId})`)

// Always the simulation: wrangler's local state, with the dev environment, never a remote binding
interface Statement {
  bind(...values: unknown[]): Statement
  all(): Promise<{ results: { name?: string }[] }>
}
interface LocalD1 {
  prepare(sql: string): Statement
  batch(statements: Statement[]): Promise<unknown>
}
interface LocalBucket {
  put(key: string, value: Uint8Array): Promise<unknown>
}
// (the dev server's root is src/, so the database and bucket it uses are in src/.wrangler/state/v3: `just db-local` makes the tables there)
const { env, dispose } = await getPlatformProxy<{ DB: LocalD1; SONG_BUCKET: LocalBucket }>({
  environment: 'dev',
  persist: { path: fileURLToPath(new URL('../src/.wrangler/state/v3', import.meta.url)) },
})
try {
  const tables = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
  if (!tables.results.some(row => row.name === 'churches'))
    throw new Error('The local database has no tables: run just db-local first')

  const statements = [env.DB.prepare('PRAGMA defer_foreign_keys = TRUE')]
  for (const { sql, values } of clearOf(clone)) statements.push(env.DB.prepare(sql).bind(...values))
  for (const table of clone.tables) {
    for (const { sql, values } of insertOf(table))
      statements.push(env.DB.prepare(sql).bind(...values))
    console.log(`  ${table.table}: ${table.rows.length}`)
  }
  await env.DB.batch(statements)

  let objects = 0
  for (const prefix of clone.prefixes) {
    const from = join(directory, '..', 'r2')
    const base = join(from, prefix)
    if (!existsSync(base)) continue
    for (const path of files(base)) {
      const key = relative(from, path).split(sep).join('/')
      await env.SONG_BUCKET.put(key, readFileSync(path))
      objects++
    }
  }
  console.log(`  files in the bucket: ${objects}`)
  console.log('Done. It is in the local database only (just serve).')
} finally {
  await dispose()
}
