/**
 * migrations/0030_team_colour_backfill.sql: church teams with no colour are given the palette in turn, by when they were made,
 * within their church (data only). One that has a colour, and a team of no church, are left as they are.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { TEAM_COLOURS } from '../src/js/spaces/colour.ts'
import { d1Sqlite } from './d1-db.ts'

const DIRECTORY = new URL('../migrations/', import.meta.url)
const THIS = '0030_team_colour_backfill.sql'
const T = '2026-11-28T10:00:00.000Z'

function migrated(upTo: 'before' | 'after'): DatabaseSync {
  const sql = d1Sqlite()
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(DIRECTORY).sort()) {
    if (upTo === 'before' && file >= THIS) break
    sql.exec(readFileSync(new URL(file, DIRECTORY), 'utf8'))
  }
  return sql
}

/** The columns a team had before 0031 dropped the Drive ones (a database from before it needs them) */
const legacy = (sql: DatabaseSync) =>
  sql.prepare("SELECT 1 FROM pragma_table_info('teams') WHERE name = 'owner_provider'").get()
    ? { columns: 'owner_provider, owner_sub, ', values: "'google', 's', " }
    : { columns: '', values: '' }

/** The palette as the migration writes it, in the order it gives it */
const palette = (): string[] =>
  [
    ...readFileSync(new URL(THIS, DIRECTORY), 'utf8').matchAll(
      /(?:WHEN \d THEN|ELSE) '(#[0-9a-f]{6})'/g
    ),
  ].map(match => match[1])

test('the migration’s palette is the app’s, in the same order', () => {
  assert.deepEqual(palette(), [...TEAM_COLOURS])
})

test('church teams with no colour take the palette in turn, by when they were made, in each church', () => {
  const sql = migrated('before')
  const run = (text: string, ...values: (string | null)[]) => sql.prepare(text).run(...values)
  run('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)', 'owner', T)
  for (const church of ['c1', 'c2'])
    run(
      `INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at) VALUES (?, ?, 'GB', 'York', '{}', ?, ?)`,
      church,
      church,
      T,
      T
    )
  const team = (
    id: string,
    church: string | null,
    made: string,
    colour: string | null = null,
    ended: string | null = null
  ) =>
    run(
      `INSERT INTO teams (space_id, name, owner_account_id, owner_email, ${legacy(sql).columns}created_at, updated_at, church_id, ended_at, colour) VALUES (?, ?, 'owner', 'o@example.com', ${legacy(sql).values}?, ?, ?, ?, ?)`,
      id,
      id,
      made,
      made,
      church,
      ended,
      colour
    )
  // (made out of order: the numbering is by date, not by the order of the rows; ten, to go round the palette)
  for (let at = 10; at >= 1; at--)
    team(
      `a${String(at).padStart(2, '0')}`,
      'c1',
      `2026-0${at < 10 ? at : 9}-${at < 10 ? '01' : '02'}T00:00:00.000Z`
    )
  team('b1', 'c2', '2026-05-01T00:00:00.000Z')
  team('b2', 'c2', '2026-05-02T00:00:00.000Z', null, T)
  team('b3', 'c2', '2026-05-03T00:00:00.000Z', '#123456')
  team('b4', 'c2', '2026-05-04T00:00:00.000Z')
  team('drive', null, '2026-05-01T00:00:00.000Z')

  const after = migrated('after')
  // (the same rows, as the migration meets them: the earlier run is the 'before' database, so run it on that)
  sql.exec(readFileSync(new URL(THIS, DIRECTORY), 'utf8'))
  const colours = (db: DatabaseSync) =>
    Object.fromEntries(
      (
        db.prepare('SELECT space_id, colour FROM teams ORDER BY space_id').all() as {
          space_id: string
          colour: string | null
        }[]
      ).map(row => [row.space_id, row.colour])
    )
  const result = colours(sql)

  // the first church: ten teams by date go blue, orange, ... slate, then blue and orange again
  const first = Object.entries(result)
    .filter(([id]) => id.startsWith('a'))
    .map(([, colour]) => colour)
  assert.equal(new Set(first).size, 8)
  assert.equal(result.a01, TEAM_COLOURS[0])
  assert.equal(result.a09, TEAM_COLOURS[0])
  assert.equal(result.a10, TEAM_COLOURS[1])
  // the second church starts again at the first colour, an archived team is given one, and an admin's choice is kept
  assert.equal(result.b1, TEAM_COLOURS[0])
  assert.equal(result.b2, TEAM_COLOURS[1])
  assert.equal(result.b3, '#123456')
  assert.equal(result.b4, TEAM_COLOURS[3])
  // a team of no church is left with none
  assert.equal(result.drive, null)
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
  // and a database with no teams migrates
  assert.deepEqual(colours(after), {})
})

test('the migration is safe to run again: nothing that has a colour changes', () => {
  const sql = migrated('after')
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('owner', T)
  sql
    .prepare(
      `INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at) VALUES ('c', 'C', 'GB', 'York', '{}', ?, ?)`
    )
    .run(T, T)
  const insert = sql.prepare(
    `INSERT INTO teams (space_id, name, owner_account_id, owner_email, ${legacy(sql).columns}created_at, updated_at, church_id, colour) VALUES (?, ?, 'owner', 'o@example.com', ${legacy(sql).values}?, ?, 'c', ?)`
  )
  insert.run('x', 'x', T, T, '#abcdef')
  insert.run('y', 'y', T, T, null)
  sql.exec(readFileSync(new URL(THIS, DIRECTORY), 'utf8'))
  assert.deepEqual(
    sql
      .prepare('SELECT space_id, colour FROM teams ORDER BY space_id')
      .all()
      .map(row => ({ ...row })),
    [
      { space_id: 'x', colour: '#abcdef' },
      { space_id: 'y', colour: TEAM_COLOURS[1] },
    ]
  )
})
