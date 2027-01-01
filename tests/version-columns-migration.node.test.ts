/** migrations/0042_version_columns.sql: two columns of `library_songs` have another name, and nothing else of the table or its rows changes */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { d1Sqlite } from './d1-db.ts'

const DIRECTORY = new URL('../migrations/', import.meta.url)
const THIS = '0042_version_columns.sql'
const read = (file: string) => readFileSync(new URL(file, DIRECTORY), 'utf8')

test('a song keeps what it is a version of and its name, and the table its rules', () => {
  const sql = d1Sqlite()
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(DIRECTORY).sort()) if (file < THIS) sql.exec(read(file))
  sql.exec(`INSERT INTO accounts (account_id, created_at) VALUES ('ann', 't');
    INSERT INTO libraries (library_id, account_id, created_at) VALUES ('lib', 'ann', 't');
    INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, variant_of, variant_label, modified_at)
      VALUES ('lib', 'one', 'song', 'Song', 1, NULL, 'Original', 't'), ('lib', 'two', 'song', 'Song', 0, 'one', 'Acoustic', 't')`)
  const rows = () =>
    sql
      .prepare('SELECT * FROM library_songs ORDER BY song_uuid')
      .all()
      .map(row => Object.entries(row))
  const rules = () =>
    sql
      .prepare(
        "SELECT type, name FROM sqlite_master WHERE tbl_name = 'library_songs' ORDER BY name"
      )
      .all()
  const [before, had] = [rows(), rules()]

  sql.exec(read(THIS))
  const names = new Map([
    ['variant_of', 'version_of'],
    ['variant_label', 'version_label'],
  ])
  assert.deepEqual(
    rows(),
    before.map(row => row.map(([name, value]) => [names.get(name) ?? name, value]))
  )
  assert.deepEqual(rules(), had)
  const label = (version: number) =>
    sql
      .prepare(
        "UPDATE library_songs SET version_label = 'Slow', version = ? WHERE song_uuid = 'two'"
      )
      .run(version)
  assert.throws(() => label(7), /stale_version/)
  label(
    Number(
      sql.prepare("SELECT version FROM library_songs WHERE song_uuid = 'two'").get()?.version
    ) + 1
  )
})
