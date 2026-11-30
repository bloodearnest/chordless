/**
 * Setlists read from emails, held in D1 for the address they came from (worker/src/email-imports.ts): the account
 * with that address sees them, nobody else does, and they go after a week or once made.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ImportedSetlist } from '../src/js/email-setlist.ts'
import { handleEmailImports, holdImport, KEPT_FOR_MS } from '../worker/src/email-imports.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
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

function setUp() {
  const { db, sql, fail } = d1Db()
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    JWE_ENCRYPTION_KEY: key(),
    ASSETS: { fetch: async () => new Response() },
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
  const send = async (who: string | null, method: string, path: string, now?: () => Date) =>
    handleEmailImports(
      new Request(`https://example.test${path}`, {
        method,
        headers:
          who === null
            ? {}
            : {
                Authorization: `Bearer ${await signAccessToken({ accountId: who, sessionId: 's', email: `${who}@example.com` }, env)}`,
              },
      }),
      env,
      now
    )
  const list = async (who: string, now?: () => Date) => {
    const response = await send(who, 'GET', '/api/email-imports', now)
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
  const one = await send('me', 'GET', `/api/email-imports/${first}`)
  assert.equal(one.status, 200)
  const body = (await one.json()) as { id: string; setlist: ImportedSetlist }
  assert.equal(body.setlist.songs[0]?.key, 'G')

  // Another account cannot read or remove it
  assert.equal((await send('you', 'GET', `/api/email-imports/${first}`)).status, 404)
  await send('you', 'DELETE', `/api/email-imports/${first}`)
  assert.equal((await list('me')).length, 2)

  // Made: it goes
  assert.equal((await send('me', 'DELETE', `/api/email-imports/${first}`)).status, 200)
  assert.deepEqual(
    (await list('me')).map(each => each.id),
    [second]
  )
  assert.equal((await send('me', 'GET', `/api/email-imports/${first}`)).status, 404)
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
  const then = new Date('2026-11-01T10:00:00Z')
  await holdImport(db, 'me@example.com', setlist('Old'), then)
  const later = new Date(then.getTime() + KEPT_FOR_MS + 1)
  assert.equal((await list('me', () => later)).length, 0)
  await holdImport(db, 'me@example.com', setlist('New'), later)
  assert.deepEqual(
    (sql.prepare('SELECT body FROM email_imports').all() as { body: string }[]).map(
      row => (JSON.parse(row.body) as ImportedSetlist).name
    ),
    ['New']
  )
})

test('an address keeps only its newest twenty', async () => {
  const { db, list } = setUp()
  const start = Date.parse('2026-11-30T10:00:00Z')
  for (let n = 0; n < 22; n++)
    await holdImport(db, 'me@example.com', setlist(`${n}`), new Date(start + n))
  const names = (await list('me', () => new Date(start + 100))).map(each => each.name)
  assert.equal(names.length, 20)
  assert.equal(names.at(-1), '2', 'the two oldest went')
})

test('signed out, another kind of request, or no D1, is refused', async () => {
  const { send, env } = setUp()
  assert.equal((await send(null, 'GET', '/api/email-imports')).status, 401)
  assert.equal((await send('me', 'POST', '/api/email-imports')).status, 404)
  assert.equal((await send('me', 'GET', '/api/email-imports/not-an-id')).status, 404)
  const { DB: _, ...without } = env
  const response = await handleEmailImports(
    new Request('https://example.test/api/email-imports'),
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

test('a setlist too big to keep is refused', async () => {
  const { db } = setUp()
  const big = setlist('x'.repeat(300 * 1024))
  await assert.rejects(holdImport(db, 'me@example.com', big), /too big/)
})
