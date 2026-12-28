/**
 * migrations/0040_setlist_keys.sql: a setlist's songs with no key are given their library's (data only). What has a key, and everything
 * else an entry holds, is as it was, and a setlist with nothing to fill is not written.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { d1Sqlite } from './d1-db.ts'

const DIRECTORY = new URL('../migrations/', import.meta.url)
const THIS = '0040_setlist_keys.sql'
const T = '2026-12-01T10:00:00.000Z'
const migration = () => readFileSync(new URL(THIS, DIRECTORY), 'utf8')

/** An entry as the Worker keeps one, with values of every kind for the rewriting to get wrong */
const entry = (songUuid: string, key: string | null) => ({
  songUuid,
  songId: `id-${songUuid}`,
  title: 'It’s “quoted” \\ and\nbroken',
  ccli: null,
  key,
  tempo: 90,
  notes: '',
  annotations: [{ id: 'n', text: 'twice', on: true }],
  extra: { structure: { steps: ['v', 'c'], edited: false } },
})

function before() {
  const sql = d1Sqlite()
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(DIRECTORY).sort()) {
    if (file >= THIS) break
    sql.exec(readFileSync(new URL(file, DIRECTORY), 'utf8'))
  }
  sql.exec(`
    INSERT INTO accounts (account_id, created_at) VALUES ('ann', '${T}');
    INSERT INTO churches (church_id, name, country, city, created_at, updated_at)
      VALUES ('c1', 'St Mary', 'GB', 'York', '${T}', '${T}'), ('c2', 'St John', 'GB', 'Leeds', '${T}', '${T}');
    INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id)
      VALUES ('t1', 'Sunday', 'ann', 'a@example.com', '${T}', '${T}', 'c1'), ('t2', 'Youth', 'ann', 'a@example.com', '${T}', '${T}', 'c1'),
        ('other', 'Other', 'ann', 'a@example.com', '${T}', '${T}', 'c2');
    INSERT INTO libraries (library_id, church_id, account_id, created_at)
      VALUES ('l1', 'c1', NULL, '${T}'), ('l2', 'c2', NULL, '${T}'), ('mine', NULL, 'ann', '${T}');`)
  const song = sql.prepare(
    `INSERT INTO library_songs (library_id, song_uuid, song_id, title, song_key, is_default, modified_at, deleted_at)
     VALUES (?, ?, ?, 'Song', ?, 1, '${T}', ?)`
  )
  // (the same song in every library, in a key of its own in each)
  for (const [library, key] of [
    ['l1', 'G'],
    ['l2', 'A'],
    ['mine', 'Eb'],
  ])
    song.run(library, 'one', 'id-one', key, null)
  song.run('l1', 'gone', 'id-gone', 'F#', T)
  song.run('l1', 'keyless', 'id-keyless', null, null)
  const setlist = (id: string, team: string | null, songs: unknown[]) =>
    sql
      .prepare(
        `INSERT INTO setlists (setlist_id, space_id, account_id, date, time, type, name, created_at, songs, version, modified_at)
         VALUES (?, ?, ?, '2026-06-07', '', '', '', '${T}', ?, 4, '${T}')`
      )
      .run(id, team, team ? null : 'ann', JSON.stringify(songs))
  const read = (): Record<string, { songs: unknown[]; version: number; at: string }> =>
    Object.fromEntries(
      sql
        .prepare('SELECT setlist_id, songs, version, modified_at FROM setlists')
        .all()
        .map(row => [
          row.setlist_id,
          {
            songs: JSON.parse(row.songs as string),
            version: Number(row.version),
            at: String(row.modified_at),
          },
        ])
    )
  return { sql, setlist, read }
}

test('songs with no key are given the one of their own library, in place, and nothing else of them changes', () => {
  const { sql, setlist, read } = before()
  // (over ten, so that an order by the text of the number would show)
  const many = Array.from({ length: 12 }, (_, at) => entry('one', at % 2 ? 'D' : null))
  setlist('sunday', 't1', [...many, entry('gone', null), entry('keyless', null), entry('no', null)])
  setlist('youth', 't2', [entry('one', '')])
  setlist('other', 'other', [entry('one', null)])
  setlist('personal', null, [entry('one', null)])
  sql.exec(migration())
  const now = read()
  assert.deepEqual(now.sunday.songs, [
    ...many.map(each => ({ ...each, key: each.key ?? 'G' })),
    entry('gone', 'F#'),
    entry('keyless', null),
    entry('no', null),
  ])
  assert.deepEqual(now.youth.songs, [entry('one', 'G')])
  assert.deepEqual(now.other.songs, [entry('one', 'A')])
  assert.deepEqual(now.personal.songs, [entry('one', 'Eb')])
  for (const { version, at } of Object.values(now)) {
    assert.equal(version, 5)
    assert.equal(new Date(at).toISOString(), at)
    assert.notEqual(at, T)
  }
})

test('a setlist with nothing to fill is not written, and a second run writes none', () => {
  const { sql, setlist, read } = before()
  setlist('keyed', 't1', [entry('one', 'D')])
  setlist('empty', 't1', [])
  setlist('unknown', 't1', [entry('keyless', null), entry('no', null)])
  const was = read()
  sql.exec(migration())
  assert.deepEqual(read(), was)
  setlist('filled', 't1', [entry('one', null)])
  sql.exec(migration())
  const once = read()
  assert.equal(once.filled.version, 5)
  sql.exec(migration())
  assert.deepEqual(read(), once)
})
