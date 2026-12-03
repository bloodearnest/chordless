/**
 * The team space API as the Worker serves it (worker/src/router.ts, team-context.ts): a Google ID
 * token is checked first, then the member's role in the space's state. The state is over a SQLite with the migrations
 * applied (d1-db.ts), and the ID tokens are signed with a key made here that stands in for Google's.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import * as jose from 'jose'
import type { Env } from '../worker/src/env.ts'
import { googleKind } from '../worker/src/google-address.ts'
import {
  googleProvider,
  type Identity,
  sessionProvider,
  UPDATE_REQUIRED,
} from '../worker/src/identity.ts'
import { handleRequest } from '../worker/src/router.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import type { TeamDeps } from '../worker/src/team-context.ts'
import { accountOf, TeamSpaceState } from '../worker/src/team-state.ts'
import { d1Db } from './d1-db.ts'

const ORIGIN = 'https://chordless.test'
const SPACE = 'space-aaaaaaaa'
const env0 = {
  GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'secret',
  JWE_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
  SESSION_SIGNING_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
}
const { publicKey, privateKey } = await jose.generateKeyPair('RS256', { extractable: true })
const jwk = { ...(await jose.exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
const keys = jose.createLocalJWKSet({ keys: [jwk] })

const ann: Identity = { provider: 'google', sub: 'g-ann', email: 'ann@example.com' }
const bob: Identity = { provider: 'google', sub: 'g-bob', email: 'bob@example.com' }
const cat: Identity = { provider: 'google', sub: 'g-cat', email: 'cat@example.com' }
const dan: Identity = { provider: 'google', sub: 'g-dan', email: 'dan@example.com' }
const eve: Identity = { provider: 'google', sub: 'g-eve', email: 'eve@example.com' }
const stranger: Identity = { provider: 'google', sub: 'g-fay', email: 'fay@example.com' }

/** A Google ID token for this person */
const idToken = ({ sub, email }: Identity) =>
  new jose.SignJWT({ email, email_verified: true })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer('https://accounts.google.com')
    .setAudience(env0.GOOGLE_CLIENT_ID)
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey)

/** The world: one made team space with an owner, a writer and a reader, and the Worker */
async function world() {
  const root = 'root-folder-ref'

  /** The database the spaces are in, and the live rooms (Durable Objects) asked for: a note of which names */
  const { db, sql, fail } = d1Db()
  const asked: string[] = []
  /** The sockets asked of the rooms (the room's own side of a live socket is tested in workerd) */
  const live: { space: string; request: Request }[] = []
  /** The accounts whose sockets the rooms were told to close: undefined for all of them */
  const dropped: { space: string; identity?: string }[] = []
  const teamRooms = {
    idFromName(name: string) {
      asked.push(name)
      return name
    },
    get(id: unknown) {
      const name = String(id)
      return {
        fetch: async (request: Request) => {
          live.push({ space: name, request })
          return new Response('socket', { status: 200 })
        },
        dropSockets: async (identity?: string) => void dropped.push({ space: name, identity }),
      }
    },
  }
  const room = new TeamSpaceState(db, SPACE)
  await room.create({ rootRef: root, name: 'Team', owner: ann })
  await room.setMember(bob, 'writer')
  await room.setMember(cat, 'reader')
  await room.setMember(dan, 'admin')
  asked.length = 0

  const env = {
    ...env0,
    ASSETS: { fetch: async () => new Response('assets') },
    DB: db,
    TEAM_ROOM: teamRooms,
  } satisfies Env
  const deps: TeamDeps = {
    providers: [googleProvider(env0, keys)],
  }
  const call = async (
    path: string,
    who: Identity | null | string,
    init: RequestInit = {},
    withEnv: Env = env,
    withDeps: TeamDeps | null = deps
  ) => {
    const headers = new Headers(init.headers)
    if (who) {
      headers.set('Authorization', `Bearer ${typeof who === 'string' ? who : await idToken(who)}`)
    }
    return handleRequest(
      new Request(path.startsWith('/') ? `${ORIGIN}${path}` : `${ORIGIN}/api/space/${path}`, {
        ...init,
        headers,
      }),
      withEnv,
      { waitUntil() {} },
      undefined,
      withDeps ?? undefined
    )
  }
  /** Rows of the database, as plain objects */
  const all = (query: string) =>
    sql
      .prepare(query)
      .all()
      .map(row => ({ ...row }))
  return {
    root,
    room,
    env,
    deps,
    asked,
    call,
    teamRooms,
    live,
    dropped,
    db,
    all,
    fail,
  }
}

const json = async (response: Response) => (await response.json()) as Record<string, unknown>
const send = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
})
const post = (body: unknown) => send('POST', body)

describe('the route', () => {
  test('says team spaces are not available where the Worker has no database', async () => {
    const { call, env } = await world()
    const { DB: _, ...without } = env
    const answer = await call(`${SPACE}/members`, ann, {}, without)
    assert.equal(answer.status, 503)
  })

  test('does not make an object for an id that is not one', async () => {
    const { call, asked } = await world()
    for (const id of ['x', 'has space', 'a'.repeat(65), '..%2Fetc']) {
      assert.equal((await call(`${id}/root`, ann)).status, 404, id)
    }
    assert.deepEqual(asked, [])
  })

  test('refuses a cross-origin request', async () => {
    const { call } = await world()
    const answer = await call(`${SPACE}/members`, ann, {
      headers: { Origin: 'https://evil.example' },
    })
    assert.equal(answer.status, 403)
  })

  test('is kept by nothing on the way', async () => {
    const { call } = await world()
    assert.equal((await call(`${SPACE}/members`, ann)).headers.get('Cache-Control'), 'no-store')
  })
})

