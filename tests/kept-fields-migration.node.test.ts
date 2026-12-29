/** migrations/0041_kept_fields.sql: a column for what a newer app says that the Worker has none for. What there is stays as it was */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { d1Sqlite } from './d1-db.ts'

const DIRECTORY = new URL('../migrations/', import.meta.url)
const THIS = '0041_kept_fields.sql'
const read = (file: string) => readFileSync(new URL(file, DIRECTORY), 'utf8')

test('the rows there are have nothing in it, the Worker before it writes as it did, and only an object goes in', () => {
  const sql = d1Sqlite()
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(DIRECTORY).sort()) if (file < THIS) sql.exec(read(file))
  const setlist = (id: string) =>
    sql.exec(`INSERT INTO setlists (setlist_id, account_id, date, time, type, name, created_at, modified_at)
      VALUES ('${id}', 'ann', '2026-12-06', '', '', 'Sunday', 't', 't')`)
  const song = (id: string) =>
    sql.exec(`INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at)
      VALUES ('lib', '${id}', '${id}', 'Song', 1, 't')`)
  sql.exec(`INSERT INTO accounts (account_id, created_at) VALUES ('ann', 't');
    INSERT INTO libraries (library_id, account_id, created_at) VALUES ('lib', 'ann', 't')`)
  setlist('before')
  song('before')
  const rows = (table: string) => sql.prepare(`SELECT * FROM ${table}`).all()
  const [setlists, songs] = [rows('setlists'), rows('library_songs')]

  sql.exec(read(THIS))
  const withNone = (were: object[]) => were.map(row => ({ ...row, unknown: null }))
  assert.deepEqual(
    rows('setlists').map(row => ({ ...row })),
    withNone(setlists)
  )
  assert.deepEqual(
    rows('library_songs').map(row => ({ ...row })),
    withNone(songs)
  )
  setlist('after')
  song('after')
  for (const table of ['setlists', 'library_songs']) {
    const put = (value: string) =>
      sql.prepare(`UPDATE ${table} SET unknown = ?, version = version + 1`).run(value)
    put('{"later":[1]}')
    for (const wrong of ['', '[]', '{', '"x"']) assert.throws(() => put(wrong), `${table} ${wrong}`)
  }
})
