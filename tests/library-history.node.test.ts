import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setup } from './library-activity-setup.ts'
import { libraryRequest } from './library-request.ts'

const HISTORY = '/api/v2/libraries/lib/songs/s1/history'
type Entry = {
  id: string
  kind: string
  changedChart: boolean
  contentHash: string | null
  actor: { name: string | null; me: boolean } | null
  summary: Record<string, unknown>
}
type Song = { songUuid: string; version: number; contentHash: string; isDefault: boolean }

/** A song of three charts: imported as 'one', edited to 'two' (a baseline is made for the import, which came before the log), then 'three' */
async function threeCharts() {
  const harness = setup()
  const { meta, put, sql, call } = harness
  sql.exec("UPDATE accounts SET name = 'Wendy' WHERE account_id = 'writer'")
  await put('writer', 's1', null, meta, 'one')
  await put('writer', 's1', 1, { ...meta, title: 'Renamed' }, 'one')
  await put('writer', 's1', 2, { ...meta, title: 'Renamed' }, 'two')
  await put('writer', 's1', 3, { ...meta, title: 'Renamed' }, 'three')
  const list = async (account: string) =>
    (await (await call(libraryRequest, account, 'GET', HISTORY)).json()) as {
      entries: Entry[]
      mayRestore: boolean
      song: Song
    }
  return { ...harness, list }
}

test('every member reads the history, newest first, naming who; only an admin may restore', async () => {
  const { list } = await threeCharts()
  for (const account of ['reader', 'writer', 'admin']) {
    const { entries, mayRestore, song } = await list(account)
    assert.equal(mayRestore, account === 'admin')
    assert.equal(song.version, 4)
    // (the entry the song is at, is the newest one with its chart)
    assert.equal(entries[0].contentHash, song.contentHash)
    assert.deepEqual(
      entries.map(each => each.kind),
      ['edit', 'edit', 'rename', 'import']
    )
    // (the chart is compared and put back only where it changed: not at the rename)
    assert.deepEqual(
      entries.map(each => each.changedChart),
      [true, true, false, true]
    )
  }
  const { entries } = await list('writer')
  assert.deepEqual(entries[0].actor, { name: 'Wendy', me: true })
  assert.deepEqual((await list('admin')).entries[0].actor, { name: 'Wendy', me: false })
})

test('the history and a revision are not for outsiders, other songs or other libraries', async () => {
  const { call, list } = await threeCharts()
  const get = async (account: string, path: string) =>
    (await call(libraryRequest, account, 'GET', path)).status
  assert.equal(await get('outsider', HISTORY), 404)
  assert.equal(await get('admin', '/api/v2/libraries/lib/songs/nothing/history'), 404)
  assert.equal(await get('admin', '/api/v2/libraries/mine/songs/s1/history'), 404)
  const { entries } = await list('reader')
  assert.equal(await get('outsider', `${HISTORY}/${entries[0].id}`), 404)
  assert.equal(await get('reader', `${HISTORY}/${'0'.repeat(26)}`), 404)
})

test('an entry gives the chart as it left it', async () => {
  const { call, list, objects } = await threeCharts()
  const { entries } = await list('reader')
  const text = async (entry: Entry) =>
    (await (await call(libraryRequest, 'reader', 'GET', `${HISTORY}/${entry.id}`)).json()) as {
      chordpro: string
    }
  assert.equal((await text(entries[0])).chordpro, 'three')
  assert.equal((await text(entries[1])).chordpro, 'two')
  assert.equal((await text(entries[3])).chordpro, 'one')
  // (an object that has gone, or is not what its hash says, is not shown as the revision)
  for (const [path, value] of [...objects]) objects.set(path, `${value} `)
  assert.equal(
    (await call(libraryRequest, 'reader', 'GET', `${HISTORY}/${entries[0].id}`)).status,
    503
  )
})

