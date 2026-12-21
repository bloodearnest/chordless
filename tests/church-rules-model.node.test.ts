/**
 * A church's people, teams and invitations, as the Worker keeps them (`worker/src/church.ts`, over the real migrations on
 * SQLite), against a model of its rules written here, apart from the code. Several accounts do things at random: change
 * a member's role, remove one or leave, make, archive, restore, rename and delete teams, put people on teams and take them
 * off, invite (an admin's invitation to an address that is not theirs, too), cancel an invitation and join with one, and days
 * pass (an invitation is good for a week; the clock is Node's, mocked). Each
 * answer must be the one the model gives, and after each step what the church holds (its members and their roles, its
 * teams, who is on each, its invitations that are good) must be the model's. And whatever happens:
 * - a church always has an admin;
 * - only an admin's changes land (anyone may leave);
 * - everyone on a team is a member of the church.
 *
 * People are not synced from devices (a church's are changed on Chordless first, docs/CENTRAL_STORAGE.md), so this, and
 * not a model of devices, is their test (docs/PROPERTY_TESTS.md).
 *
 * Seeded; `CHORDLESS_FUZZ_RUNS` and `CHORDLESS_FUZZ_SEED` look further:
 *   CHORDLESS_FUZZ_RUNS=1000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/church-rules-model.node.test.ts
 */
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import fc from 'fast-check'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { contractRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 60),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261213),
}

type Role = 'admin' | 'writer' | 'reader'
const ACCOUNTS = ['ana', 'ben', 'cal', 'dee'] as const
type Account = (typeof ACCOUNTS)[number]
const emailOf = (account: string) => `${account}@example.com`
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

/** What the church holds, as the model has it */
interface Model {
  members: Map<string, Role>
  teams: Map<string, { archived: boolean }>
  /** Who is on each team */
  people: Map<string, Set<string>>
  /** The invitations kept, by the hash of the code, with when each runs out: good until then, and kept until the next is made */
  invites: Map<
    string,
    { code: string; role: Role; email: string; teams: string[]; expires: number }
  >
  /** The time now, as the mocked clock has it */
  now: number
}

type Action =
  | { do: 'role'; actor: Account; target: Account; role: Role | 'owner' }
  | { do: 'remove'; actor: Account; target: Account }
  | { do: 'make-team'; actor: Account }
  | { do: 'archive' | 'restore' | 'delete-team'; actor: Account; team: number }
  | { do: 'rename'; actor: Account; team: number }
  | { do: 'on-team' | 'off-team'; actor: Account; team: number; person: Account }
  | { do: 'invite'; actor: Account; role: Role; to: Account | 'eve'; teams: number[] }
  | { do: 'cancel'; actor: Account; invite: number }
  | { do: 'join'; actor: Account; invite: number }
  | { do: 'time'; days: number }

const actor = fc.constantFrom(...ACCOUNTS)
const team = fc.nat(3)
const role = fc.constantFrom<Role>('admin', 'writer', 'reader')
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ do: fc.constant('role' as const), actor, target: actor, role: fc.oneof({ weight: 9, arbitrary: role }, { weight: 1, arbitrary: fc.constant('owner' as const) }) }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constant('remove' as const), actor, target: actor }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('make-team' as const), actor }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constantFrom('archive' as const, 'restore' as const, 'delete-team' as const, 'rename' as const), actor, team }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constantFrom('on-team' as const, 'off-team' as const), actor, team, person: actor }) }, // biome-ignore format: one line
  { weight: 4, arbitrary: fc.record({ do: fc.constant('invite' as const), actor, role, to: fc.constantFrom(...ACCOUNTS, 'eve' as const), teams: fc.array(team, { minLength: 1, maxLength: 2 }) }) }, // biome-ignore format: one line
  {
    weight: 1,
    arbitrary: fc.record({ do: fc.constant('cancel' as const), actor, invite: fc.nat(4) }),
  },
  {
    weight: 4,
    arbitrary: fc.record({ do: fc.constant('join' as const), actor, invite: fc.nat(4) }),
  },
  // (a week to the millisecond is the moment an invitation runs out: neither good, nor yet gone)
  {
    weight: 1,
    arbitrary: fc.record({
      do: fc.constant('time' as const),
      days: fc.constantFrom(1, 3, 6, 7, 8),
    }),
  }
)

