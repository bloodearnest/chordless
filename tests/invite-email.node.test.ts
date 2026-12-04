/** The email that invites someone (worker/src/invite-email.ts): what it says, and the limits that hold it back */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Env } from '../worker/src/env.ts'
import {
  inviteEmail,
  MAX_INVITES_PER_ADDRESS_PER_HOUR,
  sendInviteEmail,
} from '../worker/src/invite-email.ts'
import { d1Db } from './d1-db.ts'

const by = { provider: 'chordless', sub: 'a', email: 'ann@example.com' }
const input = (code: string, role: 'admin' | 'writer' | 'reader' = 'writer') => ({
  origin: 'https://chordless.test',
  spaceId: 'team-1',
  teamName: 'Sunday  Team',
  role,
  to: 'new@example.com',
  by,
  code,
})

test('says who invited, to what and as what, with the link; an admin invite is for its address alone', () => {
  const long = inviteEmail(input('A'.repeat(22), 'admin'))
  assert.equal(long.subject, 'Join Sunday Team on Chordless')
  assert.match(
    long.text,
    /ann@example.com invited you to join Sunday Team on Chordless as an admin/
  )
  assert.match(long.text, /\/join\/team-1\/A{22}/)
  assert.match(long.text, /only works with this address, new@example.com/)
  const short = inviteEmail(input('ABCD2345'))
  assert.match(short.text, /enter this invite code instead/)
  assert.match(short.text, /does not have to be new@example.com/)
})

const mailed = (over: Partial<Env> = {}) => {
  const { db } = d1Db()
  const sent: unknown[] = []
  const env = {
    DB: db,
    EMAIL: { send: async (message: unknown) => void sent.push(message) },
    ...over,
  } as unknown as Env
  return { env, sent, db }
}

test('is not sent where the Worker cannot send, is held back by the limits, and says when sending failed', async () => {
  assert.equal(await sendInviteEmail({} as Env, input('ABCD2345')), false)

  const ok = mailed()
  assert.equal(await sendInviteEmail(ok.env, input('ABCD2345')), true)
  assert.equal(ok.sent.length, 1)

  const byInviter = mailed({ EMAIL_LOGIN: { limit: async () => ({ success: false }) } } as never)
  assert.equal(await sendInviteEmail(byInviter.env, input('ABCD2345')), false)
  const overall = mailed({
    EMAIL_LOGIN_OVERALL: { limit: async () => ({ success: false }) },
  } as never)
  assert.equal(await sendInviteEmail(overall.env, input('ABCD2345')), false)

  // (a limit that cannot be asked is no reason to refuse)
  const broken = mailed({
    EMAIL_LOGIN: {
      limit: async () => {
        throw new Error('down')
      },
    },
  } as never)
  assert.equal(await sendInviteEmail(broken.env, input('ABCD2345')), true)

  const failing = mailed({
    EMAIL: {
      send: async () => {
        throw Object.assign(new Error('no'), { code: 'E_BAD' })
      },
    },
  } as never)
  assert.equal(await sendInviteEmail(failing.env, input('ABCD2345')), false)
})

test('holds back an address that has had too many invites in the hour', async () => {
  const { env, sent, db } = mailed()
  const now = new Date('2026-12-03T12:00:00Z')
  const at = new Date(now.getTime() - 60_000).toISOString()
  await db.batch([
    db
      .prepare(
        "INSERT INTO churches (church_id, name, country, city, licences, created_at, updated_at) VALUES ('c', 'C', 'GB', 'York', '{}', ?, ?)"
      )
      .bind(at, at),
    ...Array.from({ length: MAX_INVITES_PER_ADDRESS_PER_HOUR + 1 }, (_, n) =>
      db
        .prepare(
          "INSERT INTO church_invites (id, church_id, email, role, teams, created_by, created_at, expires_at) VALUES (?, 'c', 'new@example.com', 'reader', '[\"t\"]', 'x', ?, ?)"
        )
        .bind(`i${n}`, at, '2026-12-10T00:00:00Z')
    ),
  ])
  assert.equal(await sendInviteEmail(env, input('ABCD2345'), now), false)
  assert.equal(sent.length, 0)
})
