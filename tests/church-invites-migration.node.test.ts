/**
 * 0029_church_invites.sql, on rows as the code before it wrote them (docs/SCHEMA_RULES.md, "A migration"): the invitations
 * there are in `team_invites` are deleted, not carried over, and the new table holds what its checks allow.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { d1Sqlite } from './d1-db.ts'

const MIGRATIONS = new URL('../migrations/', import.meta.url)
const T = '2026-11-01T00:00:00.000Z'

/** The database as it was before 0029, with an account, a church with two teams, and one team of no church (a Drive one) */
function before(): DatabaseSync {
  const sql = d1Sqlite()
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(MIGRATIONS)
    .sort()
    .filter(name => name < '0029'))
    sql.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'))
  sql.exec(`INSERT INTO accounts (account_id, name, created_at) VALUES ('a1', 'Ann', '${T}')`)
  sql.exec(`INSERT INTO churches (church_id, name, country, city, created_at, updated_at)
    VALUES ('c1', 'St Mary', 'GB', 'York', '${T}', '${T}')`)
  const team = (id: string, church: string | null) =>
    sql.exec(`INSERT INTO teams (space_id, name, owner_email, owner_provider, owner_sub, created_at, updated_at, church_id, owner_account_id)
      VALUES ('${id}', '${id}', 'ann@x.com', 'google', 'g1', '${T}', '${T}', ${church ? `'${church}'` : 'NULL'}, 'a1')`)
  team('t1', 'c1')
  team('t2', 'c1')
  team('drive', null)
  const invite = (space: string, id: string, expires: string) =>
    sql.exec(`INSERT INTO team_invites (space_id, id, email, role, created_by, created_at, expires_at)
      VALUES ('${space}', '${id}', 'dee@x.com', 'writer', 'ann@x.com', '${T}', '${expires}')`)
  invite('t1', 'live', '2099-01-01T00:00:00.000Z')
  invite('t2', 'run-out', '2026-11-02T00:00:00.000Z')
  invite('drive', 'drive-live', '2099-01-01T00:00:00.000Z')
  return sql
}
const migrate = (sql: DatabaseSync) =>
  sql.exec(readFileSync(new URL('0029_church_invites.sql', MIGRATIONS), 'utf8'))
const count = (sql: DatabaseSync, table: string) =>
  (sql.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n

test('deletes every invitation there was, and leaves the old table and a new empty one', () => {
  const sql = before()
  assert.equal(count(sql, 'team_invites'), 3)
  migrate(sql)
  assert.equal(count(sql, 'team_invites'), 0)
  assert.equal(count(sql, 'church_invites'), 0)
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
})

test('is a strict table with its key, its foreign key and its indexes', () => {
  const sql = before()
  migrate(sql)
  const table = sql
    .prepare("SELECT strict, wr FROM pragma_table_list WHERE name = 'church_invites'")
    .get() as {
    strict: number
    wr: number
  }
  assert.equal(table.strict, 1)
  assert.equal(table.wr, 1)
  const key = (
    sql.prepare("SELECT name FROM pragma_table_info('church_invites') WHERE pk > 0").all() as {
      name: string
    }[]
  ).map(row => row.name)
  assert.deepEqual(key, ['id'])
  const keys = (
    sql
      .prepare(
        'SELECT "table" AS parent, "from" AS col, on_delete FROM pragma_foreign_key_list(\'church_invites\')'
      )
      .all() as { parent: string; col: string; on_delete: string }[]
  ).map(row => `${row.parent}.${row.col} ${row.on_delete}`)
  assert.deepEqual(keys, ['churches.church_id CASCADE'])
  const indexes = (
    sql
      .prepare(
        "SELECT name FROM pragma_index_list('church_invites') WHERE origin = 'c' ORDER BY name"
      )
      .all() as {
      name: string
    }[]
  ).map(row => row.name)
  assert.deepEqual(indexes, [
    'church_invites_church',
    'church_invites_email',
    'church_invites_expires',
  ])
})

test('refuses what an invitation cannot be: no teams, teams that are not a list, a role that is none, an address in capitals', () => {
  const sql = before()
  migrate(sql)
  const insert = (
    over: Partial<Record<'id' | 'church_id' | 'teams' | 'email' | 'role', string>>
  ) => {
    const row = {
      id: 'x',
      church_id: 'c1',
      teams: '["t1"]',
      email: 'a@x.com',
      role: 'reader',
      ...over,
    }
    sql
      .prepare(
        "INSERT INTO church_invites (id, church_id, teams, email, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 'ann@x.com', ?, ?)"
      )
      .run(row.id, row.church_id, row.teams, row.email, row.role, T, T)
  }
  insert({})
  assert.equal(count(sql, 'church_invites'), 1)
  for (const [what, over] of Object.entries({
    'the same code twice': {},
    'an empty code': { id: '' },
    'no teams': { id: 'y', teams: '[]' },
    'teams that are an object': { id: 'y', teams: '{}' },
    'teams that are no JSON': { id: 'y', teams: 'nonsense' },
    'a role that is none': { id: 'y', role: 'owner' },
    'an address in capitals': { id: 'y', email: 'A@x.com' },
    'a church that is none': { id: 'y', church_id: 'missing' },
  }))
    assert.throws(() => insert(over), what)
  assert.equal(count(sql, 'church_invites'), 1)
})
