/**
 * What the Cloudflare D1 database has from before January 2027, by the names it was stored with (src/js/old-names.ts), is answered by those of now,
 * to every way of reading it, and is stored by them when it is next written.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runActivityDigests } from '../worker/src/activity-digest.ts'
import { contractRequest } from './contract-request.ts'
import { setup } from './library-activity-setup.ts'

const T = '2026-11-25T10:00:00.000Z'
const CUE = { id: 'c1', anchor: { kind: 'song' }, body: { kind: 'text', text: 'Slowly' } }
const ENTRY = {
  songUuid: 's1',
  songId: 'ccli-1',
  title: 'A song',
  ccli: '1',
  key: 'G',
  tempo: null,
  notes: '',
  extra: {},
}

/** A church and a person with a setlist each, and what the person keeps of them, as they were stored */
async function before() {
  const harness = setup()
  const { sql, put, meta } = harness
  const run = (text: string, ...values: (string | null)[]) => sql.prepare(text).run(...values)
  await put('writer', 's1', null, meta, 'one')
  run(
    `INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES ('mine', 's1', 'ccli-1', 'A song', 1, ?)`,
    T
  )
  run(
    `INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id) VALUES ('team', 'T', 'admin', 'a@example.com', ?, ?, 'church')`,
    T,
    T
  )
  for (const [id, team, account] of [
    ['team-set', 'team', null],
    ['my-set', null, 'writer'],
  ])
    run(
      `INSERT INTO setlists (setlist_id, space_id, account_id, date, time, type, name, songs, created_at, modified_at) VALUES (?, ?, ?, '2098-12-06', '', '', 'Sunday', ?, ?, ?)`,
      id,
      team,
      account,
      JSON.stringify([{ ...ENTRY, annotations: [CUE] }]),
      T,
      T
    )
  const overlays = {
    settings: { chart_colours_dark: '{"annotation_tint":"#445566"}' },
    setlists: {
      'my-set': {
        state: { v: 2, sections: {}, capos: {}, annotations: { s1: [CUE] } },
        local: [{ ...ENTRY, local: true, annotations: [CUE] }],
      },
      'team-set': { state: { v: 2, sections: {}, capos: {}, notes: { s1: [CUE] } } },
    },
    songs: {},
  }
  run(
    `INSERT INTO account_overlays (account_id, body, version, modified_at) VALUES ('writer', ?, 1, ?)`,
    JSON.stringify(overlays),
    T
  )
  const ask = async (who: string, method: string, path: string, body?: unknown) => {
    const response = await harness.call(contractRequest, who, method, path, body)
    assert.ok(response.ok, `${method} ${path}: ${response.status}`)
    return await response.json()
  }
  return { ...harness, ask }
}

const NOW = { ...ENTRY, cues: [CUE] }

test('a setlist has its cues, for a team, a person and who has a link to it', async () => {
  const { ask, sql } = await before()
  const team = (await ask('writer', 'GET', '/api/v2/teams/team/data')) as {
    setlists: { songs: unknown[] }[]
  }
  assert.deepEqual(team.setlists[0].songs, [NOW])
  const own = (await ask('writer', 'GET', '/api/v2/account/setlists')) as typeof team
  assert.deepEqual(own.setlists[0].songs, [NOW])
  const { shareId } = (await ask('writer', 'POST', '/api/v2/shares', {
    setlistId: 'my-set',
  })) as { shareId: string }
  const share = (await ask('writer', 'GET', `/api/v2/shares/${shareId}`)) as {
    setlist: { songs: unknown[] }
  }
  assert.deepEqual(share.setlist.songs, [NOW])

  // (and it is stored by the names of now when it is next saved)
  const [setlist] = own.setlists as unknown as { version: number }[]
  await ask('writer', 'POST', '/api/v2/account/setlists/batch', {
    ops: [
      { kind: 'setlist', op: 'put', id: 'my-set', baseVersion: setlist.version, record: setlist },
    ],
  })
  const stored = sql
    .prepare("SELECT songs, version FROM setlists WHERE setlist_id = 'my-set'")
    .get()
  assert.deepEqual(JSON.parse(String(stored?.songs)), [NOW])
  assert.equal(stored?.version, setlist.version + 1)
})

test('what a person keeps has its cues and colours', async () => {
  const { ask } = await before()
  const state = { v: 2, sections: {}, capos: {}, cues: { s1: [CUE] } }
  assert.deepEqual(await ask('writer', 'GET', '/api/v2/account/overlays'), {
    version: 1,
    body: {
      settings: { chart_colours_dark: '{"cue_tint":"#445566"}' },
      setlists: {
        'my-set': { state, local: [{ ...NOW, local: true }] },
        'team-set': { state },
      },
      songs: {},
    },
  })
})

test('the history of a song, the church’s feed and its daily email say that a version was added', async () => {
  const { ask, sql, put, meta, env } = await before()
  sql.exec(`UPDATE accounts SET name = 'Ada' WHERE account_id = 'admin'`)
  sql
    .prepare(
      "INSERT INTO account_emails (email, account_id, created_at) VALUES ('admin@example.com', 'admin', ?)"
    )
    .run(T)
  await ask('admin', 'PUT', '/api/v2/churches/church/activity/digest', { enabled: true })
  const other = { ...meta, title: 'Acoustic', isDefault: false, versionOf: 's1' }
  await put('writer', 's2', null, other, 'two')
  await put('writer', 's2', 1, { ...other, versionLabel: 'Acoustic' }, 'two')
  sql.exec("UPDATE activity SET kind = 'variant' WHERE kind = 'version'")
  sql.exec(
    `UPDATE activity SET summary = replace(summary, '"version"', '"variant"') WHERE song_uuid = 's2'`
  )
  const stored = sql
    .prepare("SELECT kind, summary FROM activity WHERE song_uuid = 's2' ORDER BY activity_id")
    .all()
  assert.deepEqual(
    stored.map(({ kind, summary }) => [kind, summary]),
    [
      ['variant', '{}'],
      ['edit', '{"fields":["variant"]}'],
    ]
  )

  const said = [
    ['edit', { fields: ['version'] }],
    ['version', {}],
  ]
  const kinds = (items: { kind: string; summary: unknown }[]) =>
    items.map(({ kind, summary }) => [kind, summary])
  const history = (await ask('admin', 'GET', '/api/v2/libraries/lib/songs/s2/history')) as {
    entries: { kind: string; summary: unknown; changedChart: boolean }[]
  }
  assert.deepEqual(kinds(history.entries), said)
  assert.deepEqual(
    history.entries.map(each => each.changedChart),
    [false, true]
  )
  const feed = async (query = '') =>
    (await ask('admin', 'GET', `/api/v2/churches/church/activity${query}`)) as {
      items: { kind: string; summary: unknown }[]
    }
  assert.deepEqual(kinds((await feed()).items).slice(0, 2), said)
  assert.deepEqual(kinds((await feed('?kinds=version')).items), [said[1]])

  const sent: { text: string }[] = []
  Object.assign(env, { EMAIL: { send: async (email: { text: string }) => void sent.push(email) } })
  await runActivityDigests(env, 'https://example.test')
  assert.match(sent[0]?.text ?? '', /Added \(1\)\n {2}Acoustic/)
})