test('an admin restores an earlier chart, as a new entry that can itself be undone', async () => {
  const { call, list, entries, sql } = await threeCharts()
  const before = (await list('admin')).entries
  const restore = (account: string, entry: Entry, body: unknown) =>
    call(libraryRequest, account, 'POST', `${HISTORY}/${entry.id}/restore`, body)
  // (not for a writer or reader, a stale version, or a bad body: none of them changes anything)
  assert.equal((await restore('writer', before[1], { baseVersion: 4 })).status, 403)
  assert.equal((await restore('reader', before[1], { baseVersion: 4 })).status, 403)
  assert.equal((await restore('admin', before[1], { baseVersion: 3 })).status, 409)
  assert.equal((await restore('admin', before[1], {})).status, 400)
  assert.equal(
    (await restore('admin', before[1], { baseVersion: 4, keepAsVariant: {} })).status,
    400
  )
  assert.equal((await list('admin')).song.version, 4)

  const done = await restore('admin', before[1], { baseVersion: 4 })
  assert.equal(done.status, 200)
  const { song } = (await done.json()) as { song: Song }
  assert.equal(song.version, 5)
  const afterwards = await list('admin')
  assert.equal(afterwards.entries[0].kind, 'revert')
  assert.equal(afterwards.entries[0].changedChart, true)
  assert.equal(afterwards.entries[0].summary.of, before[1].id)
  assert.equal(
    (
      (await (
        await call(libraryRequest, 'admin', 'GET', `${HISTORY}/${afterwards.entries[0].id}`)
      ).json()) as { chordpro: string }
    ).chordpro,
    'two'
  )
  // (the same again changes nothing, and the chart that was replaced is still there to put back)
  assert.equal((await restore('admin', before[1], { baseVersion: 5 })).status, 200)
  assert.equal((await list('admin')).song.version, 5)
  assert.equal((await restore('admin', before[0], { baseVersion: 5 })).status, 200)
  assert.equal((await list('admin')).song.version, 6)
  assert.equal(entries().filter(each => each.kind === 'revert').length, 2)
  assert.equal(
    sql.prepare("SELECT count(*) AS n FROM library_songs WHERE song_id = 'ccli-1'").get()?.n,
    1
  )
})

test('a restore can keep the current chart as a version of the song, in the same write', async () => {
  const { call, list, sql, entries, objects, meta, put } = await threeCharts()
  const before = (await list('admin')).entries
  const done = await call(libraryRequest, 'admin', 'POST', `${HISTORY}/${before[3].id}/restore`, {
    baseVersion: 4,
    keepAsVariant: { label: 'Edited by Wendy' },
  })
  assert.equal(done.status, 200)
  const { song, variant: version } = (await done.json()) as {
    song: Song
    variant: Song & { variantOf: string; variantLabel: string }
  }
  assert.equal(song.version, 5)
  assert.notEqual(version.songUuid, 's1')
  assert.equal(version.variantOf, 's1')
  assert.equal(version.variantLabel, 'Edited by Wendy')
  assert.equal(version.isDefault, false)
  assert.equal(version.version, 1)
  // (the version has the chart the song had, in an object of its own; the song has the old one)
  assert.notEqual(version.contentHash, song.contentHash)
  assert.ok(objects.has(`library/lib/songs/${version.songUuid}/${version.contentHash}.json`))
  const kinds = entries().filter(each => each.song === version.songUuid || each.kind === 'revert')
  assert.deepEqual(
    kinds.map(each => each.kind),
    ['revert', 'variant']
  )
  assert.equal(JSON.parse(kinds[0].summary).keptAs, version.songUuid)
  // (the version has a history of its own)
  const own = (await (
    await call(
      libraryRequest,
      'reader',
      'GET',
      `/api/v2/libraries/lib/songs/${version.songUuid}/history`
    )
  ).json()) as { entries: Entry[] }
  assert.deepEqual(
    own.entries.map(each => each.kind),
    ['variant']
  )
  // (one is kept for a song that is not the default, too: as a version of the default)
  const kept = { ...meta, isDefault: false, variantOf: 's1', variantLabel: 'Edited by Wendy' }
  assert.equal((await put('writer', version.songUuid, 1, kept, 'edited version')).status, 200)
  const second = await call(
    libraryRequest,
    'admin',
    'POST',
    `/api/v2/libraries/lib/songs/${version.songUuid}/history/${own.entries[0].id}/restore`,
    {
      baseVersion: 2,
      keepAsVariant: { label: 'Again' },
    }
  )
  assert.equal(second.status, 200)
  assert.equal(
    ((await second.json()) as { variant: { variantOf: string } }).variant.variantOf,
    's1'
  )
  assert.equal(sql.prepare('SELECT count(*) AS n FROM library_songs').get()?.n, 3)
})

