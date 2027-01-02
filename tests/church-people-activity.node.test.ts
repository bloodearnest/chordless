/** The church's people in its history (docs/LIBRARY_HISTORY.md, slice 5): invitations, joins, removals and leaving, written with the change */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { digestEmail } from '../worker/src/activity-digest.ts'
import type { Env } from '../worker/src/env.ts'
import { blankOldInviteAddresses, INVITE_ADDRESS_DAYS } from '../worker/src/library-activity.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { contractRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

interface Item {
  kind: string
  summary: { role?: string; email?: string; teams?: number }
  actor: { name: string | null; me: boolean } | null
  subject: { name: string | null; me: boolean } | null
  song: unknown
}

async function churchOfPeople() {
  const { db, sql } = d1Db()
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    ASSETS: { fetch: async () => new Response() },
  } satisfies Env
  const now = new Date().toISOString()
  for (const [id, name] of [
    ['admin', 'Alex'],
    ['guest', 'Jo'],
    ['member', 'Sam'],
  ])
    sql
      .prepare('INSERT INTO accounts (account_id, name, created_at) VALUES (?, ?, ?)')
      .run(id, name, now)
  const call = async (
    handler: typeof contractRequest,
    who: string,
    method: string,
    path: string,
    body?: unknown
  ) =>
    handler(
      new Request(`https://chordless.test${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: who, sessionId: 's', email: `${who}@example.com` }, env)}`,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.7',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
  const { id } = (await (
    await call(contractRequest, 'admin', 'POST', '/api/v2/churches', {
      name: 'St Mary',
      country: 'GB',
      city: 'York',
    })
  ).json()) as { id: string }
  const [team] = (await (
    await call(contractRequest, 'admin', 'GET', `/api/v2/churches/${id}/teams`)
  ).json()) as {
    id: string
  }[]
  const invite = async (email: string, role: string) =>
    (await (
      await call(
        contractRequest,
        'admin',
        'POST',
        `/api/v2/churches/${id}/teams/${team.id}/invites`,
        {
          email,
          role,
        }
      )
    ).json()) as { code: string }
  const join = async (who: string, code: string) =>
    call(contractRequest, who, 'POST', '/api/v2/church-invites/join', { code })
  const feed = async (who: string, query = '') =>
    (
      (await (
        await call(contractRequest, who, 'GET', `/api/v2/churches/${id}/activity${query}`)
      ).json()) as { items: Item[] }
    ).items
  const rows = () =>
    sql
      .prepare(
        'SELECT kind, actor_account_id AS actor, subject_account_id AS subject, library_id AS library, church_id AS church, summary FROM activity WHERE church_id IS NOT NULL ORDER BY activity_id'
      )
      .all() as {
      kind: string
      actor: string | null
      subject: string | null
      library: string | null
      church: string | null
      summary: string
    }[]
  return { sql, db, env, id, call, invite, join, feed, rows }
}

test('an invitation, a join, a removal and leaving are each an entry about the church, made with the change', async () => {
  const { id, call, invite, join, rows, sql } = await churchOfPeople()
  const { code } = await invite('guest@example.com', 'writer')
  assert.deepEqual(
    rows().map(row => [row.kind, row.actor, row.subject, row.church === id, row.library]),
    [['invited', 'admin', null, true, null]]
  )
  assert.deepEqual(JSON.parse(rows()[0].summary), {
    role: 'writer',
    teams: 1,
    email: 'guest@example.com',
  })
  assert.equal((await join('guest', code)).status, 200)
  assert.equal(rows()[1].kind, 'joined')
  assert.deepEqual([rows()[1].actor, rows()[1].subject], ['guest', 'guest'])
  assert.deepEqual(JSON.parse(rows()[1].summary), { role: 'writer' })
  // (the admin removes them: who did it, and who it was)
  assert.equal(
    (await call(contractRequest, 'admin', 'DELETE', `/api/v2/churches/${id}/members/guest`)).status,
    204
  )
  assert.deepEqual(
    [rows()[2].kind, rows()[2].actor, rows()[2].subject],
    ['removed', 'admin', 'guest']
  )
  assert.deepEqual(JSON.parse(rows()[2].summary), { role: 'writer' })
  // (a person who joins again and leaves of their own accord)
  const again = await invite('guest@example.com', 'reader')
  await join('guest', again.code)
  assert.equal(
    (await call(contractRequest, 'guest', 'DELETE', `/api/v2/churches/${id}/members/guest`)).status,
    204
  )
  assert.deepEqual(
    rows()
      .slice(3)
      .map(row => [row.kind, row.actor, row.subject]),
    [
      ['invited', 'admin', null],
      ['joined', 'guest', 'guest'],
      ['left', 'guest', 'guest'],
    ]
  )
  // (the last admin cannot leave, and a refusal leaves no entry; nor does a code that is used up, or a member joining again)
  const count = rows().length
  assert.equal(
    (await call(contractRequest, 'admin', 'DELETE', `/api/v2/churches/${id}/members/admin`)).status,
    409
  )
  assert.equal((await join('guest', code)).status, 404)
  assert.equal(rows().length, count)
  // (the entries go with the account's removal: a subject that is gone is none)
  sql.exec('PRAGMA foreign_keys = ON')
  sql.exec("DELETE FROM accounts WHERE account_id = 'guest'")
  // (the two invitations, which have none, and what was about this person)
  assert.equal(rows().filter(row => row.subject === null).length, 6)
})

test('everyone in the church sees the names of people, and only an admin sees an address', async () => {
  const { id, call, invite, join, feed } = await churchOfPeople()
  await join('member', (await invite('member@example.com', 'reader')).code)
  await invite('someone@example.com', 'writer')
  await call(contractRequest, 'admin', 'DELETE', `/api/v2/churches/${id}/members/member`)
  await join('guest', (await invite('guest@example.com', 'reader')).code)
  const asAdmin = await feed('admin')
  const asMember = await feed('guest')
  assert.deepEqual(
    asMember.map(item => [item.kind, item.actor?.name, item.subject?.name]),
    [
      ['joined', 'Jo', 'Jo'],
      ['invited', 'Alex', undefined],
      ['removed', 'Alex', 'Sam'],
      ['invited', 'Alex', undefined],
      ['joined', 'Sam', 'Sam'],
      ['invited', 'Alex', undefined],
    ]
  )
  assert.equal(asMember[0].subject?.me, true)
  assert.equal(asMember[0].actor?.me, true)
  assert.ok(asMember.every(item => item.song === null))
  // (an address: only the admin's)
  assert.ok(asMember.every(item => item.summary.email === undefined))
  assert.deepEqual(
    asAdmin.filter(item => item.kind === 'invited').map(item => item.summary.email),
    ['guest@example.com', 'someone@example.com', 'member@example.com']
  )
  // (it can be filtered to them, and counted as new)
  assert.deepEqual(
    (await feed('guest', '?kinds=removed,left')).map(item => item.kind),
    ['removed']
  )
})

test('an address stays in the history for a month, and is then taken out', async () => {
  const { sql, db, invite, rows } = await churchOfPeople()
  await invite('old@example.com', 'reader')
  await invite('new@example.com', 'reader')
  const month = INVITE_ADDRESS_DAYS * 24 * 60 * 60 * 1000
  const first = rows()[0]
  sql
    .prepare("UPDATE activity SET at = ? WHERE kind = 'invited' AND summary LIKE '%old@%'")
    .run(new Date(Date.now() - month - 60_000).toISOString())
  assert.equal(await blankOldInviteAddresses(db), 1)
  assert.deepEqual(JSON.parse(rows()[0].summary), { role: 'reader', teams: 1 })
  assert.equal(JSON.parse(rows()[1].summary).email, 'new@example.com')
  // (and again: nothing more to do)
  assert.equal(await blankOldInviteAddresses(db), 0)
  assert.ok(first)
})

test('the daily email counts people, and does not name them', () => {
  const email = digestEmail('https://chordless.test', { id: 'c', name: 'C' }, [
    { kind: 'invited', title: null, count: 1 },
    { kind: 'joined', title: null, count: 1 },
    { kind: 'joined', title: null, count: 1 },
    { kind: 'removed', title: null, count: 1 },
    { kind: 'left', title: null, count: 1 },
  ])
  assert.ok(email)
  assert.ok(
    email.text.includes(
      'People\n  1 person invited\n  2 people joined\n  1 person removed\n  1 person left'
    )
  )
  assert.equal(email.subject, 'C: 5 changes to the library')
})
