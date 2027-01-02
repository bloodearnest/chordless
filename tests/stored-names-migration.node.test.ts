/** migrations/0043_stored_names.sql: what was stored by the old names is stored by those of now, and nothing else changes */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { entryNow, setlistOverlayNow, settingNow } from '../src/js/old-names.ts'
import { d1Sqlite } from './d1-db.ts'

const DIRECTORY = new URL('../migrations/', import.meta.url)
const THIS = '0043_stored_names.sql'
const read = (file: string) => readFileSync(new URL(file, DIRECTORY), 'utf8')
const T = '2026-11-25T10:00:00.000Z'

/** (what a person wrote may say anything, the old names and their punctuation too) */
const WORDS = 'the "annotations": and "notes":{ of a "variant", \\"annotation_tint\\":'
const cue = (text: string) => ({
  id: 'c1',
  anchor: { kind: 'song' },
  body: { kind: 'text', text },
})
const entry = { songUuid: 's1', title: WORDS, notes: WORDS, extra: { later: [1, null] } }

type Kept = { settings: Record<string, unknown>; setlists: Record<string, Record<string, unknown>> }
const overlaysNow = (kept: Kept) => ({
  ...kept,
  settings: Object.fromEntries(
    Object.entries(kept.settings).map(([key, value]) => [key, settingNow(key, value)])
  ),
  setlists: Object.fromEntries(
    Object.entries(kept.setlists).map(([id, overlay]) => [id, setlistOverlayNow(overlay)])
  ),
})
const summaryNow = (summary: { fields?: unknown }) =>
  Array.isArray(summary.fields)
    ? { ...summary, fields: summary.fields.map(field => (field === 'variant' ? 'version' : field)) }
    : summary

function before() {
  const sql = d1Sqlite()
  sql.exec('PRAGMA foreign_keys = ON')
  for (const file of readdirSync(DIRECTORY).sort()) if (file < THIS) sql.exec(read(file))
  sql.exec(`INSERT INTO accounts (account_id, created_at) VALUES ('ann', '${T}'), ('bob', '${T}'), ('cat', '${T}');
    INSERT INTO libraries (library_id, account_id, created_at) VALUES ('lib', 'ann', '${T}')`)
  const setlist = (id: string, songs: unknown) =>
    sql
      .prepare(
        "INSERT INTO setlists (setlist_id, account_id, date, time, type, name, songs, created_at, version, modified_at) VALUES (?, 'ann', '2026-12-06', '', '', 'Sunday', ?, ?, 4, ?)"
      )
      .run(id, JSON.stringify(songs), T, T)
  const overlays = (account: string, body: unknown) =>
    sql
      .prepare(
        'INSERT INTO account_overlays (account_id, body, version, modified_at) VALUES (?, ?, 7, ?)'
      )
      .run(account, JSON.stringify(body), T)
  const activity = (id: string, kind: string, summary: unknown) =>
    sql
      .prepare(
        "INSERT INTO activity (activity_id, library_id, kind, at, summary) VALUES (?, 'lib', ?, ?, ?)"
      )
      .run(id, kind, T, JSON.stringify(summary))
  const rows = (table: string) =>
    sql
      .prepare(`SELECT * FROM ${table} ORDER BY 1`)
      .all()
      .map(row => ({ ...row }))
  return { sql, setlist, overlays, activity, rows }
}

test('each name is changed, and no word of anybody’s, version or date', () => {
  const { sql, setlist, overlays, activity, rows } = before()
  setlist('old', [{ ...entry, annotations: [cue(WORDS)] }, { ...entry, annotations: [] }, entry])
  setlist('now', [{ ...entry, cues: [cue(WORDS)] }])
  setlist('none', [])
  const state = { v: 2, sections: {}, capos: { s1: 2 } }
  overlays('ann', {
    settings: {
      chart_colours_dark:
        '{"annotation_tint":"#445566","annotation_private":"#1","annotation_shared":"#2","chord":"#3"}',
    },
    setlists: {
      old: {
        state: { ...state, annotations: { s1: [cue(WORDS)] }, later: 1 },
        local: [{ ...entry, annotations: [cue(WORDS)] }],
      },
      none: { state: { ...state, notes: { s1: [cue(WORDS)] } } },
    },
    songs: { s1: { notes: WORDS } },
  })
  overlays('bob', { settings: { zoom: '1' }, setlists: {}, songs: {} })
  activity('1', 'variant', {})
  activity('2', 'edit', { fields: ['title', 'variant', 'key'], title: 'variant' })
  activity('3', 'edit', { fields: ['title'], title: WORDS })
  activity('4', 'edit', { fields: 'variant' })

  const had = {
    setlists: rows('setlists'),
    overlays: rows('account_overlays'),
    all: rows('activity'),
  }
  const schema = () => sql.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all()
  const was = schema()
  sql.exec(read(THIS))

  const json = (text: unknown) => JSON.parse(String(text))
  assert.deepEqual(
    rows('setlists'),
    had.setlists.map(row => ({
      ...row,
      songs: JSON.stringify(json(row.songs).map(entryNow)),
    }))
  )
  assert.deepEqual(
    rows('account_overlays'),
    had.overlays.map(row => ({ ...row, body: JSON.stringify(overlaysNow(json(row.body))) }))
  )
  assert.deepEqual(
    rows('activity'),
    had.all.map(row => ({
      ...row,
      kind: row.kind === 'variant' ? 'version' : row.kind,
      summary: JSON.stringify(summaryNow(json(row.summary))),
    }))
  )
  const [old] = rows('setlists').filter(row => row.setlist_id === 'old')
  assert.deepEqual(json(old.songs)[0], { ...entry, cues: [cue(WORDS)] })
  assert.deepEqual(schema(), was)
  for (const table of ['setlists', 'account_overlays'])
    assert.throws(() => sql.exec(`UPDATE ${table} SET modified_at = 't'`), /stale_version/)

  // (and there is nothing to do a second time)
  const now = [rows('setlists'), rows('account_overlays'), rows('activity')]
  sql.exec(read(THIS))
  assert.deepEqual([rows('setlists'), rows('account_overlays'), rows('activity')], now)
})

test('what has a thing by both names is left as it is', () => {
  const { sql, setlist, overlays, rows } = before()
  setlist('both', [{ ...entry, annotations: [cue('a')], cues: [cue('b')] }])
  overlays('ann', {
    settings: {},
    setlists: { both: { state: { annotations: { s1: [cue('a')] }, cues: { s1: [cue('b')] } } } },
    songs: {},
  })
  overlays('bob', {
    settings: {},
    setlists: { both: { state: { annotations: { s1: [cue('a')] }, notes: { s1: [cue('b')] } } } },
    songs: {},
  })
  overlays('cat', {
    settings: { chart_colours_dark: '{"annotation_tint":"#1","cue_tint":"#2"}' },
    setlists: {},
    songs: {},
  })
  const had = [rows('setlists'), rows('account_overlays')]
  sql.exec(read(THIS))
  assert.deepEqual([rows('setlists'), rows('account_overlays')], had)
})