test("a Personal library's owner restores their own song's chart, and nobody else's", async () => {
  const { meta, call, sql } = setup()
  const song = '/api/v2/libraries/mine/songs/m1'
  const put = (account: string, base: number | null, text: string) =>
    call(libraryRequest, account, 'PUT', song, {
      baseVersion: base,
      song: meta,
      bundle: { format: 1, chordpro: text, musicxml: null },
    })
  assert.equal((await put('writer', null, 'a')).status, 201)
  assert.equal((await put('writer', 1, 'b')).status, 200)
  const list = (await (await call(libraryRequest, 'writer', 'GET', `${song}/history`)).json()) as {
    entries: Entry[]
    mayRestore: boolean
  }
  assert.equal(list.mayRestore, true)
  const first = list.entries.at(-1) as Entry
  const path = `${song}/history/${first.id}/restore`
  assert.equal((await call(libraryRequest, 'admin', 'GET', `${song}/history`)).status, 404)
  assert.equal((await call(libraryRequest, 'admin', 'POST', path, { baseVersion: 2 })).status, 404)
  assert.equal((await call(libraryRequest, 'writer', 'POST', path, { baseVersion: 2 })).status, 200)
  assert.equal(
    sql.prepare("SELECT version FROM library_songs WHERE song_uuid = 'm1'").get()?.version,
    3
  )
})

test('an entry whose person has gone is listed without one, and a path or method that is not a route is refused', async () => {
  const { sql, list, call } = await threeCharts()
  sql.exec('UPDATE activity SET actor_account_id = NULL')
  assert.equal((await list('reader')).entries[0].actor, null)
  assert.equal((await call(libraryRequest, 'admin', 'POST', HISTORY, {})).status, 404)
  const { entries } = await list('reader')
  for (const method of ['DELETE', 'PUT'])
    assert.equal(
      (await call(libraryRequest, 'admin', method, `${HISTORY}/${entries[0].id}`)).status,
      404
    )
})

test('an entry with no chart cannot be shown or restored', async () => {
  const { sql, list, call } = await threeCharts()
  const { entries } = await list('admin')
  sql.prepare('UPDATE activity SET content_hash = NULL WHERE activity_id = ?').run(entries[1].id)
  assert.equal(
    (await call(libraryRequest, 'admin', 'GET', `${HISTORY}/${entries[1].id}`)).status,
    404
  )
  assert.equal(
    (
      await call(libraryRequest, 'admin', 'POST', `${HISTORY}/${entries[1].id}/restore`, {
        baseVersion: 4,
      })
    ).status,
    400
  )
})

test('a chart with a lead sheet is restored with its lead sheet noted, and one without clears it', async () => {
  const { meta, put, call, sql } = setup()
  await put('writer', 's1', null, meta, 'one', { musicxml: '<score-partwise/>' })
  await put('writer', 's1', 1, meta, 'two')
  const history = (await (await call(libraryRequest, 'admin', 'GET', HISTORY)).json()) as {
    entries: Entry[]
  }
  const hasScore = () =>
    sql.prepare("SELECT has_score AS n FROM library_songs WHERE song_uuid = 's1'").get()?.n
  assert.equal(hasScore(), 0)
  const restore = (entry: Entry, base: number) =>
    call(libraryRequest, 'admin', 'POST', `${HISTORY}/${entry.id}/restore`, {
      baseVersion: base,
    })
  assert.equal((await restore(history.entries[1], 2)).status, 200)
  assert.equal(hasScore(), 1)
  assert.equal((await restore(history.entries[0], 3)).status, 200)
  assert.equal(hasScore(), 0)
})