/** A small world of invitations: made, run out (a week to the millisecond, or past it), cancelled and joined */
const invitationArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ do: fc.constant('invite' as const), actor: fc.constantFrom<Account>('ana', 'cal'), role: fc.constantFrom<Role>('writer', 'reader'), to: fc.constantFrom('dee' as const), teams: fc.constant<number[]>([0]) }) }, // biome-ignore format: one line
  {
    weight: 2,
    arbitrary: fc.record({ do: fc.constant('time' as const), days: fc.constantFrom(6, 7, 8) }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('cancel' as const), actor: fc.constantFrom<Account>('ana', 'cal'), invite: fc.nat(2) }) }, // biome-ignore format: one line
  { weight: 2, arbitrary: fc.record({ do: fc.constant('join' as const), actor: fc.constantFrom<Account>('dee', 'ben'), invite: fc.nat(2) }) } // biome-ignore format: one line
)

const DAY = 24 * 60 * 60 * 1000
const WEEK = 7 * DAY

/** The Worker, with the accounts, and a church made by the first of them through it */
async function world() {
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
  for (const account of ACCOUNTS)
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(account, now)
  // (signed for each call: a sign-in is good for a quarter of an hour, and days pass)
  const token = (account: string) =>
    signAccessToken({ accountId: account, sessionId: account, email: emailOf(account) }, env)
  const call = async (account: string, method: string, path: string, body?: unknown) =>
    contractRequest(
      new Request(`https://chordless.test${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await token(account)}`,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
  const made = await call('ana', 'POST', '/api/churches', {
    name: 'St Mary',
    country: 'GB',
    city: 'York',
  })
  const { id: church } = (await made.json()) as { id: string }
  const first = (
    sql.prepare('SELECT space_id FROM teams WHERE church_id = ?').get(church) as {
      space_id: string
    }
  ).space_id
  // (a church with people in it: Ben joins as a writer and Cal as an admin, there are two teams, and Dee is not a member)
  const second = (
    (await (
      await call('ana', 'POST', `/api/churches/${church}/teams`, { name: 'Youth' })
    ).json()) as {
      id: string
    }
  ).id
  for (const [account, role, teams] of [
    ['ben', 'writer', [first]],
    ['cal', 'admin', [first, second]],
  ] as const) {
    const invited = await call('ana', 'POST', `/api/churches/${church}/invites`, {
      role,
      email: emailOf(account),
      teams,
    })
    const { code } = (await invited.json()) as { code: string }
    assert.equal((await call(account, 'POST', '/api/church-invites/join', { code })).status, 200)
  }
  const model: Model = {
    members: new Map<string, Role>([
      ['ana', 'admin'],
      ['ben', 'writer'],
      ['cal', 'admin'],
    ]),
    teams: new Map([
      [first, { archived: false }],
      [second, { archived: false }],
    ]),
    people: new Map([
      [first, new Set(['ana', 'ben', 'cal'])],
      [second, new Set(['cal'])],
    ]),
    invites: new Map(),
    now: Date.now(),
  }
  /** What the church holds now, read from D1 */
  const held = () => ({
    members: Object.fromEntries(
      (
        sql
          .prepare('SELECT account_id, role FROM church_members WHERE church_id = ?')
          .all(church) as {
          account_id: string
          role: string
        }[]
      ).map(row => [row.account_id, row.role])
    ),
    teams: Object.fromEntries(
      (
        sql.prepare('SELECT space_id, ended_at FROM teams WHERE church_id = ?').all(church) as {
          space_id: string
          ended_at: string | null
        }[]
      ).map(row => [row.space_id, row.ended_at !== null])
    ),
    people: Object.fromEntries(
      (
        sql.prepare('SELECT space_id FROM teams WHERE church_id = ?').all(church) as {
          space_id: string
        }[]
      ).map(row => [
        row.space_id,
        (
          sql
            .prepare('SELECT account_id FROM followed_teams WHERE space_id = ? ORDER BY account_id')
            .all(row.space_id) as { account_id: string }[]
        ).map(each => each.account_id),
      ])
    ),
    invites: Object.fromEntries(
      (
        sql
          .prepare(
            'SELECT id, role, email, teams FROM church_invites WHERE church_id = ? AND expires_at > ?'
          )
          .all(church, new Date().toISOString()) as {
          id: string
          role: string
          email: string
          teams: string
        }[]
      ).map(row => [
        row.id,
        { role: row.role, email: row.email, teams: JSON.parse(row.teams) as string[] },
      ])
    ),
  })
  return { call, church, model, held, teamIds: [first, second] }
}

/** The model's view of the same */
/** The invitations that are good now */
const good = (model: Model) => [...model.invites].filter(([, each]) => each.expires > model.now)

const expected = (model: Model) => ({
  members: Object.fromEntries(model.members),
  teams: Object.fromEntries([...model.teams].map(([id, each]) => [id, each.archived])),
  people: Object.fromEntries([...model.people].map(([id, each]) => [id, [...each].sort()])),
  invites: Object.fromEntries(
    good(model).map(([id, each]) => [id, { role: each.role, email: each.email, teams: each.teams }])
  ),
})

const otherAdmin = (model: Model, besides: string) =>
  [...model.members].some(([account, each]) => each === 'admin' && account !== besides)
const isAdmin = (model: Model, account: string) => model.members.get(account) === 'admin'
const live = (model: Model, team: string | undefined) =>
  team !== undefined && model.teams.get(team)?.archived === false

type World = Awaited<ReturnType<typeof world>>

/** Do it on the Worker, and say what the model says the answer is (and change the model as the Worker should have) */
async function step(
  w: World,
  action: Action,
  codes: string[]
): Promise<{ status: number; expect: number }> {
  const { model, call, church } = w
  if (action.do === 'time') {
    mock.timers.tick(action.days * DAY)
    model.now += action.days * DAY
    return { status: 0, expect: 0 }
  }
  const base = `/api/churches/${church}`
  const member = model.members.get(action.actor)
  const teamId = 'team' in action ? (w.teamIds[action.team % w.teamIds.length] as string) : ''

  if (action.do === 'role') {
    const response = await call(action.actor, 'PUT', `${base}/members/${action.target}`, {
      role: action.role,
    })
    const target = model.members.get(action.target)
    let expect = 204
    if (!member) expect = 404
    else if (member !== 'admin') expect = 403
    else if (!target) expect = 404
    else if (action.role === 'owner') expect = 400
    else if (target === 'admin' && action.role !== 'admin' && !otherAdmin(model, action.target))
      expect = 409
    if (expect === 204) model.members.set(action.target, action.role as Role)
    return { status: response.status, expect }
  }
  if (action.do === 'remove') {
    const response = await call(action.actor, 'DELETE', `${base}/members/${action.target}`)
    const leaving = action.actor === action.target
    const target = model.members.get(action.target)
    let expect = 204
    if (!member) expect = 404
    else if (member !== 'admin' && !leaving) expect = 403
    else if (!target) expect = 404
    else if (member === 'admin' && target === 'admin' && !otherAdmin(model, action.target))
      expect = 409
    if (expect === 204) {
      model.members.delete(action.target)
      for (const people of model.people.values()) people.delete(action.target)
    }
    return { status: response.status, expect }
  }
  if (action.do === 'make-team') {
    const response = await call(action.actor, 'POST', `${base}/teams`, {
      name: `Team ${w.teamIds.length}`,
    })
    const expect = !member ? 404 : member !== 'admin' ? 403 : 201
    if (response.status === 201) {
      const { id } = (await response.json()) as { id: string }
      w.teamIds.push(id)
      if (expect === 201) {
        model.teams.set(id, { archived: false })
        model.people.set(id, new Set())
      }
    }
    return { status: response.status, expect }
  }
  if (action.do === 'archive' || action.do === 'restore' || action.do === 'delete-team') {
    const response =
      action.do === 'delete-team'
        ? await call(action.actor, 'DELETE', `${base}/teams/${teamId}?permanent`)
        : await call(
            action.actor,
            action.do === 'archive' ? 'DELETE' : 'PUT',
            `${base}/teams/${teamId}`
          )
    const there = model.teams.get(teamId)
    let expect = 204
    if (!member) expect = 404
    else if (member !== 'admin') expect = 403
    else if (!there || (action.do === 'delete-team' && !there.archived)) expect = 404
    if (expect === 204 && there) {
      if (action.do === 'delete-team') {
        model.teams.delete(teamId)
        model.people.delete(teamId)
      } else there.archived = action.do === 'archive'
    }
    return { status: response.status, expect }
  }
  if (action.do === 'rename') {
    const response = await call(action.actor, 'PUT', `${base}/teams/${teamId}/name`, {
      name: 'Renamed',
    })
    return {
      status: response.status,
      expect: isAdmin(model, action.actor) && live(model, teamId) ? 204 : 404,
    }
  }
  if (action.do === 'on-team' || action.do === 'off-team') {
    const on = action.do === 'on-team'
    const response = await call(
      action.actor,
      on ? 'PUT' : 'DELETE',
      `${base}/teams/${teamId}/people/${action.person}`
    )
    let expect = 204
    if (!isAdmin(model, action.actor) || !live(model, teamId)) expect = 404
    else if (on && !model.members.has(action.person)) expect = 404
    if (expect === 204) {
      const people = model.people.get(teamId) as Set<string>
      if (on) people.add(action.person)
      else people.delete(action.person)
    }
    return { status: response.status, expect }
  }
  if (action.do === 'invite') {
    const teams = [
      ...new Set(action.teams.map(index => w.teamIds[index % w.teamIds.length] as string)),
    ]
    const email = emailOf(action.to)
    const response = await call(action.actor, 'POST', `${base}/invites`, {
      role: action.role,
      email,
      teams,
    })
    const expect =
      isAdmin(model, action.actor) && teams.every(each => live(model, each)) ? 201 : 404
    // (those that have run out go when the next is asked for, whether or not it is made)
    for (const [id, each] of model.invites) if (each.expires < model.now) model.invites.delete(id)
    if (response.status === 201) {
      const { code } = (await response.json()) as { code: string }
      codes.push(code)
      if (expect === 201)
        model.invites.set(await sha256Hex(code), {
          code,
          role: action.role,
          email,
          teams,
          expires: model.now + WEEK,
        })
    }
    return { status: response.status, expect }
  }
  if (action.do !== 'cancel' && action.do !== 'join') throw new Error(`Not an action: ${action.do}`)
  const code = codes[action.invite % Math.max(1, codes.length)] ?? 'ABCDEFGH'
  const hash = await sha256Hex(code)
  const kept = model.invites.get(hash)
  if (action.do === 'cancel') {
    const response = await call(action.actor, 'DELETE', `${base}/invites/${hash}`)
    // (one that has run out and is still kept can be cancelled: it is the row that goes)
    const expect = isAdmin(model, action.actor) && kept ? 204 : 404
    if (expect === 204) model.invites.delete(hash)
    return { status: response.status, expect }
  }
  const invite = kept && kept.expires > model.now ? kept : undefined
  const response = await call(action.actor, 'POST', '/api/church-invites/join', { code })
  const teams = invite?.teams.filter(each => live(model, each)) ?? []
  let expect = 200
  if (!invite || teams.length === 0) expect = 404
  else if (invite.role === 'admin' && invite.email !== emailOf(action.actor)) expect = 403
  if (expect === 200 && invite) {
    // (a member already keeps their role, and is put on the teams all the same)
    if (!model.members.has(action.actor)) model.members.set(action.actor, invite.role)
    for (const each of teams) model.people.get(each)?.add(action.actor)
    model.invites.delete(hash)
  }
  return { status: response.status, expect }
}

/** Do the actions on the Worker and the model, checking each answer and what the church holds after it */
async function run(actions: Action[]) {
  mock.timers.reset()
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-16T09:00:00.000Z') })
  const w = await world()
  const codes: string[] = []
  for (const [index, action] of actions.entries()) {
    const where = `step ${index}: ${JSON.stringify(action)}`
    const { status, expect } = await step(w, action, codes)
    if (action.do !== 'time') assert.equal(status, expect, `${where}: the answer`)
    assert.deepEqual(w.held(), expected(w.model), `${where}: what the church holds`)
    const held = w.held()
    assert.ok(Object.values(held.members).includes('admin'), `${where}: the church has an admin`)
    for (const people of Object.values(held.people))
      for (const person of people)
        assert.ok(person in held.members, `${where}: ${person} is on a team, and a member`)
  }
  mock.timers.reset()
}

test('a church’s people, teams and invitations follow its rules, whoever does what', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(actionArb, { minLength: 1, maxLength: 25 }), run),
    params
  )
})

test('an invitation is good for a week, and kept until the next is made: a small world of invitations', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(invitationArb, { minLength: 3, maxLength: 10 }), run),
    params
  )
})