describe('who is asking', () => {
  test('is checked first: no token, or one that is not Google’s, is a 401 and touches no object', async () => {
    const { call, asked } = await world()
    assert.equal((await call(`${SPACE}/members`, null)).status, 401)
    assert.equal((await call(`${SPACE}/members`, 'garbage')).status, 401)
    assert.deepEqual(asked, [])
  })

  test('is answered with the real providers when none are given', async () => {
    const { call, env } = await world()
    const answer = await call(`${SPACE}/members`, null, {}, env, null)
    assert.equal(answer.status, 401)
  })

  test('a signed-in stranger and a space that is not there get the same 403', async () => {
    const { call } = await world()
    const stranger403 = await call(`${SPACE}/members`, stranger)
    const unknown403 = await call('space-bbbbbbbb/root', ann)
    assert.equal(stranger403.status, 403)
    assert.equal(unknown403.status, 403)
    assert.deepEqual(await json(stranger403), await json(unknown403))
  })
})

describe('the spaces a person is in', () => {
  const list = async (
    call: Awaited<ReturnType<typeof world>>['call'],
    who: Identity | null | string
  ) => call('/api/spaces', who)

  test('are told to a device that has not set them up: the owner is given the folder, a member is not', async () => {
    const { call, root } = await world()
    const owner = await list(call, ann)
    assert.equal(owner.status, 200)
    assert.deepEqual(await owner.json(), [
      { spaceId: SPACE, name: 'Team', role: 'owner', rootRef: root },
    ])
    for (const [who, role] of [
      [bob, 'writer'],
      [cat, 'reader'],
      [dan, 'admin'],
    ] as const) {
      assert.deepEqual(await (await list(call, who)).json(), [
        { spaceId: SPACE, name: 'Team', role },
      ])
    }
  })

  test('are none for someone who is in none, and need a signed-in account', async () => {
    const { call } = await world()
    assert.deepEqual(await (await list(call, stranger)).json(), [])
    assert.equal((await list(call, null)).status, 401)
    assert.equal((await list(call, 'garbage')).status, 401)
  })

  test('are all of them, each with the person’s role in it, in the order they were made', async () => {
    const { call, db, root } = await world()
    const other = new TeamSpaceState(db, 'space-bbbbbbbb', { now: () => new Date('2099-01-01') })
    await other.create({ rootRef: 'folder-2', name: 'Events', owner: bob })
    await other.setMember(ann, 'reader')
    assert.deepEqual(await (await list(call, ann)).json(), [
      { spaceId: SPACE, name: 'Team', role: 'owner', rootRef: root },
      { spaceId: 'space-bbbbbbbb', name: 'Events', role: 'reader' },
    ])
    assert.deepEqual(await (await list(call, bob)).json(), [
      { spaceId: SPACE, name: 'Team', role: 'writer' },
      { spaceId: 'space-bbbbbbbb', name: 'Events', role: 'owner', rootRef: 'folder-2' },
    ])
  })

  test('leave out a space that is no longer shared, or that the person has left', async () => {
    const { call, room } = await world()
    await room.removeMember(cat)
    assert.deepEqual(await (await list(call, cat)).json(), [])
    assert.equal((await call(`/api/space/${SPACE}`, ann, { method: 'DELETE' })).status, 204)
    assert.deepEqual(await (await list(call, ann)).json(), [])
    assert.deepEqual(await (await list(call, bob)).json(), [])
  })
})

describe('joining', () => {
  const invite = async (
    w: Awaited<ReturnType<typeof world>>,
    role: string,
    email: string,
    who = ann
  ) =>
    (await json(await w.call(`${SPACE}/invites`, who, post({ role, email })))) as {
      code: string
      expiresAt: string
    }
  const join = (
    w: Awaited<ReturnType<typeof world>>,
    who: Identity | null,
    code: string,
    id = SPACE
  ) => w.call('/api/spaces/join', who, post({ spaceId: id, code }))

  test('is done with an invite’s code, once: the new member has the role it was made with', async () => {
    const w = await world()
    const { code } = await invite(w, 'writer', stranger.email)

    const joined = await join(w, stranger, code)
    assert.deepEqual(await json(joined), { spaceId: SPACE, role: 'writer' })
    const made = await w.call(`${SPACE}/licence`, stranger, send('PUT', { ccliLicence: '471102' }))
    assert.equal(made.status, 200)

    assert.equal((await join(w, eve, code)).status, 404, 'a used code is just not good')
  })

  test('says only that an invite is not valid, whatever the reason', async () => {
    const w = await world()
    const { code } = await invite(w, 'reader', eve.email)
    await join(w, eve, code)
    const reasons = [
      await join(w, stranger, code),
      await join(w, stranger, 'made-up'),
      await join(w, stranger, code, 'space-zzzzzzzz'),
      await join(w, stranger, code, 'no'),
      await w.call('/api/spaces/join', stranger, post({ spaceId: 1, code: 2 })),
    ]
    for (const answer of reasons) assert.equal(answer.status, 404)
    const bodies = await Promise.all(reasons.map(json))
    assert.ok(bodies.every(body => body.error === 'This invite is not valid'))
  })

  test('is for whoever has the code, when it is not for an admin: the address it was sent to is kept as theirs', async () => {
    const w = await world()
    const { code } = await invite(w, 'writer', eve.email)

    assert.deepEqual(await json(await join(w, stranger, code)), { spaceId: SPACE, role: 'writer' })
    assert.equal((await w.call(`${SPACE}/members`, stranger)).status, 200, 'a member')
    const members = (await (await w.call(`${SPACE}/members`, ann)).json()) as {
      email: string
      emails: string[]
    }[]
    assert.deepEqual(members.find(member => member.email === stranger.email)?.emails, [
      stranger.email,
      eve.email,
    ])
    assert.equal((await join(w, eve, code)).status, 404, 'used up')
    assert.deepEqual(
      w.all("SELECT kind, by_email, detail FROM team_events WHERE kind = 'joined_as_other'"),
      [
        {
          kind: 'joined_as_other',
          by_email: stranger.email,
          detail: JSON.stringify({ invitedAs: eve.email }),
        },
      ]
    )
  })

  test('is for the invited email only when it is for an admin: another account is told so, and the code stays good', async () => {
    const w = await world()
    const { code } = await invite(w, 'admin', eve.email)

    const turnedAway = await join(w, stranger, code)
    assert.equal(turnedAway.status, 403)
    assert.match(String((await json(turnedAway)).error), /different Google account/)
    assert.equal((await w.call(`${SPACE}/members`, stranger)).status, 403, 'not a member')

    assert.deepEqual(await json(await join(w, eve, code)), { spaceId: SPACE, role: 'admin' })
  })

  test('needs a sign-in', async () => {
    const w = await world()
    const { code } = await invite(w, 'reader', eve.email)
    assert.equal((await join(w, null, code)).status, 401)
  })

  test('is not done twice by someone already in: they keep their role and the code stays good', async () => {
    const w = await world()
    const { code } = await invite(w, 'reader', eve.email)
    assert.deepEqual(await json(await join(w, bob, code)), { spaceId: SPACE, role: 'writer' })
    assert.equal((await join(w, eve, code)).status, 200)
  })
})

