/**
 * D1 refuses a LIKE or GLOB pattern over 50 bytes ("LIKE or GLOB pattern too complex"), and SQLite here allows far more, so a
 * migration with a long one passes every test and then fails each write to its table in production (0034's `at` check did,
 * until 0035). This is where it is caught: no pattern in any migration is longer than D1 takes.
 */

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { d1Db } from './d1-db.ts'

const D1_PATTERN_LIMIT = 50
/** Applied before this was known, and put right by a later migration: a migration is never edited once applied */
const PUT_RIGHT = new Set(['0034_activity.sql'])

test('no LIKE or GLOB pattern in a migration is longer than D1 allows', () => {
  const dir = new URL('../migrations/', import.meta.url)
  const tooLong: string[] = []
  let seen = 0
  for (const file of readdirSync(dir).filter(
    name => name.endsWith('.sql') && !PUT_RIGHT.has(name)
  )) {
    const sql = readFileSync(new URL(file, dir), 'utf8')
      .split('\n')
      .filter(line => !line.trimStart().startsWith('--'))
      .join('\n')
    for (const [, pattern] of sql.matchAll(/\b(?:GLOB|LIKE)\s+'((?:[^']|'')*)'/gi)) {
      seen++
      if (new TextEncoder().encode(pattern).length > D1_PATTERN_LIMIT)
        tooLong.push(`${file}: ${pattern}`)
    }
  }
  assert.ok(seen > 0, 'the patterns were found')
  assert.deepEqual(tooLong, [])
})

test('the activity table takes a Worker timestamp and refuses one that is not a real date in that shape', () => {
  const { sql } = d1Db()
  sql
    .prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)')
    .run('a', '2026-12-06T00:00:00.000Z')
  sql
    .prepare('INSERT INTO libraries (library_id, account_id, created_at) VALUES (?, ?, ?)')
    .run('l', 'a', '2026-12-06T00:00:00.000Z')
  const insert = sql.prepare(
    "INSERT INTO activity (activity_id, library_id, kind, at) VALUES (?, 'l', 'edit', ?)"
  )
  insert.run('1', new Date().toISOString())
  assert.throws(() => insert.run('2', '2026-12-06'))
  assert.throws(() => insert.run('3', '2026-12-06 00:00:00.000'))
  assert.throws(() => insert.run('4', '2026-13-06T00:00:00.000Z'))
  assert.throws(() => insert.run('5', '2026-02-30T00:00:00.000Z'))
  assert.throws(() => insert.run('6', 'not a date'))
  const [index] = sql.prepare("SELECT name FROM sqlite_master WHERE name = 'activity_feed'").all()
  assert.ok(index, 'the indexes were made again')
})
