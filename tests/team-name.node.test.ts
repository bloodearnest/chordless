/** An admin renames a team (church.ts, `PUT /api/churches/<id>/teams/<team>/name`) */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { contractRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

/** A church with an admin, a reader and a stranger, its first team, and another church with a team of its own */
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
  for (const id of ['admin', 'reader', 'stranger', 'other'])
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, now)
  const call = async (who: string, method: string, path: string, body?: unknown) =>
    contractRequest(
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
  const church = async (who: string, name: string) =>
    (
      (await (
        await call(who, 'POST', '/api/churches', {
          name,
          country: 'GB',
          city: 'York',
          licences: {},
        })
      ).json()) as { id: string }
    ).id
  const setup = async () => {
    const id = await church('admin', 'St Mary')
    sql
      .prepare(
        "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES (?, 'reader', 'reader', ?)"
      )
      .run(id, now)
    const teams = async (who = 'admin') =>
      (await (await call(who, 'GET', `/api/churches/${id}/teams`)).json()) as {
        id: string
        name: string
      }[]
    const [team] = await teams()
    const otherChurch = await church('other', 'St John')
    const [theirs] = (await (
      await call('other', 'GET', `/api/churches/${otherChurch}/teams`)
    ).json()) as { id: string }[]
    return { church: id, team: team.id, teams, theirs: theirs.id }
  }
  return { call, sql, setup }
}

test('a church admin renames a team, which every member then reads', async () => {
  const { call, setup } = rig()
  const { church, team, teams } = await setup()
  const path = `/api/churches/${church}/teams/${team}/name`
  assert.equal((await teams())[0].name, 'St Mary Worship Team')

  assert.equal((await call('admin', 'PUT', path, { name: '  Sunday Worship ' })).status, 204)
  assert.equal((await teams())[0].name, 'Sunday Worship')
  assert.equal((await teams('reader'))[0].name, 'Sunday Worship')
})

test('only an admin of the church renames a team, and only to a name', async () => {
  const { call, setup } = rig()
  const { church, team, teams } = await setup()
  const path = `/api/churches/${church}/teams/${team}/name`
  // (a reader, and someone who is not in the church, are told there is no such team)
  assert.equal((await call('reader', 'PUT', path, { name: 'Mine' })).status, 404)
  assert.equal((await call('stranger', 'PUT', path, { name: 'Mine' })).status, 404)
  for (const name of ['', '   ', 'x'.repeat(201), 'two\nlines', 7, null, undefined])
    assert.equal((await call('admin', 'PUT', path, { name })).status, 400, String(name))
  assert.equal((await call('admin', 'GET', path)).status, 404)
  assert.equal((await call('admin', 'POST', path, { name: 'Mine' })).status, 404)
  assert.equal((await teams())[0].name, 'St Mary Worship Team')
})

test('a team is not renamed when it is archived, is another church’s, or is not there', async () => {
  const { call, setup } = rig()
  const { church, team, theirs, teams } = await setup()
  const rename = (id: string) =>
    call('admin', 'PUT', `/api/churches/${church}/teams/${id}/name`, { name: 'Mine' })
  assert.equal((await rename('missing')).status, 404)
  // (a team of another church, named through this church's path)
  assert.equal((await rename(theirs)).status, 404)
  await call('admin', 'DELETE', `/api/churches/${church}/teams/${team}`)
  assert.equal((await rename(team)).status, 404)
  assert.equal((await teams())[0].name, 'St Mary Worship Team')
})