describe('invites', () => {
  test('are listed for an admin, without their codes, and revoked by id', async () => {
    const w = await world()
    const made = await json(
      await w.call(`${SPACE}/invites`, ann, post({ role: 'reader', email: 'Eve@Example.com' }))
    )
    const listed = (await (await w.call(`${SPACE}/invites`, dan)).json()) as {
      id: string
      email: string
    }[]
    assert.equal(listed.length, 1)
    assert.equal(listed[0].email, 'eve@example.com', 'who it is for, in lower case')
    assert.ok(!JSON.stringify(listed).includes(String(made.code)))

    const gone = await w.call(`${SPACE}/invites/${listed[0].id}`, dan, send('DELETE'))
    assert.equal(gone.status, 204)
    const again = await w.call(`${SPACE}/invites/${listed[0].id}`, dan, send('DELETE'))
    assert.equal(again.status, 404)
    assert.equal(
      (await w.call('/api/spaces/join', eve, post({ spaceId: SPACE, code: made.code }))).status,
      404
    )
  })

  test('are for admins: a writer or a reader can neither list nor make them', async () => {
    const w = await world()
    for (const who of [bob, cat]) {
      assert.equal((await w.call(`${SPACE}/invites`, who)).status, 403)
      assert.equal(
        (await w.call(`${SPACE}/invites`, who, post({ role: 'reader', email: 'e@example.com' })))
          .status,
        403
      )
      assert.equal((await w.call(`${SPACE}/invites/ab12`, who, send('DELETE'))).status, 403)
    }
  })

  test('are made for a role below the maker’s: an admin cannot make an admin, the owner can', async () => {
    const w = await world()
    const email = 'eve@example.com'
    const status = async (who: Identity, body: unknown) =>
      (await w.call(`${SPACE}/invites`, who, post(body))).status
    assert.equal(await status(dan, { role: 'writer', email }), 200)
    assert.equal(await status(dan, { role: 'admin', email }), 403)
    assert.equal(await status(ann, { role: 'admin', email }), 200)
    assert.equal(await status(ann, { role: 'owner', email }), 400)
    assert.equal(await status(ann, { email }), 400)
  })

  test('are made for an email address, and nothing else', async () => {
    const w = await world()
    const status = async (body: unknown) =>
      (await w.call(`${SPACE}/invites`, ann, post(body))).status
    assert.equal(await status({ role: 'reader' }), 400, 'not an open invite')
    assert.equal(await status({ role: 'reader', email: 'not an email' }), 400)
    assert.equal(await status({ role: 'reader', email: 7 }), 400)
    assert.equal(await status({ role: 'reader', email: `${'a'.repeat(250)}@example.com` }), 400)
  })
})

