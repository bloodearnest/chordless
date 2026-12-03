import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TEAM_COLOURS } from '../src/js/colour.ts'
import { handleChurch } from '../worker/src/church.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

/** A church with an admin, a reader and a stranger, and one team */
function rig() {
  const { db, sql } = d1Db()
  const env = {
    DB: db,
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
    JWE_ENCRYPTION_KEY: key(),
    ASSETS: { fetch: async () => new Response() },
  } satisfies Env
  const now = new Date().toISOString()
  for (const id of ['admin', 'reader', 'stranger'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, now)
  const call = async (who: string, method: string, path: string, body?: unknown) =>
    handleChurch(
      new Request(`https://chordless.test${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await signAccessToken({ accountId: who, sessionId: 's', email: `${who}@example.com` }, env)}`,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
  const setup = async () => {
    const { id } = (await (
      await call('admin', 'POST', '/api/churches', {
        name: 'St Mary',
        country: 'GB',
        city: 'York',
        licences: {},
      })
    ).json()) as { id: string }
    sql
      .prepare(
        "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, 'reader', 'reader', ?)"
      )
      .run(id, now)
    const teams = async (who = 'admin') =>
      (await (await call(who, 'GET', `/api/churches/${id}/teams`)).json()) as {
        id: string
        colour: string | null
      }[]
    const [team] = await teams()
    return { church: id, team: team.id, teams }
  }
  return { call, sql, setup }
}

test('a church admin chooses a team’s colour, which every member then reads', async () => {
  const { call, setup } = rig()
  const { church, team, teams } = await setup()
  const path = `/api/churches/${church}/teams/${team}/colour`
  assert.equal((await teams())[0].colour, TEAM_COLOURS[0])

  assert.equal((await call('admin', 'PUT', path, { colour: '#D0661F' })).status, 204)
  assert.equal((await teams())[0].colour, '#d0661f')
  assert.equal((await teams('reader'))[0].colour, '#d0661f')

  assert.equal((await call('admin', 'PUT', path, { colour: null })).status, 204)
  assert.equal((await teams())[0].colour, null)
})

test('only an admin of the church can choose a colour, and only a real one', async () => {
  const { call, setup } = rig()
  const { church, team, teams } = await setup()
  const path = `/api/churches/${church}/teams/${team}/colour`

  assert.equal((await call('reader', 'PUT', path, { colour: '#112233' })).status, 404)
  assert.equal((await call('stranger', 'PUT', path, { colour: '#112233' })).status, 404)
  for (const colour of ['red', '#abc', '#12345g', '', 7, undefined])
    assert.equal((await call('admin', 'PUT', path, { colour })).status, 400, String(colour))
  assert.equal((await call('admin', 'GET', path)).status, 404)
  assert.equal((await teams())[0].colour, TEAM_COLOURS[0])
})

test('a colour is not set on an archived team, or one that is not in the church', async () => {
  const { call, setup } = rig()
  const { church, team } = await setup()
  assert.equal(
    (
      await call('admin', 'PUT', `/api/churches/${church}/teams/missing/colour`, {
        colour: '#112233',
      })
    ).status,
    404
  )
  await call('admin', 'DELETE', `/api/churches/${church}/teams/${team}`)
  assert.equal(
    (
      await call('admin', 'PUT', `/api/churches/${church}/teams/${team}/colour`, {
        colour: '#112233',
      })
    ).status,
    404
  )
})

test('a team with no colour stays as it was, and a colour is never empty', () => {
  const { sql } = d1Db()
  const now = '2026-12-02T00:00:00.000Z'
  const insert = sql.prepare(
    "INSERT INTO teams (space_id, name, owner_email, owner_provider, owner_sub, created_at, updated_at, ended_at, colour) VALUES (?, 'T', 'a@example.com', 'p', 's', ?, ?, ?, ?)"
  )
  insert.run('old', now, now, now, null)
  assert.equal(sql.prepare("SELECT colour FROM teams WHERE space_id = 'old'").get()?.colour, null)
  insert.run('set', now, now, now, '#112233')
  assert.throws(() => insert.run('empty', now, now, now, ''))
})

test('a new team starts with the palette’s next colour that the church’s teams do not have', async () => {
  const { call, setup } = rig()
  const { church, team, teams } = await setup()
  // (the church's first team has the first colour)
  assert.equal((await teams())[0].colour, TEAM_COLOURS[0])
  assert.equal(
    (await call('admin', 'POST', `/api/churches/${church}/teams`, { name: 'Evening' })).status,
    201
  )
  assert.equal(
    (await call('admin', 'POST', `/api/churches/${church}/teams`, { name: 'Youth' })).status,
    201
  )
  const colours = (await teams()).map(each => each.colour)
  assert.deepEqual(new Set(colours).size, 3)
  assert.deepEqual(
    colours.slice().sort(),
    [TEAM_COLOURS[0], TEAM_COLOURS[1], TEAM_COLOURS[2]].slice().sort()
  )
  // (an admin's own choice is taken as taken, and the default goes round it)
  await call('admin', 'PUT', `/api/churches/${church}/teams/${team}/colour`, {
    colour: TEAM_COLOURS[3],
  })
  await call('admin', 'POST', `/api/churches/${church}/teams`, { name: 'Kids' })
  assert.equal((await teams()).filter(each => each.colour === TEAM_COLOURS[3]).length, 1)
})
