import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { contractRequest } from './contract-request.ts'
import { setup } from './library-activity-setup.ts'

const FEED = '/api/v2/churches/church/activity'
const BATCH = '01KC0000000000000000000000'
interface Item {
  id: string
  kind: string
  count: number
  batch: string | null
  song: { uuid: string; songId: string; title: string; deleted: boolean } | null
  actor: { name: string | null; me: boolean } | null
  summary: { fields?: string[] }
}

/** Three songs of one import by the writer, an edit and a rename of the first, and an admin's delete of the second */
async function busyChurch() {
  const harness = setup()
  const { meta, put, patch, sql, call } = harness
  sql.exec("UPDATE accounts SET name = 'Wendy' WHERE account_id = 'writer'")
  const titled = (title: string) => ({ ...meta, title, songId: `id-${title}` })
  for (const [uuid, title] of [
    ['s1', 'Amazing Grace'],
    ['s2', 'Oceans'],
    ['s3', '100% Pure_Joy'],
  ])
    await put('writer', uuid, null, titled(title), `text of ${title}`, { batch: BATCH })
  await put('writer', 's1', 1, titled('Amazing Grace'), 'edited')
  await put('writer', 's1', 2, titled('Amazing grace'), 'edited')
  await patch('admin', 's2', true, 1)
  const feed = async (account: string, query = '') =>
    (await (await call(contractRequest, account, 'GET', `${FEED}${query}`)).json()) as {
      items: Item[]
      more: boolean
      seen: string | null
    }
  return { ...harness, feed }
}

test('every member reads the feed, newest first, a batch as one item, and no baseline', async () => {
  const { feed } = await busyChurch()
  for (const account of ['reader', 'writer', 'admin']) {
    const { items, more } = await feed(account)
    assert.equal(more, false)
    assert.deepEqual(
      items.map(each => [each.kind, each.song?.title]),
      [
        ['delete', 'Oceans'],
        ['rename', 'Amazing grace'],
        ['edit', 'Amazing grace'],
        ['import', '100% Pure_Joy'],
      ]
    )
  }
  const batch = (await feed('reader')).items[3]
  assert.equal(batch.count, 3)
  assert.equal(batch.batch, BATCH)
  assert.deepEqual((await feed('admin')).items[1].actor, { name: 'Wendy', me: false })
  assert.deepEqual((await feed('writer')).items[1].actor, { name: 'Wendy', me: true })
})

test('the feed is for the church’s members, and nothing else changes it', async () => {
  const { call, sql } = await busyChurch()
  for (const [account, path] of [
    ['outsider', FEED],
    ['admin', '/api/v2/churches/other/activity'],
    ['outsider', `${FEED}/new`],
    ['outsider', `${FEED}/batch/${BATCH}`],
  ])
    assert.equal((await call(contractRequest, account, 'GET', path)).status, 404, path)
  assert.equal((await call(contractRequest, 'admin', 'POST', FEED, {})).status, 405)
  assert.equal(
    (await contractRequest(new Request(`https://example.test${FEED}`), (await busyChurch()).env))
      .status,
    401
  )
  // (a church that has ended has no feed)
  sql.exec("UPDATE churches SET ended_at = '2026-12-01T00:00:00.000Z'")
  assert.equal((await call(contractRequest, 'admin', 'GET', FEED)).status, 404)
})

test('it pages back, and filters by kind, person and song', async () => {
  const { feed } = await busyChurch()
  const first = await feed('reader', '?limit=2')
  assert.equal(first.items.length, 2)
  assert.equal(first.more, true)
  const second = await feed('reader', `?limit=2&before=${first.items[1].id}`)
  assert.deepEqual(
    second.items.map(each => each.kind),
    ['edit', 'import']
  )
  assert.equal(second.more, false)
  assert.deepEqual(
    (await feed('reader', '?kinds=delete,restore')).items.map(each => each.kind),
    ['delete']
  )
  assert.deepEqual(
    (await feed('reader', '?kinds=edit,rename')).items.map(each => each.kind),
    ['rename', 'edit']
  )
  const admin = await feed('reader', '?person=admin')
  assert.deepEqual(
    admin.items.map(each => each.kind),
    ['delete']
  )
  assert.equal((await feed('reader', '?person=nobody')).items.length, 0)
  // (the words of a title, in any case, and a % or _ in the search is itself)
  assert.deepEqual(
    (await feed('reader', '?song=grace')).items.map(each => each.song?.title),
    ['Amazing grace', 'Amazing grace']
  )
  assert.deepEqual(
    (await feed('reader', '?song=100%25')).items.map(each => each.song?.title),
    ['100% Pure_Joy']
  )
  assert.equal((await feed('reader', '?song=%25')).items.length, 1)
  assert.equal((await feed('reader', '?song=_')).items.length, 1)
})

