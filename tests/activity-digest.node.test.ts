import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DIGEST_SENDER, digestEmail, runActivityDigests } from '../worker/src/activity-digest.ts'
import type { EmailMessage } from '../worker/src/env.ts'
import { contractRequest } from './contract-request.ts'
import { setup } from './library-activity-setup.ts'

const DIGEST = '/api/v2/churches/church/activity/digest'
const ORIGIN = 'https://chordless.test'

/** The church with a writer who adds songs, and an admin who asked for the email (and has an address); `sent` is what was mailed */
async function church() {
  const harness = setup()
  const { sql, env, meta, put } = harness
  const sent: EmailMessage[] = []
  let sending: (() => void) | null = null
  env.EMAIL = {
    async send(message) {
      sending?.()
      sent.push(message)
      return { messageId: 'm' }
    },
  }
  sql.exec(
    "INSERT INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at) VALUES ('google', 'g-admin', 'admin', 'admin@example.com', 'x', '2026-12-01T00:00:00.000Z')"
  )
  sql.exec("INSERT INTO account_emails VALUES ('admin@example.com', 'admin', 'x')")
  const titled = (title: string) => ({ ...meta, title, songId: `id-${title}` })
  await put('writer', 's1', null, titled('Amazing Grace'), 'one')
  const turnOn = async () =>
    harness.call(contractRequest, 'admin', 'PUT', DIGEST, { enabled: true })
  const run = () => runActivityDigests(env, ORIGIN)
  const watermark = () =>
    sql
      .prepare("SELECT activity_digest_id AS n FROM church_members WHERE account_id = 'admin'")
      .get()?.n
  return {
    ...harness,
    sent,
    titled,
    turnOn,
    run,
    watermark,
    failWith(error: Error | null) {
      sending = error
        ? () => {
            throw error
          }
        : null
    },
  }
}

test('an email names the church, the kinds and the titles, and says how to turn it off', () => {
  const email = digestEmail(ORIGIN, { id: 'c 1', name: 'Grace\nChurch ' }, [
    { kind: 'import', title: 'Oceans', count: 1 },
    { kind: 'import', title: null, count: 12 },
    { kind: 'edit', title: 'Amazing Grace', count: 1 },
    { kind: 'rename', title: null, count: 1 },
    { kind: 'delete', title: 'Old Song', count: 1 },
    { kind: 'restore', title: 'Back Again', count: 1 },
  ])
  assert.ok(email)
  assert.equal(email.subject, 'Grace Church: 6 changes to the library')
  assert.match(email.text, /^6 changes to the library of Grace Church since the last summary\./)
  for (const expected of [
    'Added (2)\n  Oceans\n  12 songs, imported together',
    'Changed (2)\n  Amazing Grace\n  a song that is no longer here',
    'Deleted (1)\n  Old Song',
    'Restored (1)\n  Back Again',
    `${ORIGIN}/account/church/c%201/activity`,
    'turn it off on the church’s page',
  ])
    assert.ok(email.text.includes(expected), expected)
  assert.equal(digestEmail(ORIGIN, { id: 'c', name: 'C' }, []), null)
  assert.equal(
    digestEmail(ORIGIN, { id: 'c', name: 'C' }, [{ kind: 'edit', title: 'A', count: 1 }])?.subject,
    'C: a change to the library'
  )
  const many = digestEmail(
    ORIGIN,
    { id: 'c', name: 'C' },
    Array.from({ length: 25 }, (_, index) => ({ kind: 'edit', title: `S${index}`, count: 1 }))
  )
  assert.ok(many?.text.includes('S19\n  and 5 more'))
  assert.ok(!many?.text.includes('S20'))
})

