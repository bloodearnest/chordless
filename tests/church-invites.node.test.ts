/**
 * An invitation to a church, onto one or more of its teams (docs/CHURCH_UI.md): one code, the teams a JSON array in the row of
 * `church_invites`. Made by an admin, looked up before anyone has signed in, joined once.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handleChurch } from '../worker/src/church.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
const NOW = new Date().toISOString()

/** A church with its first team, "St Mary Worship Team", and an admin; more teams are made by the test */
async function setup() {
  const { db, sql } = d1Db()
  const sent: { to: string; subject: string; text: string }[] = []
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    JWE_ENCRYPTION_KEY: key(),
    ASSETS: { fetch: async () => new Response() },
    EMAIL: {
      send: async (message: (typeof sent)[number]) => {
        sent.push(message)
        return { messageId: 'm' }
      },
    },
  } satisfies Env
  for (const id of ['admin', 'reader', 'guest', 'member', 'outsider'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, NOW)
  const call = async (who: string | null, method: string, path: string, body?: unknown) =>
    handleChurch(
      new Request(`https://chordless.test${path}`, {
        method,
        headers: who
          ? {
              Authorization: `Bearer ${await signAccessToken(
                { accountId: who, sessionId: 's', email: `${who}@example.com` },
                env
              )}`,
              'Content-Type': 'application/json',
            }
          : { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
  const json = async <T>(response: Response) => (await response.json()) as T
  const { id } = await json<{ id: string }>(
    await call('admin', 'POST', '/api/churches', { name: 'St Mary', country: 'GB', city: 'York' })
  )
  const team = async (name: string) =>
    (await json<{ id: string }>(await call('admin', 'POST', `/api/churches/${id}/teams`, { name })))
      .id
  const [first] = await json<{ id: string }[]>(
    await call('admin', 'GET', `/api/churches/${id}/teams`)
  )
  const youth = await team('Youth')
  const kids = await team('Kids')
  const member = (account: string, role: string) =>
    sql
      .prepare(
        'INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, ?, ?, ?)'
      )
      .run(id, account, role, NOW)
  member('reader', 'reader')
  const invite = (who: string | null, body: unknown, path = `/api/churches/${id}/invites`) =>
    call(who, 'POST', path, body)
  const followed = (account: string) =>
    (
      sql
        .prepare('SELECT space_id FROM followed_teams WHERE account_id = ? ORDER BY space_id')
        .all(account) as { space_id: string }[]
    ).map(row => row.space_id)
  const invites = () => sql.prepare('SELECT * FROM church_invites ORDER BY created_at').all()
  return {
    sql,
    sent,
    call,
    json,
    id,
    sunday: first.id,
    youth,
    kids,
    invite,
    followed,
    invites,
    member,
    env,
  }
}

test('one invitation names several teams, is emailed once with their names, and is looked up and joined as one', async () => {
  const t = await setup()
  const made = await t.json<{ code: string; emailed: boolean }>(
    await t.invite('admin', {
      email: 'Guest@Example.com',
      role: 'writer',
      teams: [t.youth, t.sunday],
    })
  )
  assert.equal(made.emailed, true)
  // (one invitation, one email, the teams in the order they were given)
  assert.equal(t.invites().length, 1)
  assert.equal(t.sent.length, 1)
  assert.equal(t.sent[0].to, 'guest@example.com')
  assert.equal(t.sent[0].subject, 'Join Youth and St Mary Worship Team on Chordless')
  assert.ok(t.sent[0].text.includes(`https://chordless.test/join/${made.code}`))
  assert.deepEqual(JSON.parse((t.invites()[0] as { teams: string }).teams), [t.youth, t.sunday])
  assert.match(String((t.invites()[0] as { emailed_at: string }).emailed_at), /^\d{4}-\d\d-\d\dT/)

  const found = await t.json<{
    teamId: string
    teamName: string
    teams: { id: string; name: string }[]
    churchName: string
  }>(await t.call(null, 'POST', '/api/church-invites/lookup', { code: made.code }))
  assert.deepEqual(found.teams, [
    { id: t.youth, name: 'Youth' },
    { id: t.sunday, name: 'St Mary Worship Team' },
  ])
  // (the first team, for a page from before there were several)
  assert.equal(found.teamId, t.youth)
  assert.equal(found.teamName, 'Youth')
  assert.equal(found.churchName, 'St Mary')

  const joined = await t.call('guest', 'POST', '/api/church-invites/join', { code: made.code })
  assert.equal(joined.status, 200)
  assert.deepEqual(await joined.json(), {
    churchId: t.id,
    teamId: t.youth,
    teams: [t.youth, t.sunday],
  })
  assert.deepEqual(t.followed('guest'), [t.youth, t.sunday].sort())
  assert.equal(
    t.sql.prepare('SELECT role FROM church_members WHERE account_id = ?').get('guest')?.role,
    'writer'
  )
  // (it was used up)
  assert.equal(t.invites().length, 0)
  assert.equal(
    (await t.call('outsider', 'POST', '/api/church-invites/join', { code: made.code })).status,
    404
  )
})

test('a team named with the code must be one of the invitation’s', async () => {
  const t = await setup()
  const made = await t.json<{ code: string }>(
    await t.invite('admin', { email: 'a@example.com', role: 'reader', teams: [t.youth] })
  )
  assert.equal(
    (
      await t.call('guest', 'POST', '/api/church-invites/join', {
        code: made.code,
        teamId: t.sunday,
      })
    ).status,
    404
  )
  assert.equal(t.invites().length, 1)
  const joined = await t.call('guest', 'POST', '/api/church-invites/join', {
    code: made.code,
    teamId: t.youth,
  })
  assert.equal(joined.status, 200)
  assert.deepEqual(t.followed('guest'), [t.youth])
})

test('only an admin of the church invites, and only onto live teams of it', async () => {
  const t = await setup()
  const body = { email: 'a@example.com', role: 'reader' }
  // (a reader, and someone who is not in the church, are told there is no such team)
  for (const who of ['reader', 'outsider'])
    assert.equal((await t.invite(who, { ...body, teams: [t.youth] })).status, 404, who)
  assert.equal((await t.invite(null, { ...body, teams: [t.youth] })).status, 401)
  // (one team that is not the church's, or has ended, spoils the whole invitation: nothing is made)
  const other = await t.json<{ id: string }>(
    await t.call('admin', 'POST', '/api/churches', { name: 'Other', country: 'GB', city: 'Hull' })
  )
  const [theirs] = await t.json<{ id: string }[]>(
    await t.call('admin', 'GET', `/api/churches/${other.id}/teams`)
  )
  assert.equal((await t.invite('admin', { ...body, teams: [t.youth, theirs.id] })).status, 404)
  assert.equal((await t.invite('admin', { ...body, teams: [t.youth, 'missing'] })).status, 404)
  assert.equal(
    (await t.call('admin', 'DELETE', `/api/churches/${t.id}/teams/${t.kids}`)).status,
    204
  )
  assert.equal((await t.invite('admin', { ...body, teams: [t.youth, t.kids] })).status, 404)
  assert.equal(t.invites().length, 0)
  assert.equal(t.sent.length, 0)
  // (and what is asked must be a list of teams, a few at most, and an address and a role)
  for (const teams of [
    undefined,
    [],
    'x',
    [1],
    [''],
    Array.from({ length: 51 }, (_, i) => `t${i}`),
  ])
    assert.equal((await t.invite('admin', { ...body, teams })).status, 400, JSON.stringify(teams))
  assert.equal(
    (await t.invite('admin', { email: 'nonsense', role: 'reader', teams: [t.youth] })).status,
    400
  )
  assert.equal(
    (await t.invite('admin', { email: 'a@example.com', role: 'god', teams: [t.youth] })).status,
    400
  )
  assert.equal((await t.call('admin', 'GET', `/api/churches/${t.id}/invites`)).status, 404)
})

test('a team named twice is on the invitation once', async () => {
  const t = await setup()
  assert.equal(
    (await t.invite('admin', { email: 'a@example.com', role: 'reader', teams: [t.youth, t.youth] }))
      .status,
    201
  )
  assert.deepEqual(JSON.parse((t.invites()[0] as { teams: string }).teams), [t.youth])
})

test('someone who is a member already is put on the teams, and keeps their role', async () => {
  const t = await setup()
  t.member('member', 'admin')
  const made = await t.json<{ code: string }>(
    await t.invite('admin', {
      email: 'member@example.com',
      role: 'reader',
      teams: [t.youth, t.sunday],
    })
  )
  const joined = await t.call('member', 'POST', '/api/church-invites/join', { code: made.code })
  assert.equal(joined.status, 200)
  assert.deepEqual(t.followed('member'), [t.youth, t.sunday].sort())
  assert.equal(
    t.sql.prepare('SELECT role FROM church_members WHERE account_id = ?').get('member')?.role,
    'admin'
  )
  assert.equal(t.invites().length, 0)
})

test('an admin invitation is for its address alone, and is not used up by someone else', async () => {
  const t = await setup()
  const made = await t.json<{ code: string }>(
    await t.invite('admin', { email: 'guest@example.com', role: 'admin', teams: [t.youth] })
  )
  assert.equal(
    (await t.call('outsider', 'POST', '/api/church-invites/join', { code: made.code })).status,
    403
  )
  assert.equal(t.invites().length, 1)
  assert.equal(
    (await t.call('guest', 'POST', '/api/church-invites/join', { code: made.code })).status,
    200
  )
})

test('a team that has ended since is left out, and an invitation with none left is not good', async () => {
  const t = await setup()
  const made = await t.json<{ code: string }>(
    await t.invite('admin', { email: 'a@example.com', role: 'reader', teams: [t.youth, t.kids] })
  )
  await t.call('admin', 'DELETE', `/api/churches/${t.id}/teams/${t.kids}`)
  const found = await t.json<{ teams: { id: string }[] }>(
    await t.call(null, 'POST', '/api/church-invites/lookup', { code: made.code })
  )
  assert.deepEqual(
    found.teams.map(team => team.id),
    [t.youth]
  )
  assert.equal(
    (await t.call('guest', 'POST', '/api/church-invites/join', { code: made.code })).status,
    200
  )
  assert.deepEqual(t.followed('guest'), [t.youth])

  const second = await t.json<{ code: string }>(
    await t.invite('admin', { email: 'b@example.com', role: 'reader', teams: [t.youth] })
  )
  await t.call('admin', 'DELETE', `/api/churches/${t.id}/teams/${t.youth}`)
  assert.equal(
    (await t.call(null, 'POST', '/api/church-invites/lookup', { code: second.code })).status,
    404
  )
  assert.equal(
    (await t.call('member', 'POST', '/api/church-invites/join', { code: second.code })).status,
    404
  )
})

test('an invitation that has run out is not good, and is deleted when the next is made', async () => {
  const t = await setup()
  const made = await t.json<{ code: string }>(
    await t.invite('admin', { email: 'a@example.com', role: 'reader', teams: [t.youth] })
  )
  t.sql.prepare('UPDATE church_invites SET expires_at = ?').run('2020-01-01T00:00:00.000Z')
  assert.equal(
    (await t.call(null, 'POST', '/api/church-invites/lookup', { code: made.code })).status,
    404
  )
  assert.equal(
    (await t.call('guest', 'POST', '/api/church-invites/join', { code: made.code })).status,
    404
  )
  assert.equal(t.invites().length, 1)
  await t.invite('admin', { email: 'b@example.com', role: 'reader', teams: [t.youth] })
  assert.deepEqual(
    (t.invites() as { email: string }[]).map(row => row.email),
    ['b@example.com']
  )
})

test('the route for one team still makes an invitation, of one team', async () => {
  const t = await setup()
  const made = await t.json<{ code: string }>(
    await t.invite(
      'admin',
      { email: 'a@example.com', role: 'reader' },
      `/api/churches/${t.id}/teams/${t.youth}/invites`
    )
  )
  assert.deepEqual(JSON.parse((t.invites()[0] as { teams: string }).teams), [t.youth])
  assert.equal(
    (await t.call('guest', 'POST', '/api/church-invites/join', { code: made.code })).status,
    200
  )
  assert.deepEqual(t.followed('guest'), [t.youth])
})

test('an address is mailed three invitations in an hour, however many teams each has, and the fourth is made but not mailed', async () => {
  const t = await setup()
  const results: boolean[] = []
  for (let i = 0; i < 4; i++) {
    const made = await t.json<{ emailed: boolean }>(
      await t.invite('admin', {
        email: 'busy@example.com',
        role: 'reader',
        teams: [t.youth, t.sunday],
      })
    )
    results.push(made.emailed)
  }
  // (counted in the new table: the limit is the one there always was)
  assert.deepEqual(results, [true, true, true, false])
  assert.equal(t.invites().length, 4)
  assert.equal(t.sent.length, 3)
})