describe('looking an invite up before signing in', () => {
  const invite = async (
    w: Awaited<ReturnType<typeof world>>,
    role: string,
    email: string
  ): Promise<string> =>
    ((await json(await w.call(`${SPACE}/invites`, ann, post({ role, email })))) as { code: string })
      .code
  const lookup = (w: Awaited<ReturnType<typeof world>>, body: unknown, withEnv?: Env) =>
    w.call('/api/spaces/invite', null, post(body), withEnv, {
      ...w.deps,
      dnsFetch: (async () => Response.json({ Status: 0, Answer: [] })) as never,
    })

  test('says what the invite is for to someone not signed in, and uses nothing up', async () => {
    const w = await world()
    const code = await invite(w, 'reader', 'Eve@Gmail.com')
    const answer = await lookup(w, { spaceId: SPACE, code })
    assert.equal(answer.status, 200)
    assert.equal(answer.headers.get('Cache-Control'), 'no-store')
    assert.deepEqual(await json(answer), {
      teamName: 'Team',
      role: 'reader',
      email: 'eve@gmail.com',
      google: 'gmail',
    })
    assert.equal((await lookup(w, { spaceId: SPACE, code })).status, 200, 'still good')
    assert.equal(
      (await w.call('/api/spaces/join', eve, post({ spaceId: SPACE, code }))).status,
      200
    )
    assert.equal((await lookup(w, { spaceId: SPACE, code })).status, 404, 'used up')
  })

  test('answers an unknown code, an old one and one for a space that ended the same, as not valid', async () => {
    const w = await world()
    const code = await invite(w, 'reader', eve.email)
    const bad = [
      { spaceId: SPACE, code: 'a'.repeat(22) },
      { spaceId: 'space-bbbbbbbb', code },
    ]
    for (const body of bad) {
      const answer = await lookup(w, body)
      assert.equal(answer.status, 404)
      assert.equal((await json(answer)).error, 'This invite is not valid')
    }
    assert.equal((await w.call(`${SPACE}/`, ann, send('DELETE'))).status, 204)
    assert.equal((await lookup(w, { spaceId: SPACE, code })).status, 404)
  })

  test('asks nothing of the database for a code or a space of the wrong shape', async () => {
    const w = await world()
    w.fail(true)
    for (const body of [
      { spaceId: SPACE, code: 'short' },
      { spaceId: 'no', code: 'a'.repeat(22) },
      { spaceId: SPACE, code: 7 },
      {},
    ]) {
      assert.equal((await lookup(w, body)).status, 404, JSON.stringify(body))
    }
    assert.equal((await w.call('/api/spaces/invite', null, send('GET'))).status, 404)
  })

  test('is limited by the sender: past the limit, a try is told to wait', async () => {
    const w = await world()
    const code = await invite(w, 'reader', eve.email)
    let tries = 0
    const limited = { ...w.env, INVITE_LOOKUP: { limit: async () => ({ success: ++tries <= 2 }) } }
    const statuses: number[] = []
    for (let i = 0; i < 3; i++) {
      statuses.push((await lookup(w, { spaceId: SPACE, code }, limited)).status)
    }
    assert.deepEqual(statuses, [200, 200, 429])
    // (a limit that cannot be asked is no reason to refuse)
    const broken = {
      ...w.env,
      INVITE_LOOKUP: {
        limit: async () => {
          throw new Error('down')
        },
      },
    }
    assert.equal((await lookup(w, { spaceId: SPACE, code }, broken)).status, 200)
  })

  test('says whether the address looks like a Google account', async () => {
    const w = await world()
    const kindOf = async (email: string, dns: typeof fetch) => {
      const code = await invite(w, 'reader', email)
      const answer = await w.call(
        '/api/spaces/invite',
        null,
        post({ spaceId: SPACE, code }),
        undefined,
        {
          ...w.deps,
          dnsFetch: dns,
        }
      )
      return (await json(answer)).google
    }
    const mx = (...hosts: string[]) =>
      (async () =>
        Response.json({
          Status: 0,
          Answer: hosts.map(host => ({ type: 15, data: `10 ${host}.` })),
        })) as never
    assert.equal(await kindOf('a@church.example', mx('aspmx.l.google.com')), 'workspace')
    assert.equal(await kindOf('b@church.example', mx('mail.protection.outlook.com')), 'other')
    assert.equal(
      await kindOf('c@church.example', (async () => new Response('', { status: 500 })) as never),
      'unknown'
    )
  })
})

describe('the Google address check', () => {
  const answer = (body: unknown, status = 200) =>
    (async () => Response.json(body, { status })) as never

  test('is certain of Gmail, and asks DNS nothing for it', async () => {
    const never = (async () => {
      throw new Error('asked')
    }) as never
    for (const email of ['a@gmail.com', ' B@GoogleMail.com ']) {
      assert.deepEqual(await googleKind(email, never), { kind: 'gmail', ms: 0 })
    }
  })

  test('takes a domain whose mail is Google’s for a Workspace one, and the rest as other', async () => {
    const ask = async (hosts: string[]) =>
      (
        await googleKind(
          'a@church.example',
          answer({ Status: 0, Answer: hosts.map(host => ({ type: 15, data: `5 ${host}` })) })
        )
      ).kind
    assert.equal(await ask(['alt1.aspmx.l.google.com.', 'smtp.google.com.']), 'workspace')
    assert.equal(await ask(['aspmx2.googlemail.com']), 'workspace')
    assert.equal(await ask(['church-example.mail.protection.outlook.com']), 'other')
    assert.equal(await ask(['notgoogle.com']), 'other', 'only google.com and googlemail.com')
    assert.equal(await ask([]), 'other', 'no mail records')
    // (an answer with no records at all, as for a domain that does not exist, and records that are not mail's)
    assert.equal((await googleKind('a@church.example', answer({ Status: 3 }))).kind, 'other')
    const notMail = answer({
      Status: 0,
      Answer: [{ type: 5, data: 'aspmx.l.google.com.' }, { type: 15 }],
    })
    assert.equal((await googleKind('a@church.example', notMail)).kind, 'other')
  })

  test('says nothing when it cannot tell, and asks nothing for what is not a domain', async () => {
    assert.equal((await googleKind('a@church.example', answer({}, 503))).kind, 'unknown')
    const broken = (async () => {
      throw new Error('timeout')
    }) as never
    assert.equal((await googleKind('a@church.example', broken)).kind, 'unknown')
    assert.deepEqual(await googleKind('nobody', broken), { kind: 'other', ms: 0 })
    assert.deepEqual(await googleKind('a@bad domain.example', broken), { kind: 'other', ms: 0 })
  })
})

