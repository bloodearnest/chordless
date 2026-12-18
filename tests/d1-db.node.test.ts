import assert from 'node:assert/strict'
import { test } from 'node:test'
import { D1_LIMITS, d1Db } from './d1-db.ts'

test('each Cloudflare D1 fixture starts with an independent migrated schema and the same limits', () => {
  const first = d1Db().sql
  try {
    first.exec('CREATE TABLE fixture_only (n INTEGER) STRICT')
    const second = d1Db().sql
    try {
      assert.equal(
        second.prepare("SELECT 1 FROM sqlite_schema WHERE name='fixture_only'").get(),
        undefined
      )
      assert.ok(second.prepare("SELECT 1 FROM sqlite_schema WHERE type='table'").get())
      assert.equal(second.prepare('PRAGMA foreign_keys').get()?.foreign_keys, 1)
      assert.equal(second.limits.likePatternLength, D1_LIMITS.likePatternLength)
    } finally {
      second.close()
    }
  } finally {
    first.close()
  }
})
