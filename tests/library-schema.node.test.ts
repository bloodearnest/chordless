import assert from 'node:assert/strict'
import { test } from 'node:test'
import { d1Db } from './d1-db.ts'

const now = '2026-11-22T00:00:00.000Z'

test('library songs are scoped, versioned and cascade with their library', () => {
  const { sql } = d1Db()
  sql.exec('PRAGMA foreign_keys = ON')
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('a', now)
  sql
    .prepare('INSERT INTO libraries (library_id, account_id, created_at) VALUES (?, ?, ?)')
    .run('l', 'a', now)
  const insert = sql.prepare(
    'INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
  insert.run('l', 'song', 'title-song', 'Song', 1, now)
  assert.throws(() => insert.run('missing', 'song', 'title-song', 'Song', 1, now))
  assert.throws(
    () =>
      sql.prepare("UPDATE library_songs SET source_history = '[]' WHERE library_id = 'l'").run(),
    /stale_version/
  )
  assert.throws(() =>
    sql
      .prepare("UPDATE library_songs SET source_history = '{}', version = 2 WHERE library_id = 'l'")
      .run()
  )
  sql
    .prepare(
      'UPDATE library_songs SET source_history = \'[{"pdf":"ref"}]\', version = 2 WHERE library_id = \'l\''
    )
    .run()
  sql.prepare("DELETE FROM libraries WHERE library_id = 'l'").run()
  assert.equal(sql.prepare('SELECT count(*) AS n FROM library_songs').get()?.n, 0)
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
})

test('a library song has no origin, lead sheet flag, generator or detection until one is written, and the checks refuse the awkward values', () => {
  const { sql } = d1Db()
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('a', now)
  sql
    .prepare('INSERT INTO libraries (library_id, account_id, created_at) VALUES (?, ?, ?)')
    .run('l', 'a', now)
  // (a row as the code before the migration wrote it: none of the new columns)
  sql
    .prepare(
      'INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run('l', 'old', 'title-old', 'Old', 1, now)
  assert.deepEqual(
    {
      ...sql
        .prepare(
          "SELECT import_source, has_score, generator, detection FROM library_songs WHERE song_uuid = 'old'"
        )
        .get(),
    },
    { import_source: null, has_score: null, generator: null, detection: null }
  )
  const set = (column: string, value: string | number | null) => () =>
    sql
      .prepare(
        `UPDATE library_songs SET ${column} = ?, version = version + 1 WHERE song_uuid = 'old'`
      )
      .run(value)
  // (never '' for "not set"; a flag is 0 or 1; a generator is a version; a detection is a JSON object)
  assert.throws(set('import_source', ''))
  assert.throws(set('has_score', 2))
  assert.throws(set('generator', 0))
  assert.throws(set('detection', 'not json'))
  assert.throws(set('detection', '[]'))
  set('import_source', 'songselect-lead-sheet')()
  set('has_score', 1)()
  set('generator', 1)()
  set('detection', '{"detector":1,"sections":[]}')()
  assert.equal(
    sql.prepare("SELECT import_source FROM library_songs WHERE song_uuid = 'old'").get()
      ?.import_source,
    'songselect-lead-sheet'
  )
})