describe('looking after the people', () => {
  const members = async (w: Awaited<ReturnType<typeof world>>) =>
    (await (await w.call(`${SPACE}/members`, ann)).json()) as { email: string; role: string }[]

  test('the members are the space’s own list, with the owner first', async () => {
    const w = await world()
    assert.deepEqual(await members(w), [
      { email: 'ann@example.com', emails: ['ann@example.com'], role: 'owner' },
      { email: 'bob@example.com', emails: ['bob@example.com'], role: 'writer' },
      { email: 'cat@example.com', emails: ['cat@example.com'], role: 'reader' },
      { email: 'dan@example.com', emails: ['dan@example.com'], role: 'admin' },
    ])
  })

  test('an admin changes a writer’s or reader’s role, and the new role is what they can do', async () => {
    const w = await world()
    const write = () => w.call(`${SPACE}/licence`, cat, send('PUT', { ccliLicence: '471102' }))
    assert.equal((await write()).status, 403)
    const changed = await w.call(
      `${SPACE}/members/cat%40example.com`,
      dan,
      send('PUT', { role: 'writer' })
    )
    assert.equal(changed.status, 204)
    assert.equal((await write()).status, 200)
  })

  test('an admin removes a reader, who is then a stranger', async () => {
    const w = await world()
    assert.equal(
      (await w.call(`${SPACE}/members/CAT@example.com`, dan, send('DELETE'))).status,
      204
    )
    assert.equal((await w.call(`${SPACE}/members`, cat)).status, 403)
  })

  test('only a higher role acts on a role: not an admin on an admin or the owner, not for a higher role', async () => {
    const w = await world()
    await w.room.setMember(eve, 'admin')
    const attempts: [string, Identity, string, unknown?][] = [
      ['eve%40example.com', dan, 'PUT', { role: 'reader' }],
      ['eve%40example.com', dan, 'DELETE'],
      ['ann%40example.com', dan, 'DELETE'],
      ['bob%40example.com', dan, 'PUT', { role: 'admin' }],
      ['ann%40example.com', ann, 'DELETE'],
    ]
    for (const [email, who, method, body] of attempts) {
      const answer = await w.call(`${SPACE}/members/${email}`, who, send(method, body))
      assert.equal(answer.status, 403, `${who.sub} ${method} ${email}`)
    }
    assert.equal(
      (await w.call(`${SPACE}/members/eve%40example.com`, ann, send('PUT', { role: 'reader' })))
        .status,
      204
    )
  })

  test('a member who is not there, or a role that is not one, is refused', async () => {
    const w = await world()
    assert.equal(
      (await w.call(`${SPACE}/members/nobody%40example.com`, dan, send('DELETE'))).status,
      404
    )
    assert.equal(
      (await w.call(`${SPACE}/members/bob%40example.com`, dan, send('PUT', { role: 'owner' })))
        .status,
      400
    )
  })

  test('a writer or reader cannot look after people', async () => {
    const w = await world()
    for (const who of [bob, cat]) {
      const answer = await w.call(`${SPACE}/members/cat%40example.com`, who, send('DELETE'))
      assert.equal(answer.status, 403)
    }
  })

  test('a member leaves; the owner cannot, they end sharing', async () => {
    const w = await world()
    assert.equal((await w.call(`${SPACE}/leave`, bob, send('POST'))).status, 204)
    assert.equal((await w.call(`${SPACE}/members`, bob)).status, 403)
    const owner = await w.call(`${SPACE}/leave`, ann, send('POST'))
    assert.equal(owner.status, 400)
    assert.equal((await w.call(`${SPACE}/members`, ann)).status, 200)
  })

  test('a stranger can do none of it, and a route that is not one is a 404', async () => {
    const w = await world()
    assert.equal((await w.call(`${SPACE}/invites`, stranger)).status, 403)
    assert.equal((await w.call(`${SPACE}/leave`, stranger, send('POST'))).status, 403)
    assert.equal((await w.call(`${SPACE}/invites`, null)).status, 401)
    assert.equal((await w.call(`${SPACE}/invites/zz`, ann, send('DELETE'))).status, 404)
    assert.equal((await w.call(`${SPACE}/members/bob%40example.com`, ann)).status, 404)
  })
})

describe('the CCLI licence number', () => {
  const put = (number: unknown) => send('PUT', { ccliLicence: number })

  test('is set by a writer where there is none, tidied, and any member can read it', async () => {
    const { call, room } = await world()
    assert.deepEqual(await json(await call(`${SPACE}/licence`, cat)), { ccliLicence: null })
    const set = await call(`${SPACE}/licence`, bob, put(' CCLI Licence # 471 102 '))
    assert.equal(set.status, 200)
    assert.deepEqual(await json(set), { ccliLicence: '471102' })
    assert.equal((await room.licence()).ccliLicence, '471102')
    assert.deepEqual(await json(await call(`${SPACE}/licence`, cat)), { ccliLicence: '471102' })
  })

  test('is changed or cleared by an admin only; a writer who sets the same number changes nothing', async () => {
    const { call, room } = await world()
    await call(`${SPACE}/licence`, bob, put('471102'))
    assert.equal((await call(`${SPACE}/licence`, bob, put('999'))).status, 403)
    assert.equal((await call(`${SPACE}/licence`, bob, put(''))).status, 403)
    assert.equal((await call(`${SPACE}/licence`, bob, put('471102'))).status, 200)
    assert.equal((await call(`${SPACE}/licence`, cat, put('1'))).status, 403)
    assert.equal((await call(`${SPACE}/licence`, dan, put('999'))).status, 200)
    assert.equal((await call(`${SPACE}/licence`, ann, put(''))).status, 200)
    assert.equal((await room.licence()).ccliLicence, null)
  })

  test('shows its log to an admin and to no one below', async () => {
    const { call } = await world()
    await call(`${SPACE}/licence`, bob, put('471102'))
    await call(`${SPACE}/licence`, dan, put('471103'))
    const admin = (await json(await call(`${SPACE}/licence`, dan))) as {
      history: { by: string; from: string | null; to: string | null }[]
    }
    assert.deepEqual(
      admin.history.map(({ by, from, to }) => ({ by, from, to })),
      [
        { by: 'bob@example.com', from: null, to: '471102' },
        { by: 'dan@example.com', from: '471102', to: '471103' },
      ]
    )
    assert.equal('history' in (await json(await call(`${SPACE}/licence`, bob))), false)
  })

  test('needs a sign-in and a membership, and refuses what is not a number in text', async () => {
    const { call } = await world()
    assert.equal((await call(`${SPACE}/licence`, null)).status, 401)
    assert.equal((await call(`${SPACE}/licence`, stranger)).status, 403)
    assert.equal((await call(`${SPACE}/licence`, ann, put(471102))).status, 400)
    assert.equal((await call(`${SPACE}/licence`, ann, put('1'.repeat(33)))).status, 400)
  })
})

