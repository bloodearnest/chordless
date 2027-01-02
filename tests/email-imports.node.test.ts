/**
 * Setlists read from emails, held in D1 for the address they came from (worker/src/email-imports.ts): the account
 * with that address sees them, nobody else does, and they go after a week or once made.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import type { ImportedSetlist } from '../src/js/import/email-setlist.ts'
import { chartsToHold, holdImport, KEPT_FOR_MS } from '../worker/src/email-imports.ts'
import type { Env } from '../worker/src/env.ts'
import { handleRequest } from '../worker/src/router.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { contractRequest, modelRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

const setlist = (name: string): ImportedSetlist => ({
  name,
  date: '2026-12-06',
  dateWarning: null,
  sentDate: '2026-11-30',
  orderFromList: true,
  leader: { name: 'Ann', email: 'ann@example.com' },
  songs: [
    {
      title: 'Alpha Song',
      titles: ['Alpha Song'],
      author: null,
      key: 'G',
      tempo: null,
      time: null,
      ccli: null,
      chartFilename: null,
      listed: '1. Alpha Song in G',
      notes: '',
    },
  ],
  unlisted: [],
})

function setUp(dispatch = contractRequest) {
  const { db, sql, fail } = d1Db()
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    ASSETS: { fetch: async () => new Response('asset') },
  } satisfies Env
  const at = new Date().toISOString()
  for (const id of ['me', 'you'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, at)
  const address = sql.prepare(
    'INSERT INTO account_emails (email, account_id, created_at) VALUES (?, ?, ?)'
  )
  address.run('me@example.com', 'me', at)
  address.run('me@work.example', 'me', at)
  address.run('you@example.com', 'you', at)
  const send = async (who: string | null, method: string, path: string) =>
    dispatch(
      new Request(`https://example.test${path}`, {
        method,
        headers:
          who === null
            ? {}
            : {
                Authorization: `Bearer ${await signAccessToken({ accountId: who, sessionId: 's', email: `${who}@example.com` }, env)}`,
              },
      }),
      env
    )
  const list = async (who: string) => {
    const response = await send(who, 'GET', '/api/v2/email-imports')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    return ((await response.json()) as { imports: { id: string; name: string; songs: number }[] })
      .imports
  }
  return { db, sql, env, send, list, fail }
}

test('an account sees what was sent from any of its addresses, and nobody else does', async () => {
  const { db, send, list } = setUp()
  const first = await holdImport(db, 'Me@Example.com', setlist('Sunday'))
  const second = await holdImport(db, 'me@work.example', setlist('Christmas'))
  await holdImport(db, 'you@example.com', setlist('Theirs'))
  await holdImport(db, 'nobody@example.com', setlist('No account yet'))

  assert.deepEqual(
    (await list('me')).map(each => [each.id, each.name, each.songs]),
    [
      [second, 'Christmas', 1],
      [first, 'Sunday', 1],
    ],
    'newest first'
  )
  const one = await send('me', 'GET', `/api/v2/email-imports/${first}`)
  assert.equal(one.status, 200)
  const body = (await one.json()) as { id: string; setlist: ImportedSetlist }
  assert.equal(body.setlist.songs[0]?.key, 'G')

  // Another account cannot read or remove it
  assert.equal((await send('you', 'GET', `/api/v2/email-imports/${first}`)).status, 404)
  await send('you', 'DELETE', `/api/v2/email-imports/${first}`)
  assert.equal((await list('me')).length, 2)

  // Made: it goes
  assert.equal((await send('me', 'DELETE', `/api/v2/email-imports/${first}`)).status, 200)
  assert.deepEqual(
    (await list('me')).map(each => each.id),
    [second]
  )
  assert.equal((await send('me', 'GET', `/api/v2/email-imports/${first}`)).status, 404)
})

test('an address that signs up later finds what it sent', async () => {
  const { db, sql, list } = setUp()
  await holdImport(db, 'new@example.com', setlist('Sunday'))
  sql
    .prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)')
    .run('new', new Date().toISOString())
  sql
    .prepare('INSERT INTO account_emails (email, account_id, created_at) VALUES (?, ?, ?)')
    .run('new@example.com', 'new', new Date().toISOString())
  assert.deepEqual(
    (await list('new')).map(each => each.name),
    ['Sunday']
  )
})

test('after a week it is not shown, and the next one held sweeps it away', async () => {
  const { db, sql, list } = setUp()
  const then = new Date(Date.now() - KEPT_FOR_MS - 1000)
  await holdImport(db, 'me@example.com', setlist('Old'), { now: then })
  const later = new Date(then.getTime() + KEPT_FOR_MS + 1)
  assert.equal((await list('me')).length, 0)
  await holdImport(db, 'me@example.com', setlist('New'), { now: later })
  assert.deepEqual(
    (sql.prepare('SELECT body FROM email_imports').all() as { body: string }[]).map(
      row => (JSON.parse(row.body) as ImportedSetlist).name
    ),
    ['New']
  )
})

test('an address keeps only its newest twenty', async () => {
  const { db, list } = setUp()
  const start = Date.now() - 1000
  for (let n = 0; n < 22; n++)
    await holdImport(db, 'me@example.com', setlist(`${n}`), {
      now: new Date(start + n),
    })
  const names = (await list('me')).map(each => each.name)
  assert.equal(names.length, 20)
  assert.equal(names.at(-1), '2', 'the two oldest went')
})

test('signed out, another kind of request, or no D1, is refused', async () => {
  const { send, env } = setUp()
  assert.equal((await send(null, 'GET', '/api/v2/email-imports')).status, 401)
  assert.equal((await send('me', 'POST', '/api/v2/email-imports')).status, 404)
  for (const suffix of [
    '/',
    '/not-an-id',
    '/01JXYZ0000000000000000000a',
    '/01JXYZ0000000000000000000A/other',
  ])
    assert.equal(
      await (
        await handleRequest(
          new Request(`https://example.test/api/v2/email-imports${suffix}`),
          env,
          {
            waitUntil() {},
          }
        )
      ).text(),
      'asset'
    )
  const { DB: _, ...without } = env
  const response = await contractRequest(
    new Request('https://example.test/api/v2/email-imports'),
    without
  )
  assert.equal(response.status, 503)
})

test('a row that is not a whole setlist is listed with what it has', async () => {
  const { sql, list } = setUp()
  sql
    .prepare(
      'INSERT INTO email_imports (sender_email, import_id, body, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      'me@example.com',
      '01JXYZ0000000000000000000A',
      '{}',
      '2026-11-30T10:00:00.000Z',
      '2999-01-01T00:00:00.000Z'
    )
  assert.deepEqual(await list('me'), [
    {
      id: '01JXYZ0000000000000000000A',
      receivedAt: '2026-11-30T10:00:00.000Z',
      name: '',
      date: '',
      songs: 0,
    },
  ])
})

const CHART = { filename: 'Alpha.pdf', chordpro: '{title: Alpha}\n[G]Alpha' }

test('the charts of a setlist are asked for by themselves, by whoever sent it', async () => {
  const { db, send, list } = setUp()
  const chartsOf = async (who: string, id: string) => {
    const response = await send(who, 'GET', `/api/v2/email-imports/${id}/charts`)
    return response.status === 200 ? await response.json() : response.status
  }
  const id = await holdImport(db, 'me@example.com', setlist('Sunday'), {
    key: 'k',
    charts: [CHART],
  })
  assert.deepEqual(await chartsOf('me', id), { charts: [CHART] })
  assert.equal(await chartsOf('you', id), 404)
  // (neither the list nor the setlist has them: an app from before them takes no answer it does not know)
  assert.equal((await list('me'))[0]?.songs, 1)
  const read = (await (await send('me', 'GET', `/api/v2/email-imports/${id}`)).json()) as {
    setlist: object
  }
  assert.deepEqual(read.setlist, { ...setlist('Sunday'), messageKey: 'k' })
  // One from before charts were kept, or with none
  const none = await holdImport(db, 'me@example.com', setlist('Christmas'))
  assert.deepEqual(await chartsOf('me', none), { charts: [] })
  // They go with it
  assert.equal((await send('me', 'DELETE', `/api/v2/email-imports/${id}`)).status, 200)
  assert.equal(await chartsOf('me', id), 404)
})

test('a setlist whose charts are too much to keep is held without them', async () => {
  const { db, sql } = setUp()
  const charts = [{ filename: 'a.pdf', chordpro: 'x'.repeat(300 * 1024) }]
  await holdImport(db, 'me@example.com', setlist('Sunday'), { charts })
  const { body } = sql.prepare('SELECT body FROM email_imports').get() as { body: string }
  assert.deepEqual(JSON.parse(body), setlist('Sunday'))
})

test('only the charts of the setlist’s songs are held, and none where two have one name', () => {
  const [song] = setlist('Sunday').songs
  assert.ok(song)
  const named = (chartFilename: string) => ({ ...song, chartFilename })
  const chart = (filename: string, chordpro?: string) => ({
    filename,
    title: '',
    key: null,
    tempo: null,
    time: null,
    ccli: null,
    ...(chordpro && { chordpro }),
  })
  const held = chartsToHold(
    { ...setlist('Sunday'), songs: [named('a.pdf'), named('b.pdf')], unlisted: [named('c.pdf')] },
    [
      chart('a.pdf', 'A'),
      chart('a.pdf', 'A'),
      chart('b.pdf', 'B'),
      chart('b.pdf', 'other B'),
      chart('c.pdf', 'C'),
      chart('d.pdf', 'D'),
      chart('a.pdf'),
    ]
  )
  assert.deepEqual(held, [
    { filename: 'a.pdf', chordpro: 'A' },
    { filename: 'c.pdf', chordpro: 'C' },
  ])
})

test('a setlist too big to keep is refused', async () => {
  const { db } = setUp()
  const big = setlist('x'.repeat(300 * 1024))
  await assert.rejects(holdImport(db, 'me@example.com', big), /too big/)
})

test("a church team's worship leader is found by the address of an import's leader, for its sender alone", async () => {
  const { db, sql, send } = setUp()
  const at = new Date().toISOString()
  for (const id of ['pat', 'ann', 'outsider'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, at)
  const address = sql.prepare(
    'INSERT INTO account_emails (email, account_id, created_at) VALUES (?, ?, ?)'
  )
  address.run('pat@example.com', 'pat', at)
  address.run('ann@example.com', 'ann', at)
  address.run('out@example.com', 'outsider', at)
  const church = (id: string) =>
    sql
      .prepare(
        "INSERT INTO churches (church_id, name, country, city, created_at, updated_at) VALUES (?, 'Church', 'GB', 'York', ?, ?)"
      )
      .run(id, at, at)
  church('c-one')
  church('c-two')
  const team = (id: string, churchId: string) =>
    sql
      .prepare(
        "INSERT INTO teams (space_id, name, owner_account_id, owner_email, created_at, updated_at, church_id) VALUES (?, 'Team', 'me', 'me@example.com', ?, ?, ?)"
      )
      .run(id, at, at, churchId)
  team('team-one', 'c-one')
  team('team-two', 'c-two')
  const member = sql.prepare(
    'INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, ?, ?, ?)'
  )
  member.run('c-one', 'me', 'reader', at)
  member.run('c-one', 'you', 'writer', at)
  member.run('c-one', 'pat', 'writer', at)
  member.run('c-one', 'ann', 'reader', at)
  member.run('c-two', 'outsider', 'admin', at)
  const leaderOf = async (who: string, id: string, team: string) => {
    const response = await send(who, 'GET', `/api/v2/email-imports/${id}/leader?team=${team}`)
    assert.equal(response.status, 200)
    return ((await response.json()) as { leaderId: string | null }).leaderId
  }
  const led = (email: string) => ({ ...setlist('Sunday'), leader: { name: 'p j', email } })

  // The address is the leader's, whatever the email calls them, and in any case
  const pats = await holdImport(db, 'me@example.com', led(' Pat@Example.com '))
  assert.equal(await leaderOf('me', pats, 'team-one'), 'pat')
  // Not one who leads; another church's; an address nobody has; no address at all
  assert.equal(
    await leaderOf(
      'me',
      await holdImport(db, 'me@example.com', led('ann@example.com')),
      'team-one'
    ),
    null
  )
  assert.equal(
    await leaderOf(
      'me',
      await holdImport(db, 'me@example.com', led('out@example.com')),
      'team-one'
    ),
    null
  )
  assert.equal(
    await leaderOf(
      'me',
      await holdImport(db, 'me@example.com', led('who@example.com')),
      'team-one'
    ),
    null
  )
  assert.equal(
    await leaderOf('me', await holdImport(db, 'me@example.com', led('')), 'team-one'),
    null
  )
  // A team of a church the person is not in, or no team
  assert.equal(await leaderOf('me', pats, 'team-two'), null)
  assert.equal(await leaderOf('me', pats, ''), null)
  const unasked = await send('me', 'GET', `/api/v2/email-imports/${pats}/leader`)
  assert.deepEqual(await unasked.json(), { leaderId: null })
  // Someone else's import: nothing, even for a member of the church
  assert.equal(await leaderOf('you', pats, 'team-one'), null)
  // An ended team
  sql.prepare("UPDATE teams SET ended_at = ? WHERE space_id = 'team-one'").run(at)
  assert.equal(await leaderOf('me', pats, 'team-one'), null)
})

test('email import paths authenticate unsupported methods and keep replies private', async () => {
  const { db, send } = setUp()
  const id = await holdImport(db, 'me@example.com', setlist('Sunday'))
  const item = `/api/v2/email-imports/${id}`
  for (const path of ['/api/v2/email-imports', item, `${item}/leader`]) {
    for (const method of ['HEAD', 'PATCH']) {
      assert.equal((await send(null, method, path)).status, 401)
      const response = await send('me', method, path)
      assert.equal(response.status, 404)
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
      assert.equal(response.headers.get('Vary'), 'Authorization')
    }
  }
  // The old dispatcher also accepts DELETE at the leader lookup URL.
  assert.equal((await send('me', 'DELETE', `${item}/leader`)).status, 200)
  assert.equal((await send('me', 'GET', item)).status, 404)
})

test('only unexpired imports from an account’s addresses can be read or removed', async () => {
  const account = fc.constantFrom('me', 'you')
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('me@example.com', 'me@work.example', 'you@example.com'),
      fc.string({ maxLength: 40 }),
      fc.boolean(),
      fc.array(fc.tuple(account, fc.boolean()), { minLength: 1, maxLength: 6 }),
      async (sender, name, expired, actions) => {
        const { db, sql, send, list } = setUp(modelRequest)
        try {
          const owner = sender === 'you@example.com' ? 'you' : 'me'
          const at = new Date(Date.now() - (expired ? KEPT_FOR_MS + 1000 : 0))
          const value = setlist(name)
          const id = await holdImport(db, sender, value, { now: at, key: 'key' })
          const path = `/api/v2/email-imports/${id}`
          let waiting = !expired
          for (const [who, remove] of actions) {
            const visible = waiting && who === owner
            const response = await send(who, 'GET', path)
            assert.equal(response.status, visible ? 200 : 404)
            assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
            if (visible)
              assert.deepEqual(await response.json(), {
                id,
                receivedAt: at.toISOString(),
                setlist: { ...value, messageKey: 'key' },
              })
            if (remove) {
              const result = await send(who, 'DELETE', path)
              assert.equal(result.status, 200)
              assert.deepEqual(await result.json(), { ok: true })
              if (visible) waiting = false
            }
            for (const viewer of ['me', 'you']) {
              assert.deepEqual(
                (await list(viewer)).map(row => row.id),
                waiting && viewer === owner ? [id] : []
              )
            }
          }
        } finally {
          sql.close()
        }
      }
    ),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261222),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 40),
    }
  )
})