test('only an admin turns the email on, from where it stands, and it can be turned off', async () => {
  const { call, sql, turnOn, watermark } = await church()
  const get = async (account: string) =>
    (await (await call(contractRequest, account, 'GET', DIGEST)).json()) as {
      enabled: boolean
      mayEnable: boolean
    }
  assert.deepEqual(await get('reader'), { enabled: false, mayEnable: false })
  assert.deepEqual(await get('admin'), { enabled: false, mayEnable: true })
  const put = (account: string, body: unknown) =>
    call(contractRequest, account, 'PUT', DIGEST, body)
  assert.equal((await put('reader', { enabled: true })).status, 403)
  assert.equal((await put('writer', { enabled: true })).status, 403)
  assert.equal((await put('outsider', { enabled: true })).status, 404)
  assert.equal((await put('admin', { enabled: 'yes' })).status, 400)
  assert.equal((await call(contractRequest, 'admin', 'POST', DIGEST, {})).status, 405)
  assert.equal((await turnOn()).status, 200)
  assert.deepEqual(await get('admin'), { enabled: true, mayEnable: true })
  // (it starts from the newest entry, so the first email is of what comes after)
  const newest = sql.prepare('SELECT max(activity_id) AS n FROM activity').get()?.n
  assert.equal(watermark(), newest)
  // (asked for again, it keeps its place; turned off and on, it starts again)
  sql.exec("UPDATE church_members SET activity_digest_id = NULL WHERE account_id = 'admin'")
  assert.equal((await turnOn()).status, 200)
  assert.equal(watermark(), null)
  assert.equal((await put('admin', { enabled: false })).status, 200)
  assert.deepEqual(await get('admin'), { enabled: false, mayEnable: true })
  assert.equal((await turnOn()).status, 200)
  assert.equal(watermark(), newest)
})

test('an admin who asked is mailed what came after, once, and not what they did themselves', async () => {
  const { put, titled, turnOn, run, sent, watermark, sql } = await church()
  await turnOn()
  // (nothing new: nothing sent)
  assert.deepEqual(await run(), { sent: 0, failed: 0 })
  assert.equal(sent.length, 0)
  await put('writer', 's2', null, titled('Oceans'), 'two')
  await put('writer', 's1', 1, titled('Amazing Grace'), 'edited')
  assert.deepEqual(await run(), { sent: 1, failed: 0 })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].to, 'admin@example.com')
  assert.deepEqual(sent[0].from, DIGEST_SENDER)
  assert.equal(sent[0].subject, 'Church: 2 changes to the library')
  assert.ok(sent[0].text.includes('Added (1)\n  Oceans'))
  assert.ok(sent[0].text.includes('Changed (1)\n  Amazing Grace'))
  assert.ok(!sent[0].text.includes('one') && !sent[0].text.includes('edited'), 'no chart text')
  const newest = sql.prepare('SELECT max(activity_id) AS n FROM activity').get()?.n
  assert.equal(watermark(), newest)
  // (the same again: nothing; and only the admin's own change: the place moves, and nothing is sent)
  assert.deepEqual(await run(), { sent: 0, failed: 0 })
  await put('admin', 's2', 1, titled('Oceans'), 'by the admin')
  assert.deepEqual(await run(), { sent: 0, failed: 0 })
  assert.equal(sent.length, 1)
  assert.equal(watermark(), sql.prepare('SELECT max(activity_id) AS n FROM activity').get()?.n)
})

test('an email that cannot be sent is sent again the next day, and what is logged is its code only', async () => {
  const { put, titled, turnOn, run, sent, watermark, failWith } = await church()
  await turnOn()
  const place = watermark()
  await put('writer', 's2', null, titled('Oceans'), 'two')
  const logged: unknown[][] = []
  const original = console.error
  console.error = (...args: unknown[]) => void logged.push(args)
  try {
    failWith(Object.assign(new Error('refused for admin@example.com'), { code: 'E_RATE' }))
    assert.deepEqual(await run(), { sent: 0, failed: 1 })
    assert.equal(watermark(), place)
    failWith(new Error('no code'))
    assert.deepEqual(await run(), { sent: 0, failed: 1 })
  } finally {
    console.error = original
  }
  assert.deepEqual(
    logged.map(each => each[1]),
    ['E_RATE', 'unknown']
  )
  assert.ok(!JSON.stringify(logged).includes('admin@example.com'))
  failWith(null)
  assert.deepEqual(await run(), { sent: 1, failed: 0 })
  assert.equal(sent.length, 1)
  assert.notEqual(watermark(), place)
})