describe('the register of teams', () => {
  const put = (number: unknown) => send('PUT', { ccliLicence: number })
  const eventsOf = (w: Awaited<ReturnType<typeof world>>, spaceId: string) =>
    w.all(
      `SELECT kind, by_email, detail FROM team_events WHERE space_id = '${spaceId}' ORDER BY id`
    )

  test('notes each change of the licence number with who made it, and nothing where it changed nothing', async () => {
    const w = await world()
    await w.call(`${SPACE}/licence`, bob, put('471102'))
    await w.call(`${SPACE}/licence`, bob, put('471102'))
    await w.call(`${SPACE}/licence`, dan, put('471103'))
    assert.deepEqual(
      eventsOf(w, SPACE)
        .filter(each => each.kind === 'licence')
        .map(({ by_email, detail }) => [by_email, JSON.parse(String(detail))]),
      [
        ['bob@example.com', { from: null, to: '471102' }],
        ['dan@example.com', { from: '471102', to: '471103' }],
      ]
    )
    assert.equal(
      w.all(`SELECT ccli_licence FROM teams WHERE space_id = '${SPACE}'`)[0].ccli_licence,
      '471103'
    )
  })

  test('notes a cleared licence number as cleared', async () => {
    const w = await world()
    const spaceId = 'space-eeeeeeee'
    await new TeamSpaceState(w.db, spaceId).create({
      rootRef: w.root,
      name: 'Eve Church',
      owner: eve,
    })
    const licence = () =>
      w.all(`SELECT ccli_licence FROM teams WHERE space_id = '${spaceId}'`)[0].ccli_licence
    assert.equal(licence(), null)
    assert.deepEqual(
      eventsOf(w, spaceId).map(each => each.kind),
      ['created']
    )
    await w.call(`${spaceId}/licence`, eve, put('471102'))
    await w.call(`${spaceId}/licence`, eve, put(''))
    assert.equal(licence(), null)
    const last = eventsOf(w, spaceId).at(-1)
    assert.deepEqual(JSON.parse(String(last?.detail)), { from: '471102', to: null })
  })

  test('has the people as they join, leave and are removed, and closes the sockets of those who go', async () => {
    const w = await world()
    const count = () =>
      Number(w.all(`SELECT COUNT(*) AS n FROM team_members WHERE space_id = '${SPACE}'`)[0].n)
    const invite = await json(
      await w.call(`${SPACE}/invites`, ann, post({ role: 'writer', email: stranger.email }))
    )
    const joined = await w.call(
      '/api/spaces/join',
      stranger,
      post({ spaceId: SPACE, code: invite.code })
    )
    assert.equal(joined.status, 200)
    assert.equal(count(), 4)
    assert.equal((await w.call(`${SPACE}/leave`, stranger, post({}))).status, 204)
    assert.equal(count(), 3)
    assert.equal(
      (await w.call(`${SPACE}/members/bob%40example.com`, ann, send('DELETE'))).status,
      204
    )
    assert.equal(count(), 2)
    // (a socket is known by its account, whichever login opened it)
    const [bobAccount] = w.all(
      "SELECT account_id FROM account_identities WHERE provider = 'google' AND sub = 'g-bob'"
    )
    assert.deepEqual(w.dropped.at(-1), {
      space: SPACE,
      identity: `chordless:${bobAccount.account_id}`,
    })
  })

  test('keeps a space that ended, marked, with its number and what happened to it, and forgets its people', async () => {
    const w = await world()
    await w.call(`${SPACE}/licence`, bob, put('471102'))
    assert.equal((await w.call(SPACE, ann, send('DELETE'))).status, 204)
    const [team] = w.all(
      `SELECT name, ccli_licence, ended_at FROM teams WHERE space_id = '${SPACE}'`
    )
    assert.equal(team.name, 'Team')
    assert.equal(team.ccli_licence, '471102')
    assert.match(String(team.ended_at), /^20\d\d-/)
    assert.deepEqual(
      eventsOf(w, SPACE).map(each => each.kind),
      ['created', 'licence', 'ended']
    )
    assert.deepEqual(w.all(`SELECT * FROM team_members WHERE space_id = '${SPACE}'`), [])
    assert.deepEqual(w.all(`SELECT * FROM team_credentials WHERE space_id = '${SPACE}'`), [])
    assert.equal((await w.call(`${SPACE}/licence`, ann)).status, 403)
    assert.deepEqual(w.dropped.at(-1), { space: SPACE, identity: undefined })
  })

  test('is the space itself: with the database down a team call fails, rather than carrying on without it', async () => {
    const w = await world()
    w.fail(true)
    const quiet = console.error
    console.error = () => {}
    try {
      assert.ok((await w.call(`${SPACE}/licence`, bob, put('471102'))).status >= 500)
    } finally {
      console.error = quiet
    }
  })
})

