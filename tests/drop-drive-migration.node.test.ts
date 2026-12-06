/**
 * 0031_drop_drive.sql, on rows as the code before it wrote them (docs/SCHEMA_RULES.md, "A migration"): what only Drive used goes
 * (its tables, and the Drive columns of `teams`), and every church, team, follow, setlist and song is as it was.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { d1Sqlite } from './d1-db.ts'

const MIGRATIONS = new URL('../migrations/', import.meta.url)
const THIS = '0031_drop_drive.sql'
const T = '2026-12-01T00:00:00.000Z'

/** The database as it was before 0031, with a church of two teams, a Drive team that was never moved, and the Drive rows of each */
function before(): DatabaseSync {
  const sql = d1Sqlite()
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(MIGRATIONS)
    .sort()
    .filter(name => name < THIS))
    sql.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'))
  sql.exec(
    `INSERT INTO accounts (account_id, name, created_at) VALUES ('a1', 'Ann', '${T}'), ('a2', 'Bob', '${T}')`
  )
  sql.exec(`INSERT INTO churches (church_id, name, country, city, created_at, updated_at)
    VALUES ('c1', 'St Mary', 'GB', 'York', '${T}', '${T}')`)
  const team = (id: string, church: string | null, storage: 'drive' | 'd1') =>
    sql.exec(`INSERT INTO teams (space_id, name, owner_account_id, owner_email, owner_provider, owner_sub, root_ref, credential, storage, created_at, updated_at, church_id, colour)
      VALUES ('${id}', '${id}', 'a1', 'ann@x.com', 'google', 'g1', 'folder', 'owner', '${storage}', '${T}', '${T}', ${church ? `'${church}'` : 'NULL'}, '#abcdef')`)
  team('t1', 'c1', 'd1')
  team('t2', 'c1', 'd1')
  team('drive', null, 'drive')
  sql.exec(`INSERT INTO libraries (library_id, church_id, created_at) VALUES ('lib', 'c1', '${T}')`)
  sql.exec(
    `INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('c1', 'a1', 'admin', '${T}'), ('c1', 'a2', 'reader', '${T}')`
  )
  sql.exec(`INSERT INTO followed_teams (account_id, space_id) VALUES ('a1', 't1'), ('a2', 't2')`)
  sql.exec(`INSERT INTO setlists (setlist_id, space_id, date, time, type, name, created_at, modified_at)
    VALUES ('s1', 't1', '2026-12-06', '', '', 'Sunday', '${T}', '${T}')`)
  // Everything of Drive's, and of the first-generation team tables
  sql.exec(
    `INSERT INTO account_drive (account_id, blob, google_email, scope, created_at, updated_at) VALUES ('a1', 'blob', 'ann@x.com', 's', '${T}', '${T}')`
  )
  sql.exec(`INSERT INTO team_credentials (space_id, blob) VALUES ('drive', 'blob')`)
  sql.exec(`INSERT INTO team_refs (space_id, ref) VALUES ('drive', 'file-1')`)
  sql.exec(
    `INSERT INTO team_invites (space_id, id, email, role, created_by, created_at, expires_at) VALUES ('drive', 'i1', 'd@x.com', 'writer', 'ann@x.com', '${T}', '${T}')`
  )
  sql.exec(`INSERT INTO team_events (space_id, created_at, kind) VALUES ('t1', '${T}', 'created')`)
  sql.exec(
    `INSERT INTO team_members (space_id, account_id, role, joined_at) VALUES ('t1', 'a2', 'writer', '${T}')`
  )
  sql.exec(
    `INSERT INTO space_songs (space_id, song_uuid, song_id, title, is_default, modified_at) VALUES ('t1', 'u1', 'x', 'X', 1, '${T}')`
  )
  sql.exec(`INSERT INTO space_setlists (space_id, setlist_id, date, time, type, name, created_at, modified_at)
    VALUES ('t1', 'old-1', '2026-11-01', '', '', 'Old', '${T}', '${T}')`)
  sql.exec(
    `INSERT INTO space_setlist_songs (setlist_id, position, song_uuid, song_id, title) VALUES ('old-1', 0, 'u1', 'x', 'X')`
  )
  sql.exec(
    `INSERT INTO space_people (space_id, person_id, name, modified_at) VALUES ('t1', 'p1', 'Pat', '${T}')`
  )
  sql.exec(
    `INSERT INTO space_pad_sets (space_id, pad_set_id, name, modified_at) VALUES ('t1', 'pad1', 'Warm', '${T}')`
  )
  return sql
}
const migrate = (sql: DatabaseSync) => sql.exec(readFileSync(new URL(THIS, MIGRATIONS), 'utf8'))
const tables = (sql: DatabaseSync) =>
  (
    sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
  ).map(row => row.name)
const columns = (sql: DatabaseSync, table: string) =>
  (sql.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[]).map(
    row => row.name
  )

test('drops the tables only Drive and the first-generation team data used, and nothing else', () => {
  const sql = before()
  migrate(sql)
  for (const gone of [
    'account_drive',
    'team_credentials',
    'team_refs',
    'team_invites',
    'team_events',
    'team_members',
    'space_songs',
    'space_setlists',
    'space_setlist_songs',
    'space_people',
    'space_pad_sets',
  ])
    assert.ok(!tables(sql).includes(gone), gone)
  for (const kept of [
    'teams',
    'churches',
    'church_members',
    'church_invites',
    'followed_teams',
    'setlists',
    'libraries',
    'accounts',
  ])
    assert.ok(tables(sql).includes(kept), kept)
})

test('drops the Drive columns of teams, and leaves every team, church, follow and setlist as it was', () => {
  const sql = before()
  migrate(sql)
  assert.deepEqual(columns(sql, 'teams'), [
    'space_id',
    'name',
    'owner_account_id',
    'owner_email',
    'ccli_licence',
    'created_at',
    'updated_at',
    'ended_at',
    'church_id',
    'colour',
  ])
  const teams = sql
    .prepare('SELECT space_id, name, church_id, colour FROM teams ORDER BY space_id')
    .all()
  assert.deepEqual(
    teams.map(row => ({ ...row })),
    [
      { space_id: 'drive', name: 'drive', church_id: null, colour: '#abcdef' },
      { space_id: 't1', name: 't1', church_id: 'c1', colour: '#abcdef' },
      { space_id: 't2', name: 't2', church_id: 'c1', colour: '#abcdef' },
    ]
  )
  const count = (table: string) =>
    (sql.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  assert.equal(count('followed_teams'), 2)
  assert.equal(count('setlists'), 1)
  assert.equal(count('church_members'), 2)
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
})

test('leaves teams a strict table, with its foreign keys, so a team still goes with its follows and setlists', () => {
  const sql = before()
  migrate(sql)
  const table = sql.prepare("SELECT strict FROM pragma_table_list WHERE name = 'teams'").get() as {
    strict: number
  }
  assert.equal(table.strict, 1)
  const references = (
    sql.prepare('SELECT "table" FROM pragma_foreign_key_list(\'teams\')').all() as {
      table: string
    }[]
  ).map(row => row.table)
  assert.deepEqual(references.sort(), ['accounts', 'churches'])
  sql.exec("DELETE FROM teams WHERE space_id = 't2'")
  assert.equal(
    (
      sql.prepare("SELECT count(*) AS n FROM followed_teams WHERE space_id = 't2'").get() as {
        n: number
      }
    ).n,
    0
  )
})
