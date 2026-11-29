/**
 * What `just clone-church` copies (scripts/clone-church-lib.ts), tried on a database made by the migrations with two churches
 * in it: one church's rows and people, none of the other's, and nothing that is a secret or a session.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import {
  chooseChurch,
  churchesOf,
  clearOf,
  cloneOf,
  insertOf,
} from '../scripts/clone-church-lib.ts'

const DIRECTORY = new URL('../migrations/', import.meta.url)
const T = '2026-11-25T10:00:00.000Z'

function database(): DatabaseSync {
  const sql = new DatabaseSync(':memory:')
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(DIRECTORY).sort())
    sql.exec(readFileSync(new URL(file, DIRECTORY), 'utf8'))
  const run = (text: string, ...values: (string | number | null)[]) =>
    sql.prepare(text).run(...values)
  for (const id of ['ann', 'bob', 'cat'])
    run('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)', id, T)
  run(
    "INSERT INTO account_emails (email, account_id, created_at) VALUES ('ann@x.org', 'ann', ?)",
    T
  )
  run(
    "INSERT INTO account_emails (email, account_id, created_at) VALUES ('cat@x.org', 'cat', ?)",
    T
  )
  for (const [id, name] of [
    ['church-a', 'St Mark’s'],
    ['church-b', 'Grace'],
  ])
    run(
      "INSERT INTO churches (church_id, name, country, city, created_at, updated_at) VALUES (?, ?, 'GB', 'Leeds', ?, ?)",
      id,
      name,
      T,
      T
    )
  run(
    "INSERT INTO libraries (library_id, church_id, created_at) VALUES ('lib-a', 'church-a', ?)",
    T
  )
  run(
    "INSERT INTO libraries (library_id, church_id, created_at) VALUES ('lib-b', 'church-b', ?)",
    T
  )
  run("INSERT INTO libraries (library_id, account_id, created_at) VALUES ('lib-ann', 'ann', ?)", T)
  for (const lib of ['lib-a', 'lib-b', 'lib-ann'])
    run(
      "INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, 'u1', 's1', 'Song', 1, ?)",
      lib,
      T
    )
  run(
    "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('church-a', 'ann', 'admin', ?)",
    T
  )
  run(
    "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('church-b', 'cat', 'admin', ?)",
    T
  )
  for (const [team, church, owner] of [
    ['team-a', 'church-a', 'ann'],
    ['team-b', 'church-b', 'cat'],
  ])
    run(
      "INSERT INTO teams (space_id, name, owner_account_id, owner_email, owner_provider, owner_sub, root_ref, credential, created_at, updated_at, church_id) VALUES (?, 'Team', ?, 'o@x.org', 'google', 'sub', 'root', 'owner', ?, ?, ?)",
      team,
      owner,
      T,
      T,
      church
    )
  run(
    "INSERT INTO team_members (space_id, account_id, role, joined_at) VALUES ('team-a', 'bob', 'writer', ?)",
    T
  )
  run(
    "INSERT INTO setlists (setlist_id, space_id, date, time, type, name, created_at, modified_at) VALUES ('set-a', 'team-a', '2026-11-22', '', '', 'Sunday', ?, ?)",
    T,
    T
  )
  run(
    "INSERT INTO setlists (setlist_id, space_id, date, time, type, name, created_at, modified_at) VALUES ('set-b', 'team-b', '2026-11-22', '', '', 'Other', ?, ?)",
    T,
    T
  )
  run("INSERT INTO followed_teams (account_id, space_id) VALUES ('ann', 'team-a')")
  run("INSERT INTO followed_teams (account_id, space_id) VALUES ('ann', 'team-b')")
  run(
    "INSERT INTO account_drive (account_id, blob, google_email, scope, created_at, updated_at) VALUES ('ann', 'blob', 'ann@x.org', 's', ?, ?)",
    T,
    T
  )
  return sql
}

const rows = (clone: ReturnType<typeof cloneOf>, table: string) =>
  clone.tables.find(each => each.table === table)?.rows ?? []

test('copies one church, its library, teams, setlists and people, and nothing of another church', () => {
  const clone = cloneOf(database(), 'church-a')

  assert.deepEqual(
    rows(clone, 'churches').map(r => r.church_id),
    ['church-a']
  )
  assert.deepEqual(
    rows(clone, 'libraries').map(r => r.library_id),
    ['lib-a']
  )
  assert.deepEqual(
    rows(clone, 'library_songs').map(r => r.library_id),
    ['lib-a']
  )
  assert.deepEqual(
    rows(clone, 'teams').map(r => r.space_id),
    ['team-a']
  )
  assert.deepEqual(
    rows(clone, 'setlists').map(r => r.setlist_id),
    ['set-a']
  )
  assert.deepEqual(
    rows(clone, 'church_members').map(r => r.account_id),
    ['ann']
  )
  assert.deepEqual(
    rows(clone, 'team_members').map(r => r.account_id),
    ['bob']
  )
  assert.deepEqual(
    rows(clone, 'followed_teams').map(r => r.space_id),
    ['team-a']
  )
  // (the people of the church, with their emails: ann is a member, bob is in a team, and cat is of the other church)
  assert.deepEqual(
    rows(clone, 'accounts')
      .map(r => r.account_id)
      .sort(),
    ['ann', 'bob']
  )
  assert.deepEqual(
    rows(clone, 'account_emails').map(r => r.email),
    ['ann@x.org']
  )
  assert.deepEqual(clone.prefixes, ['library/lib-a/'])
})

test('leaves out the secrets and the sessions', () => {
  const clone = cloneOf(database(), 'church-a')

  const names = clone.tables.map(each => each.table)
  for (const left of [
    'sessions',
    'login_codes',
    'account_drive',
    'team_credentials',
    'shares',
    'account_overlays',
  ])
    assert.ok(!names.includes(left), left)
})

test('writes tables in an order their keys allow, and each row replaces one with the same key', () => {
  const clone = cloneOf(database(), 'church-a')
  const order = clone.tables.map(each => each.table)
  assert.ok(order.indexOf('accounts') < order.indexOf('church_members'))
  assert.ok(order.indexOf('churches') < order.indexOf('libraries'))
  assert.ok(order.indexOf('libraries') < order.indexOf('library_songs'))
  assert.ok(order.indexOf('teams') < order.indexOf('setlists'))

  // (and they can be written to a database with the same tables, twice)
  const target = new DatabaseSync(':memory:')
  target.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(DIRECTORY).sort())
    target.exec(readFileSync(new URL(file, DIRECTORY), 'utf8'))
  // (a Personal space moved to the local server holds a copy of a setlist under the same id, at another version)
  target.exec("INSERT INTO accounts (account_id, created_at) VALUES ('me', 'x')")
  target.exec(
    "INSERT INTO setlists (setlist_id, account_id, date, time, type, name, created_at, modified_at, version) VALUES ('set-a', 'me', '2026-11-22', '', '', 'Mine', 'x', 'x', 7)"
  )
  for (let round = 0; round < 2; round++) {
    for (const { sql, values } of clearOf(clone)) target.prepare(sql).run(...(values as string[]))
    for (const table of clone.tables)
      for (const { sql, values } of insertOf(table))
        target.prepare(sql).run(...(values as (string | number | null)[]))
  }
  assert.equal((target.prepare('SELECT count(*) AS n FROM setlists').get() as { n: number }).n, 1)
})

test('chooses a church by id or by part of its name, or the only one', () => {
  const churches = churchesOf(database())
  assert.deepEqual(
    churches.map(c => c.churchId),
    ['church-b', 'church-a']
  )
  assert.equal(chooseChurch(churches, 'church-a').name, 'St Mark’s')
  assert.equal(chooseChurch(churches, 'grace').churchId, 'church-b')
  assert.equal(chooseChurch([churches[0]], undefined).churchId, 'church-b')
  assert.throws(() => chooseChurch(churches, undefined), /Which church/)
  assert.throws(() => chooseChurch(churches, 'nowhere'), /No church is called/)
  assert.throws(
    () => chooseChurch([...churches, { churchId: 'c', name: 'Grace Two' }], 'grace'),
    /More than one/
  )
  assert.throws(() => cloneOf(database(), 'missing'), /No church/)
})

test('clears a church with many setlists a few ids at a time, as D1 binds at most 100 values to a statement', () => {
  const sql = database()
  for (let n = 0; n < 250; n++)
    sql
      .prepare(
        "INSERT INTO setlists (setlist_id, space_id, date, time, type, name, created_at, modified_at) VALUES (?, 'team-a', '2026-11-22', '', '', 'Many', ?, ?)"
      )
      .run(`many-${n}`, T, T)

  const statements = clearOf(cloneOf(sql, 'church-a'))

  assert.ok(statements.every(statement => statement.values.length <= 90))
  const byId = statements.filter(statement => statement.sql.includes('setlist_id'))
  assert.equal(byId.flatMap(statement => statement.values).length, 251)
})