describe('the live route', () => {
  /** What a page sends: `new WebSocket(url, ['chordless', token])` */
  const upgrade = async (who: Identity, extra: Record<string, string> = {}) => ({
    headers: {
      Upgrade: 'websocket',
      'Sec-WebSocket-Protocol': `chordless, ${await idToken(who)}`,
      ...extra,
    },
  })

  test('hands a member’s socket to the space’s live room, and says which account and space', async () => {
    const w = await world()
    const answer = await w.call(`${SPACE}/live`, null, await upgrade(bob))
    assert.equal(answer.status, 200, 'the object’s answer, as it is')
    assert.equal(await answer.text(), 'socket')
    const [{ space, request }] = w.live
    assert.equal(space, SPACE)
    assert.deepEqual(JSON.parse(request.headers.get('X-Live-Identity') ?? ''), {
      provider: bob.provider,
      sub: bob.sub,
      spaceId: SPACE,
    })
    assert.equal(request.headers.get('Upgrade'), 'websocket')
    assert.equal(request.headers.get('Authorization'), null, 'the token goes no further')
  })

  test('lets a reader listen', async () => {
    const w = await world()
    assert.equal((await w.call(`${SPACE}/live`, null, await upgrade(cat))).status, 200)
  })

  test('does not let a page say who it is: the room has only what the Worker settled', async () => {
    const w = await world()
    await w.call(
      `${SPACE}/live`,
      null,
      await upgrade(cat, { 'X-Live-Identity': JSON.stringify(ann) })
    )
    assert.deepEqual(JSON.parse(w.live[0].request.headers.get('X-Live-Identity') ?? ''), {
      provider: cat.provider,
      sub: cat.sub,
      spaceId: SPACE,
    })
  })

  test('asks who it is before any object is touched: no token, a bad one, or one in the wrong place', async () => {
    const w = await world()
    const attempts: Record<string, string>[] = [
      { Upgrade: 'websocket' },
      { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'chordless' },
      { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'chordless, not-a-token' },
      { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': `other, ${await idToken(bob)}` },
      { Upgrade: 'websocket', Authorization: `Bearer ${await idToken(bob)}` },
    ]
    for (const headers of attempts) {
      const answer = await w.call(`${SPACE}/live`, null, { headers })
      assert.equal(answer.status, 401, JSON.stringify(Object.keys(headers)))
    }
    assert.deepEqual(w.asked, [])
    assert.deepEqual(w.live, [])
  })

  test('refuses a stranger', async () => {
    const w = await world()
    assert.equal((await w.call(`${SPACE}/live`, null, await upgrade(stranger))).status, 403)
    assert.deepEqual(w.live, [])
  })

  test('is not a page: a plain request is told it is a socket', async () => {
    const w = await world()
    assert.equal((await w.call(`${SPACE}/live`, bob)).status, 426)
  })

  test('refuses a page of another origin', async () => {
    const w = await world()
    const answer = await w.call(
      `${SPACE}/live`,
      null,
      await upgrade(bob, { Origin: 'https://evil.example' })
    )
    assert.equal(answer.status, 403)
    assert.deepEqual(w.live, [])
  })

  test('says so where the object cannot take a socket', async () => {
    const w = await world()
    const { TEAM_ROOM: _, ...without } = w.env
    const answer = await w.call(`${SPACE}/live`, null, await upgrade(bob), without)
    assert.equal(answer.status, 503)
  })

  test('does not make an object for an id that is not a space’s', async () => {
    const w = await world()
    assert.equal((await w.call('x/live', null, await upgrade(bob))).status, 404)
    assert.deepEqual(w.asked, [])
  })
})

describe('a Chordless session', () => {
  /** The session access token for a login's account (made if it has none) */
  const sessionFor = async (w: Awaited<ReturnType<typeof world>>, who: Identity) =>
    signAccessToken(
      {
        accountId: (await accountOf(w.db, who, true)) as string,
        sessionId: 'session-1',
        email: who.email,
      },
      w.env
    )

  test('is the only bearer: a Google ID token is answered update_required, in JSON', async () => {
    const w = await world()
    const answer = await w.call('/api/spaces', ann, {}, w.env, null)
    assert.equal(answer.status, 401)
    assert.equal(answer.headers.get('Cache-Control'), 'no-store')
    assert.deepEqual(await json(answer), { error: UPDATE_REQUIRED })
  })

  test('is the account: its spaces and its role in one, whichever login made it a member', async () => {
    const w = await world()
    const own: TeamDeps = { ...w.deps, providers: [sessionProvider(w.env)] }
    const bobSession = await sessionFor(w, bob)
    const list = await w.call('/api/spaces', bobSession, {}, w.env, own)
    assert.equal(list.status, 200)
    assert.deepEqual(await list.json(), [{ spaceId: SPACE, name: 'Team', role: 'writer' }])
    assert.equal((await w.call(`${SPACE}/licence`, bobSession, {}, w.env, own)).status, 200)
    const nobody = await sessionFor(w, {
      provider: 'google',
      sub: 'g-new',
      email: 'new@example.com',
    })
    assert.equal((await w.call(`${SPACE}/licence`, nobody, {}, w.env, own)).status, 403)
  })

  test('is its own account: nothing is looked up for it', async () => {
    const w = await world()
    const session: Identity = { provider: 'chordless', sub: 'acct-x', email: 'x@example.com' }
    assert.equal(await accountOf(w.db, session, false), 'acct-x')
  })
})

describe('the email that invites someone', () => {
  type Sent = {
    to: string
    from: { email: string }
    replyTo?: string
    subject: string
    text: string
  }
  const mailed = (w: Awaited<ReturnType<typeof world>>, over: Partial<Env> = {}) => {
    const sent: Sent[] = []
    const env = {
      ...w.env,
      EMAIL: {
        send: async (message: Sent) => {
          sent.push(message)
          return { messageId: 'm' }
        },
      },
      ...over,
    } satisfies Env
    const invite = (who: Identity, email: string, role = 'writer') =>
      w.call(`${SPACE}/invites`, who, post({ role, email }), env)
    return { sent, env, invite }
  }

  test('is sent to the address the invite is for, from Chordless, with the link, and answers to the admin', async () => {
    const w = await world()
    const { sent, invite } = mailed(w)
    const made = await json(await invite(ann, 'New@Example.com'))
    assert.equal(made.emailed, true)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].to, 'new@example.com')
    assert.equal(sent[0].from.email, 'invites@mail.chordless.app')
    assert.equal(sent[0].replyTo, 'ann@example.com')
    assert.equal(sent[0].subject, 'Join Team on Chordless')
    assert.ok(sent[0].text.includes(`${ORIGIN}/join/${SPACE}/${made.code}`))
    assert.ok(sent[0].text.includes('ann@example.com invited you'))
    assert.ok(sent[0].text.includes('a worship leader'))
    assert.ok(sent[0].text.includes('does not have to be new@example.com'))
  })

  test('is noted on the invite, so the list can say when, and that it was not', async () => {
    const w = await world()
    const { invite } = mailed(w)
    await invite(ann, 'sent@example.com')
    // (no mail can be sent here: the invite is made, and says it was not emailed)
    await w.call(`${SPACE}/invites`, ann, post({ role: 'writer', email: 'held@example.com' }))
    const listed = (await json(await w.call(`${SPACE}/invites`, ann))) as unknown as {
      email: string
      emailedAt: string | null
    }[]
    const by = (email: string) => listed.find(each => each.email === email)
    assert.match(String(by('sent@example.com')?.emailedAt), /^\d{4}-\d\d-\d\dT/)
    assert.equal(by('held@example.com')?.emailedAt, null)
  })

  test('says an admin invite is for its address alone, and how to use it', async () => {
    const w = await world()
    const { sent, invite } = mailed(w)
    assert.equal((await json(await invite(ann, 'boss@example.com', 'admin'))).emailed, true)
    assert.ok(
      sent[0].text.includes('An admin invite only works with this address, boss@example.com')
    )
    assert.ok(sent[0].text.includes('an admin'))
  })

  test('is not sent where the Worker cannot send, and the invite is made all the same', async () => {
    const w = await world()
    const answer = await w.call(
      `${SPACE}/invites`,
      ann,
      post({ role: 'writer', email: 'a@example.com' })
    )
    assert.equal(answer.status, 200)
    const made = await json(answer)
    assert.equal(made.emailed, false)
    assert.ok(made.code)
  })

  test('is not sent when the mail cannot be handed over, and the invite is made all the same', async () => {
    const w = await world()
    const { invite } = mailed(w, {
      EMAIL: {
        send: async () => {
          throw Object.assign(new Error('no'), { code: 'E_DELIVERY_FAILED' })
        },
      },
    })
    const made = await json(await invite(ann, 'a@example.com'))
    assert.equal(made.emailed, false)
    assert.ok(made.code)
    const odd = mailed(w, {
      EMAIL: {
        send: async () => {
          throw new Error('no code')
        },
      },
    })
    assert.equal((await json(await odd.invite(ann, 'b@example.com'))).emailed, false)
  })

  test('sends an address no more than three in an hour, from any team, and the invites are still made', async () => {
    const w = await world()
    const { sent, invite } = mailed(w)
    const answers: unknown[] = []
    for (let n = 0; n < 5; n++)
      answers.push((await json(await invite(ann, 'victim@example.com'))).emailed)
    assert.deepEqual(answers, [true, true, true, false, false])
    assert.equal(sent.length, 3)
    assert.equal(w.all("SELECT 1 FROM team_invites WHERE email = 'victim@example.com'").length, 5)
  })

  test('is held back by the limit on the one who invites, and on everyone together', async () => {
    const w = await world()
    const keys: string[] = []
    const both = mailed(w, {
      EMAIL_LOGIN: { limit: async ({ key }) => (keys.push(key), { success: true }) },
      EMAIL_LOGIN_OVERALL: { limit: async ({ key }) => (keys.push(key), { success: true }) },
    })
    assert.equal((await json(await both.invite(ann, 'x@example.com'))).emailed, true)
    assert.deepEqual(keys, ['invite:ann@example.com', 'all'])
    const one = mailed(w, { EMAIL_LOGIN: { limit: async () => ({ success: false }) } })
    assert.equal((await json(await one.invite(ann, 'y@example.com'))).emailed, false)
    const all = mailed(w, { EMAIL_LOGIN_OVERALL: { limit: async () => ({ success: false }) } })
    assert.equal((await json(await all.invite(ann, 'z@example.com'))).emailed, false)
    assert.equal(one.sent.length + all.sent.length, 0)
    // (a limit that cannot be asked is no reason to hold it back)
    const broken = mailed(w, {
      EMAIL_LOGIN: {
        limit: async () => {
          throw new Error('down')
        },
      },
    })
    assert.equal((await json(await broken.invite(ann, 'w@example.com'))).emailed, true)
  })
})