test('a version cannot be kept when the current chart cannot be read, and a song with none is restored without one', async () => {
  const { sql, list, call, objects } = await threeCharts()
  const { entries } = await list('admin')
  const keep = (base: number) =>
    call(libraryRequest, 'admin', 'POST', `${HISTORY}/${entries[3].id}/restore`, {
      baseVersion: base,
      keepAsVariant: { label: 'Kept' },
    })
  // (the object the song points at has gone, or is not what its hash says, or the song points at none)
  const key = sql.prepare("SELECT bundle_ref AS k FROM library_songs WHERE song_uuid = 's1'").get()
    ?.k as string
  const text = objects.get(key) as string
  objects.delete(key)
  assert.equal((await keep(4)).status, 503)
  objects.set(key, `${text} `)
  assert.equal((await keep(4)).status, 503)
  objects.set(key, text)
  sql.exec(
    "UPDATE library_songs SET bundle_ref = NULL, version = version + 1 WHERE song_uuid = 's1'"
  )
  assert.equal((await keep(5)).status, 503)
  sql.exec(
    "UPDATE library_songs SET content_hash = NULL, version = version + 1 WHERE song_uuid = 's1'"
  )
  const done = await keep(6)
  assert.equal(done.status, 200)
  const { variant: version } = (await done.json()) as { variant: { contentHash: string | null } }
  assert.equal(version.contentHash, null)
})

test('a restore that loses a race to another save, or to losing the admin, changes nothing', async () => {
  const { sql, list, call, hooks } = await threeCharts()
  const { entries } = await list('admin')
  const restore = () =>
    call(libraryRequest, 'admin', 'POST', `${HISTORY}/${entries[3].id}/restore`, {
      baseVersion: 4,
      keepAsVariant: { label: 'Kept' },
    })
  // (another device saves while the current chart is being copied: the restore is a conflict, and the version is not made)
  hooks.onPut = () => {
    sql.exec("UPDATE library_songs SET version = version + 1 WHERE song_uuid = 's1'")
    hooks.onPut = undefined
  }
  assert.equal((await restore()).status, 409)
  // (the person stops being an admin in the same moment)
  hooks.onPut = () => {
    sql.exec("UPDATE church_members SET role = 'reader' WHERE account_id = 'admin'")
    hooks.onPut = undefined
  }
  const lost = await call(libraryRequest, 'admin', 'POST', `${HISTORY}/${entries[3].id}/restore`, {
    baseVersion: 5,
    keepAsVariant: { label: 'Kept' },
  })
  assert.equal(lost.status, 403)
  assert.equal(sql.prepare('SELECT count(*) AS n FROM library_songs').get()?.n, 1)
  assert.equal(
    sql.prepare("SELECT count(*) AS n FROM activity WHERE kind IN ('revert', 'variant')").get()?.n,
    0
  )
})

test('two edits in the same millisecond leave only the winning chart in history', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { put, meta, hooks, entries, sql } = setup()
  try {
    await put('writer', 's1', null, meta, 'original')
    hooks.onPut = async () => {
      hooks.onPut = undefined
      assert.equal((await put('admin', 's1', 1, meta, 'winner')).status, 200)
    }
    assert.equal((await put('writer', 's1', 1, meta, 'loser')).status, 409)
    assert.deepEqual(
      entries().map(row => [row.version, row.actor]),
      [
        [1, 'writer'],
        [2, 'admin'],
      ]
    )
  } finally {
    sql.close()
  }
})

test('a conflicting restore in the same millisecond cannot keep a version', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { sql, list, call, hooks, put, meta } = await threeCharts()
  try {
    const { entries } = await list('admin')
    hooks.onPut = async () => {
      hooks.onPut = undefined
      assert.equal((await put('writer', 's1', 4, meta, 'winner')).status, 200)
    }
    const response = await call(
      libraryRequest,
      'admin',
      'POST',
      `${HISTORY}/${entries[3].id}/restore`,
      {
        baseVersion: 4,
        keepAsVariant: { label: 'Kept' },
      }
    )
    assert.equal(response.status, 409)
    assert.equal(sql.prepare('SELECT count(*) AS n FROM library_songs').get()?.n, 1)
    assert.deepEqual(
      (await list('admin')).entries.map(entry => entry.kind),
      ['edit', 'edit', 'edit', 'rename', 'import']
    )
  } finally {
    sql.close()
  }
})