test('nothing is sent to one who is not an admin now, has no address, or whose church has ended or who turned it off', async () => {
  const { put, titled, turnOn, run, sent, sql, env } = await church()
  await turnOn()
  await put('writer', 's2', null, titled('Oceans'), 'two')
  sql.exec("UPDATE church_members SET role = 'writer' WHERE account_id = 'admin'")
  assert.deepEqual(await run(), { sent: 0, failed: 0 })
  sql.exec("UPDATE church_members SET role = 'admin' WHERE account_id = 'admin'")
  sql.exec("UPDATE churches SET ended_at = '2026-12-01T00:00:00.000Z'")
  assert.deepEqual(await run(), { sent: 0, failed: 0 })
  sql.exec('UPDATE churches SET ended_at = NULL')
  sql.exec("UPDATE church_members SET activity_digest = 0 WHERE account_id = 'admin'")
  assert.deepEqual(await run(), { sent: 0, failed: 0 })
  sql.exec("UPDATE church_members SET activity_digest = 1 WHERE account_id = 'admin'")
  // (no address: it cannot be sent, and is tried again)
  sql.exec('DELETE FROM account_identities; DELETE FROM account_emails')
  assert.deepEqual(await run(), { sent: 0, failed: 1 })
  sql.exec(
    "INSERT INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at) VALUES ('google', 'g1', 'admin', 'old@example.com', 'x', '2026-01-01T00:00:00.000Z'), ('google', 'g2', 'admin', 'new@example.com', 'x', '2026-12-01T00:00:00.000Z')"
  )
  sql.exec(
    "INSERT INTO account_emails VALUES ('old@example.com', 'admin', 'x'), ('new@example.com', 'admin', 'y')"
  )
  // (the address they last signed in with)
  assert.deepEqual(await run(), { sent: 1, failed: 0 })
  assert.equal(sent[0].to, 'new@example.com')
  // (no email binding, or no database: nothing is done)
  await put(
    'writer',
    's2',
    1,
    {
      title: 'Oceans',
      songId: 'id-Oceans',
      ccli: '1',
      key: 'G',
      licence: null,
      isDefault: true,
      variantOf: null,
      variantLabel: '',
    },
    'three'
  )
  env.EMAIL = undefined
  assert.deepEqual(await run(), { sent: 0, failed: 1 })
  assert.deepEqual(await runActivityDigests({ ...env, DB: undefined }, ORIGIN), {
    sent: 0,
    failed: 0,
  })
})

test('it goes to a proved address only, whatever they last signed in with', async () => {
  const { put, titled, turnOn, run, sent, sql } = await church()
  await turnOn()
  await put('writer', 's2', null, titled('Oceans'), 'two')
  // (a newer login whose address nobody vouched for, and one whose address is proved to be another account's)
  sql.exec(
    "INSERT INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at) VALUES ('other', 'o1', 'admin', 'unproved@example.com', 'x', '2026-12-20T00:00:00.000Z'), ('other', 'o2', 'admin', 'writer@example.com', 'x', '2026-12-21T00:00:00.000Z')"
  )
  sql.exec("INSERT INTO account_emails VALUES ('writer@example.com', 'writer', 'x')")
  assert.deepEqual(await run(), { sent: 1, failed: 0 })
  assert.equal(sent[0].to, 'admin@example.com')
  // (a proved address that no login has now is still theirs)
  await put('writer', 's3', null, titled('Cornerstone'), 'three')
  sql.exec(
    "UPDATE account_emails SET email = 'proved@example.com' WHERE email = 'admin@example.com'"
  )
  assert.deepEqual(await run(), { sent: 1, failed: 0 })
  assert.equal(sent[1].to, 'proved@example.com')
  // (none proved: it is not sent, and is tried again)
  await put('writer', 's4', null, titled('Blessed Assurance'), 'four')
  sql.exec("DELETE FROM account_emails WHERE account_id = 'admin'")
  assert.deepEqual(await run(), { sent: 0, failed: 1 })
  assert.equal(sent.length, 2)
})

test('one church’s trouble does not stop the next, and the origin has a default', async () => {
  const { put, titled, turnOn, sent, env, sql } = await church()
  await turnOn()
  await put('writer', 's2', null, titled('Oceans'), 'two')
  const db = env.DB
  let breaking = true
  const failing = {
    ...env,
    DB: {
      prepare: (text: string) => {
        if (breaking && text.includes('max(activity_id) AS id')) {
          breaking = false
          throw new Error('D1 is down')
        }
        return (db as NonNullable<typeof db>).prepare(text)
      },
      batch: (statements: Parameters<NonNullable<typeof db>['batch']>[0]) =>
        (db as NonNullable<typeof db>).batch(statements),
    },
  }
  const logged: unknown[][] = []
  const original = console.error
  console.error = (...args: unknown[]) => void logged.push(args)
  try {
    assert.deepEqual(await runActivityDigests(failing), { sent: 0, failed: 1 })
    assert.deepEqual(await runActivityDigests(failing), { sent: 1, failed: 0 })
  } finally {
    console.error = original
  }
  assert.equal(logged.length, 1)
  assert.ok(sent[0].text.includes('https://chordless.app/account/church/church'))
  assert.ok(sql)
})