test('a fractional activity limit pages in whole items without gaps', async () => {
  const { feed, call } = await busyChurch()
  const all = await feed('reader')
  const first = await call(contractRequest, 'reader', 'GET', `${FEED}?limit=2.5`)
  assert.equal(first.status, 200)
  const page = (await first.json()) as typeof all
  assert.deepEqual(page.items, all.items.slice(0, 2))
  assert.equal(page.more, true)
  const next = await feed('reader', `?limit=2.5&before=${page.items[1].id}`)
  assert.deepEqual(next.items, all.items.slice(2))
  assert.equal(next.more, false)
})

test('repeating an activity kind does not change the filter or exhaust D1 parameters', async () => {
  const { feed } = await busyChurch()
  const kinds = Array(120).fill('edit,rename').join(',')
  assert.deepEqual(
    await feed('reader', `?kinds=${kinds}`),
    await feed('reader', '?kinds=edit,rename')
  )
})

test('a 40-character song search can contain multibyte text and literal wildcard characters', async () => {
  const { sql, feed } = await busyChurch()
  const search = '海%_\\'.repeat(10)
  sql
    .prepare('UPDATE library_songs SET title = ?, version = version + 1 WHERE song_uuid = ?')
    .run(`Song ${search}`, 's2')
  const result = await feed('reader', `?song=${encodeURIComponent(search)}`)
  assert.deepEqual(
    result.items.map(item => item.song?.uuid),
    ['s2']
  )
})

test('generated song filters match a literal substring of each title', async t => {
  const { feed, sql } = await busyChurch()
  t.after(() => sql.close())
  const title = 'Grace 海%_!'.repeat(5)
  sql
    .prepare('UPDATE library_songs SET title = ?, version = version + 1 WHERE song_uuid = ?')
    .run(title, 's2')
  const { items } = await feed('reader')
  const fragment = fc.integer({ min: 1, max: 40 }).map(length => title.slice(0, length))
  const search = fc.oneof(
    fragment,
    fc.constantFrom('GRACE', '_', '%', '海', 'x', '  ', 'oCeAnS'),
    fc.string({ maxLength: 40 })
  )
  await fc.assert(
    fc.asyncProperty(search, async value => {
      const needle = value.trim().replace(/[A-Z]/g, char => char.toLowerCase())
      const expected = items.filter(item => item.song?.title.toLowerCase().includes(needle))
      const page = await feed('reader', `?song=${encodeURIComponent(value)}`)
      assert.deepEqual(page.items, expected)
    }),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 40),
    }
  )
})

test('a bad query is refused, not run', async () => {
  const { call } = await busyChurch()
  for (const query of ['?before=nope', '?kinds=import,nonsense', `?song=${'x'.repeat(41)}`])
    assert.equal(
      (await call(contractRequest, 'reader', 'GET', `${FEED}${query}`)).status,
      400,
      query
    )
})

test('it counts what is new to this person since they read, not what they did themselves', async () => {
  const { call, feed, sql } = await busyChurch()
  const count = async (account: string) =>
    (
      (await (await call(contractRequest, account, 'GET', `${FEED}/new`)).json()) as {
        count: number
      }
    ).count
  // (four items: the import, an edit, a rename and a delete; the writer did the first three, the admin the delete)
  assert.equal(await count('reader'), 4)
  assert.equal(await count('writer'), 1)
  assert.equal(await count('admin'), 3)
  const { items } = await feed('reader')
  const mark = (account: string, entry: unknown) =>
    call(contractRequest, account, 'POST', `${FEED}/seen`, { entry })
  assert.equal((await mark('reader', items[1].id)).status, 200)
  assert.equal(await count('reader'), 1)
  // (what a person has read is theirs: the others' counts are as they were)
  assert.equal(await count('admin'), 3)
  assert.equal((await feed('reader')).seen, items[1].id)
  assert.equal((await feed('admin')).seen, null)
  assert.equal((await mark('reader', items[0].id)).status, 200)
  assert.equal(await count('reader'), 0)
  // (it only moves forward: a device that looks later at less changes nothing)
  const back = await mark('reader', items[3].id)
  assert.equal(((await back.json()) as { seen: string }).seen, items[0].id)
  assert.equal(await count('reader'), 0)
  assert.equal(
    sql
      .prepare("SELECT activity_seen_id AS n FROM church_members WHERE account_id = 'reader'")
      .get()?.n,
    items[0].id
  )
})

test('marking the feed read is for a member, with an entry of the church’s own', async () => {
  const { call, feed, sql } = await busyChurch()
  const mark = (account: string, entry: unknown, path = `${FEED}/seen`) =>
    call(contractRequest, account, 'POST', path, { entry })
  const [latest] = (await feed('reader')).items
  assert.equal((await mark('outsider', latest.id)).status, 404)
  assert.equal((await mark('reader', 'nope')).status, 400)
  assert.equal((await mark('reader', undefined)).status, 400)
  assert.equal((await mark('reader', '7ZZZZZZZZZZZZZZZZZZZZZZZZZ')).status, 404)
  assert.equal((await call(contractRequest, 'reader', 'GET', `${FEED}/seen`)).status, 405)
  assert.equal((await call(contractRequest, 'reader', 'POST', `${FEED}/new`, {})).status, 405)
  // (the person leaving takes it with them: and an entry that goes, with its library, clears it)
  assert.equal((await mark('reader', latest.id)).status, 200)
  sql.exec('PRAGMA foreign_keys = ON')
  sql.exec("DELETE FROM library_songs WHERE library_id = 'lib'")
  sql.exec("DELETE FROM activity WHERE library_id = 'lib'")
  assert.equal(
    sql
      .prepare("SELECT activity_seen_id AS n FROM church_members WHERE account_id = 'reader'")
      .get()?.n,
    null
  )
})

test('it names the songs of one import, and a deleted song as deleted', async () => {
  const { call, feed, sql } = await busyChurch()
  const batch = (await (
    await call(contractRequest, 'reader', 'GET', `${FEED}/batch/${BATCH}`)
  ).json()) as { songs: { uuid: string; title: string }[] }
  assert.deepEqual(
    batch.songs.map(each => each.title),
    ['100% Pure_Joy', 'Amazing grace', 'Oceans']
  )
  assert.equal((await feed('reader')).items[0].song?.deleted, true)
  // (a song that is gone altogether is still listed, with no title)
  sql.exec('PRAGMA foreign_keys = OFF')
  sql.exec("DELETE FROM library_songs WHERE song_uuid = 's2'")
  const gone = (await feed('reader')).items[0]
  assert.equal(gone.song?.title, null)
  assert.equal(gone.song?.deleted, false)
})

test('an entry with no song or no person is still an item', async () => {
  const { sql, feed } = await busyChurch()
  // (as an entry about the library itself would be, and one whose person has gone)
  sql.exec(
    "INSERT INTO activity (activity_id, library_id, kind, at, summary) VALUES ('7ZZZZZZZZZZZZZZZZZZZZZZZZZ', 'lib', 'edit', '2026-12-06T00:00:00.000Z', '{}')"
  )
  const [latest] = (await feed('reader')).items
  assert.equal(latest.song, null)
  assert.equal(latest.actor, null)
})

test('out-of-order reads only advance the caller’s activity position', async () => {
  const accounts = ['reader', 'writer', 'admin'] as const
  const steps = fc.array(
    fc.record({ who: fc.constantFrom(...accounts), index: fc.integer({ min: 0, max: 3 }) }),
    { minLength: 2, maxLength: 12 }
  )
  await fc.assert(
    fc.asyncProperty(steps, async actions => {
      const { feed, call, sql } = await busyChurch()
      try {
        const { items } = await feed('reader')
        // Newest first. The admin deleted a song after three actions by the writer.
        const actors = ['admin', 'writer', 'writer', 'writer']
        const unread = { reader: 4, writer: 4, admin: 4 }
        for (const { who, index } of actions) {
          const marked = await call(contractRequest, who, 'POST', `${FEED}/seen`, {
            entry: items[index].id,
          })
          unread[who] = Math.min(unread[who], index)
          assert.equal(marked.status, 200)
          assert.deepEqual(await marked.json(), { seen: items[unread[who]].id })
        }
        for (const who of accounts) {
          const count = await call(contractRequest, who, 'GET', `${FEED}/new`)
          assert.deepEqual(await count.json(), {
            count: actors.slice(0, unread[who]).filter(actor => actor !== who).length,
          })
          assert.equal((await feed(who)).seen, items[unread[who]]?.id ?? null)
        }
      } finally {
        sql.close()
      }
    }),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 40),
    }
  )
})
