/**
 * The sign-in and session routes (worker/src/session.ts) and the token blob (worker/src/blob.ts),
 * run in Node with Google replaced: what each route refuses, what it answers, and that a refresh
 * token only ever leaves the Worker inside an encrypted blob.
 */

import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import fc from 'fast-check'
import * as jose from 'jose'
import { sha256Hex } from '../src/js/utils/bytes.ts'
import { accountSchema, internalRoutes, routeApi } from '../worker/src/api.ts'
import { type BlobData, decryptBlob, encryptBlob } from '../worker/src/blob.ts'
import { CODE_TTL_MS, cleanNext, loginEmail } from '../worker/src/email-login.ts'
import type { Env } from '../worker/src/env.ts'
import type { GoogleApi } from '../worker/src/google-auth.ts'
import { UPDATE_REQUIRED } from '../worker/src/identity.ts'
import { handleRequest } from '../worker/src/router.ts'
import {
  lookupSession,
  refreshSession,
  revokeSession,
  signAccessToken,
  verifyAccessToken,
} from '../worker/src/session-tokens.ts'
import { accountOf } from '../worker/src/team-state.ts'
import { checkAnswer, checkInput } from './api-contract.ts'
import { d1Db } from './d1-db.ts'

const randomKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

const env = {
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  JWE_ENCRYPTION_KEY: randomKey(),
  SESSION_SIGNING_KEY: randomKey(),
  ASSETS: { fetch: async () => new Response('assets') },
} satisfies Env

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const REFRESH_TOKEN = 'refresh-token-that-must-not-leak'

const blobData = (over: Partial<BlobData> = {}): BlobData => ({
  owner_email: 'ann@example.com',
  owner_sub: 'sub-1',
  scopes: DRIVE_SCOPE,
  refresh_token: REFRESH_TOKEN,
  created_at: '2026-10-14T12:00:00.000Z',
  blob_id: 'blob-1',
  kid: 'default',
  ...over,
})

/** Google, answering what a successful sign-in would, unless a test says otherwise */
function fakeGoogle(over: Partial<GoogleApi> = {}) {
  const calls: { name: string; args: unknown[] }[] = []
  const record =
    <T extends (...args: never[]) => unknown>(name: string, fn: T) =>
    (...args: Parameters<T>) => {
      calls.push({ name, args })
      return fn(...args)
    }
  const google = {
    exchangeCode: record('exchangeCode', async () => ({
      refresh_token: REFRESH_TOKEN,
      access_token: 'access-1',
      expires_in: 3600,
      scope: `openid email ${DRIVE_SCOPE}`,
      id_token: 'id-token',
      claims: { email: 'ann@example.com', sub: 'sub-1', name: 'Ann Smith', picture: 'pic.png' },
    })),
    verifyIdToken: record('verifyIdToken', async () => ({
      email: 'ann@example.com',
      sub: 'sub-1',
    })),
    ...over,
  } as unknown as GoogleApi
  return { google, calls }
}

const post = (path: string, body: unknown) =>
  new Request(`https://chordless.test${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

// Keep each test's clock and Google client local to its request. Exercise Hono and
// check the declared response even for invalid inputs and expired sessions.
async function sessionRequest(request: Request, env: Env, now?: Date, google?: GoogleApi) {
  const path = new URL(request.url).pathname
  const route = internalRoutes.find(r => r.path === path && r.method === 'post')
  assert.ok(route, path)
  const response = await routeApi(request, env, path, { now, google })
  assert.ok(response, path)
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store', path)
  await checkAnswer(route, response)
  return response
}
const googleRequest = (request: Request, env: Env, google: GoogleApi, now?: Date) =>
  sessionRequest(request, env, now, google)

const bodyOf = async (response: Response) => (await response.json()) as Record<string, unknown>

describe('the token blob', () => {
  test('is encrypted, and gives its data back for the same key', async () => {
    const data = blobData()
    const blob = await encryptBlob(data, env)
    assert.ok(!blob.includes(REFRESH_TOKEN), 'the refresh token is not readable in the blob')
    assert.deepEqual(await decryptBlob(blob, env), data)
  })

  test('names its key id and algorithm in the header', async () => {
    const header = jose.decodeProtectedHeader(await encryptBlob(blobData({ kid: 'k2' }), env))
    assert.deepEqual(header, { alg: 'dir', enc: 'A256GCM', kid: 'k2' })
  })

  test('has the key id "default" when the data names none', async () => {
    const header = jose.decodeProtectedHeader(await encryptBlob(blobData({ kid: '' }), env))
    assert.equal(header.kid, 'default')
  })

  test('is not readable with another key', async () => {
    const blob = await encryptBlob(blobData(), env)
    await assert.rejects(decryptBlob(blob, { JWE_ENCRYPTION_KEY: randomKey() }))
  })

  test('is not readable once it has been changed', async () => {
    const blob = await encryptBlob(blobData(), env)
    const parts = blob.split('.')
    parts[3] = `${parts[3].slice(0, -2)}${parts[3].endsWith('AA') ? 'BB' : 'AA'}`
    await assert.rejects(decryptBlob(parts.join('.'), env))
  })

  test('is not readable if it is not a blob at all', async () => {
    await assert.rejects(decryptBlob('not-a-blob', env))
  })

  test('cannot be made with a key of the wrong length', async () => {
    await assert.rejects(
      encryptBlob(blobData(), { JWE_ENCRYPTION_KEY: Buffer.from('too short').toString('base64') })
    )
  })
})

describe('POST /oauth/callback', () => {
  test('wants a code', async () => {
    const { google } = fakeGoogle()
    const response = await googleRequest(post('/oauth/callback', {}), env, google)
    assert.equal(response.status, 400)
    assert.equal((await bodyOf(response)).error, 'Missing code')
  })

  test('wants to know where the code was sent, from the app or the Worker settings', async () => {
    const { google, calls } = fakeGoogle()
    const none = await googleRequest(post('/oauth/callback', { code: 'c' }), env, google)
    assert.equal(none.status, 400)
    assert.equal((await bodyOf(none)).error, 'Missing redirect_uri')
    assert.equal(calls.length, 0, 'nothing was asked of Google')

    const fromSettings = { ...env, GOOGLE_REDIRECT_URI: 'https://settings.example' }
    await googleRequest(post('/oauth/callback', { code: 'c' }), fromSettings, google)
    assert.equal(calls[0].args[1], 'https://settings.example')

    await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://app.example' }),
      fromSettings,
      google
    )
    assert.equal(calls[1].args[1], 'https://app.example', "the app's own origin wins")
  })

  test('refuses a sign-in with no ID token', async () => {
    const { google } = fakeGoogle({
      exchangeCode: (async () => ({
        refresh_token: 'r',
        scope: DRIVE_SCOPE,
        claims: null,
      })) as unknown as GoogleApi['exchangeCode'],
    })
    const response = await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://app.example' }),
      env,
      google
    )
    assert.equal(response.status, 400)
    assert.match(String((await bodyOf(response)).error), /No ID token/)
  })

  test('lets a sign-in through without Drive access, and says what was granted', async () => {
    const { google } = fakeGoogle({
      exchangeCode: (async () => ({
        refresh_token: 'r',
        access_token: 'a',
        expires_in: 3600,
        scope: 'openid email profile',
        id_token: 'i',
        claims: { sub: 's', email: 'ann@example.com', email_verified: true },
      })) as unknown as GoogleApi['exchangeCode'],
    })
    const response = await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://app.example' }),
      env,
      google
    )
    const body = await bodyOf(response)
    assert.equal(response.status, 200)
    assert.equal(body.scope, 'openid email profile')
    assert.ok(!('blob' in body), 'the page is sent no Google credential')
  })

  test('signs in when Google names no scopes, rather than failing', async () => {
    const { db } = d1Db()
    const { google } = fakeGoogle({
      exchangeCode: (async () => ({
        refresh_token: 'r',
        access_token: 'a',
        id_token: 'i',
        claims: { sub: 's' },
      })) as unknown as GoogleApi['exchangeCode'],
    })
    const response = await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://app.example' }),
      { ...env, DB: db },
      google
    )
    assert.equal(response.status, 200)
  })

  test('says Drive was granted when it was', async () => {
    const { google } = fakeGoogle()
    const response = await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://app.example' }),
      env,
      google
    )
    assert.ok(String((await bodyOf(response)).scope).includes(DRIVE_SCOPE))
  })

  test('gives the app only the details Google gave about who signed in', async () => {
    const answer = (claims: object) =>
      fakeGoogle({
        exchangeCode: (async () => ({
          access_token: 'a',
          refresh_token: 'r',
          scope: DRIVE_SCOPE,
          id_token: 'i',
          claims,
        })) as unknown as GoogleApi['exchangeCode'],
      }).google
    const request = () =>
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://app.example' })

    const bare = await bodyOf(await googleRequest(request(), env, answer({})))
    assert.deepEqual(bare.user, {
      name: null,
      email: null,
      picture: null,
      given_name: null,
      family_name: null,
      sub: null,
    })

    const named = await bodyOf(
      await googleRequest(
        request(),
        env,
        answer({ sub: 's', given_name: 'Ann', family_name: 'Smith' })
      )
    )
    assert.deepEqual(named.user, {
      name: null,
      email: null,
      picture: null,
      given_name: 'Ann',
      family_name: 'Smith',
      sub: 's',
    })
  })

  describe('when it works', () => {
    let body: Record<string, unknown>
    let response: Response
    let e: Env

    const callback = (over: Env) =>
      googleRequest(
        post('/oauth/callback', { code: 'c', redirect_uri: 'https://app.example' }),
        over,
        fakeGoogle().google
      )

    beforeEach(async () => {
      e = { ...env, DB: d1Db().db }
      response = await callback(e)
      body = await bodyOf(response)
    })

    test('gives the app its tokens and who signed in', () => {
      assert.equal(response.status, 200)
      assert.equal(body.access_token, 'access-1')
      assert.equal(body.expires_in, 3600)
      assert.equal(body.id_token, 'id-token')
      assert.deepEqual(body.user, {
        name: 'Ann Smith',
        email: 'ann@example.com',
        picture: 'pic.png',
        given_name: null,
        family_name: null,
        sub: 'sub-1',
      })
    })
  })
})

describe('POST /session/logout', () => {
  test('ends the session whose refresh token it is, and touches nothing at Google', async () => {
    const { db } = d1Db()
    const e = { ...env, DB: db } satisfies Env
    const session = await (
      await googleRequest(
        post('/oauth/callback', { code: 'c', redirect_uri: 'https://chordless.test' }),
        e,
        fakeGoogle().google
      )
    ).json()
    const { refresh_token } = (session as { session: { refresh_token: string } }).session
    const { google, calls } = fakeGoogle()

    const response = await sessionRequest(post('/session/logout', { refresh_token }), e)

    assert.equal(response.status, 200)
    assert.deepEqual(await bodyOf(response), { success: true })
    assert.equal(calls.length, 0)
    const ended = await sessionRequest(post('/session/token', { refresh_token }), e)
    assert.equal(ended.status, 401, 'the session is over')
    void google
  })

  test('is done for a request with no refresh token, or none that is good, and with no database', async () => {
    assert.equal((await sessionRequest(post('/session/logout', {}), env)).status, 200)
    const { db } = d1Db()
    const e = { ...env, DB: db } satisfies Env
    assert.equal(
      (await sessionRequest(post('/session/logout', { refresh_token: 'no.such' }), e)).status,
      200
    )
  })
})

describe('a Chordless session', () => {
  const NOW = new Date('2026-11-16T12:00:00.000Z')
  const later = (ms: number) => new Date(NOW.getTime() + ms)
  const withDb = () => {
    const { db, sql } = d1Db()
    return { sql, env: { ...env, DB: db } satisfies Env }
  }
  type Tokens = { access_token: string; refresh_token: string; expires_in: number }
  const tokenFor = async (e: Env, refresh_token: string, now = NOW) =>
    sessionRequest(post('/session/token', { refresh_token }), e, now)

  test('starts with a sign-in with Google, and the access token names the account', async () => {
    const { env: e, sql } = withDb()
    const { google } = fakeGoogle()
    const response = await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://chordless.test' }),
      e,
      google,
      NOW
    )
    const session = (await bodyOf(response)).session as Tokens
    const claims = await verifyAccessToken(session.access_token, e, NOW)
    const account = sql
      .prepare(
        "SELECT account_id FROM account_identities WHERE provider = 'google' AND sub = 'sub-1'"
      )
      .get() as { account_id: string }
    assert.equal(claims?.accountId, account.account_id)
    assert.equal(session.expires_in, 900)
    const stored = sql.prepare('SELECT token_hash FROM sessions').all() as { token_hash: string }[]
    assert.equal(stored.length, 1)
    assert.ok(!session.refresh_token.includes(stored[0].token_hash))
  })

  test('is not made by a Worker with no database: the sign-in works without one', async () => {
    const { google } = fakeGoogle()
    const response = await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://chordless.test' }),
      env,
      google
    )
    assert.equal(response.status, 200)
    assert.equal((await bodyOf(response)).session, undefined)
  })

  test('gives a silent upgrade to a device with a blob from before, for the same account', async () => {
    const { env: e } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const first = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const second = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const a = await verifyAccessToken(first.access_token, e, NOW)
    const b = await verifyAccessToken(second.access_token, e, NOW)
    assert.equal(a?.accountId, b?.accountId)
    assert.notEqual(a?.sessionId, b?.sessionId)
  })

  test('is not given for a blob that cannot be read, or none', async () => {
    const { env: e } = withDb()
    assert.equal(
      (await sessionRequest(post('/session/upgrade', { blob: 'nope' }), e, NOW)).status,
      401
    )
    assert.equal((await sessionRequest(post('/session/upgrade', {}), e, NOW)).status, 400)
  })

  test('is refused with 503 where the Worker has no database', async () => {
    const blob = await encryptBlob(blobData(), env)
    assert.equal((await sessionRequest(post('/session/upgrade', { blob }), env, NOW)).status, 503)
    assert.equal((await tokenFor(env, 'a.b')).status, 503)
  })

  test('keeps its refresh token: each use gives a new access token, and the same refresh token', async () => {
    const { env: e } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const next = (await bodyOf(await tokenFor(e, start.refresh_token, later(60_000)))) as Tokens
    assert.equal(next.refresh_token, start.refresh_token)
    assert.ok(await verifyAccessToken(next.access_token, e, later(60_000)))
  })

  test('answers the same token again, days later: a device that lost an answer stays signed in', async () => {
    const { env: e, sql } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    assert.equal((await tokenFor(e, start.refresh_token, later(1000))).status, 200)
    // (the answer never reached the device, which was stopped in the background, and opens two days later)
    const again = await tokenFor(e, start.refresh_token, later(2 * 86_400_000))
    assert.equal(again.status, 200)
    const row = sql.prepare('SELECT revoked_at FROM sessions').get() as {
      revoked_at: string | null
    }
    assert.equal(row.revoked_at, null)
  })

  test('takes either secret of a session from when tokens were replaced, and keeps the one used', async () => {
    const { env: e, sql } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    // (as it was left by a replacement whose answer was lost: the device holds the previous secret)
    const [id, secret] = start.refresh_token.split('.')
    const lost = 'y'.repeat(43)
    sql
      .prepare(
        'UPDATE sessions SET previous_hash = token_hash, token_hash = ?, rotated_at = ? WHERE session_id = ?'
      )
      .run(await sha256Hex(lost), NOW.toISOString(), id)
    const answer = await tokenFor(e, `${id}.${secret}`, later(7 * 86_400_000))
    assert.equal(answer.status, 200)
    assert.equal(((await bodyOf(answer)) as Tokens).refresh_token, start.refresh_token)
    assert.equal((await tokenFor(e, `${id}.${lost}`, later(8 * 86_400_000))).status, 401)
    assert.equal((await tokenFor(e, start.refresh_token, later(9 * 86_400_000))).status, 200)
  })

  test('lasts 400 days from its last use', async () => {
    const { env: e } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const day = 86_400_000
    assert.equal((await tokenFor(e, start.refresh_token, later(399 * day))).status, 200)
    assert.equal((await tokenFor(e, start.refresh_token, later(798 * day))).status, 200)
    assert.equal((await tokenFor(e, start.refresh_token, later(1199 * day))).status, 401)
  })

  test('refuses a token that is made up, changed, or after its 400 days', async () => {
    const { env: e } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const [id] = start.refresh_token.split('.')
    for (const bad of [
      '',
      'garbage',
      `${id}.${'x'.repeat(43)}`,
      `${'0'.repeat(32)}.${'x'.repeat(43)}`,
    ]) {
      assert.equal((await tokenFor(e, bad)).status, bad === '' ? 400 : 401, bad)
    }
    assert.equal((await tokenFor(e, start.refresh_token, later(401 * 86_400_000))).status, 401)
  })

  test('is ended by its refresh token alone, and only by a good one', async () => {
    const { env: e, sql } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const [id] = start.refresh_token.split('.')
    assert.equal(await revokeSession(e.DB, 'garbage', NOW), false)
    assert.equal(await revokeSession(e.DB, `${'0'.repeat(32)}.${'x'.repeat(43)}`, NOW), false)
    assert.equal(await revokeSession(e.DB, `${id}.${'x'.repeat(43)}`, NOW), false)
    assert.equal(await revokeSession(e.DB, start.refresh_token, later(2000)), true)
    assert.equal(
      await revokeSession(e.DB, start.refresh_token, later(3000)),
      false,
      'already ended'
    )
    const row = sql.prepare('SELECT revoked_at FROM sessions').get() as { revoked_at: string }
    assert.equal(row.revoked_at, later(2000).toISOString())
    const out = await sessionRequest(
      post('/session/logout', { refresh_token: start.refresh_token }),
      e
    )
    assert.equal(out.status, 200, 'a device with no blob can end its session')
  })

  test('from when tokens were replaced is ended by either of its secrets', async () => {
    const { env: e, sql } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    // (its device may hold the previous secret: the answer that replaced it was lost)
    const [id] = start.refresh_token.split('.')
    sql
      .prepare(
        'UPDATE sessions SET previous_hash = token_hash, token_hash = ? WHERE session_id = ?'
      )
      .run(await sha256Hex('z'.repeat(43)), id)
    assert.equal(await revokeSession(e.DB, start.refresh_token, later(1000)), true)
  })

  test('answers two requests that use a token at the same moment', async () => {
    const { env: e } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const [a, b] = await Promise.all([
      refreshSession(e.DB, e, start.refresh_token, later(1000)),
      refreshSession(e.DB, e, start.refresh_token, later(1000)),
    ])
    assert.ok(a.ok && b.ok)
  })

  test('that have run out, or were revoked a month ago, are deleted when the next is made', async () => {
    const { env: e, sql } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const ids = async (now: Date) => {
      const answer = (await bodyOf(
        await sessionRequest(post('/session/upgrade', { blob }), e, now)
      )) as Tokens
      return answer.refresh_token.split('.')[0]
    }
    const old = await ids(NOW)
    const revoked = await ids(NOW)
    sql
      .prepare('UPDATE sessions SET revoked_at = ? WHERE session_id = ?')
      .run(later(1000).toISOString(), revoked)
    // (past the first's 400 days: the revoked one is still within its month's grace of being kept, the unused one is not)
    const day = 24 * 60 * 60 * 1000
    const keptIds = () =>
      (sql.prepare('SELECT session_id FROM sessions').all() as { session_id: string }[]).map(
        row => row.session_id
      )
    await ids(later(401 * day))
    assert.ok(!keptIds().includes(old), 'a session past its 400 days is gone')
    assert.ok(!keptIds().includes(revoked), 'so is a revoked one that has also run out')
    // (a revoked session that has not run out is kept for a month, and then goes)
    const fresh = await ids(later(401 * day))
    sql
      .prepare('UPDATE sessions SET revoked_at = ? WHERE session_id = ?')
      .run(later(401 * day).toISOString(), fresh)
    await ids(later(410 * day))
    assert.ok(keptIds().includes(fresh), 'a revoked session is kept for a while')
    await ids(later(432 * day))
    assert.ok(!keptIds().includes(fresh), 'and goes after a month')
  })

  test('ends at sign-out, for the device that signed out', async () => {
    const { env: e } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const start = (await bodyOf(
      await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    )) as Tokens
    const out = await sessionRequest(
      post('/session/logout', { refresh_token: start.refresh_token }),
      e
    )
    assert.equal(out.status, 200)
    assert.equal((await tokenFor(e, start.refresh_token, later(1000))).status, 401)
  })
})

describe('signing in with an emailed code', () => {
  const NOW = new Date('2026-11-16T12:00:00.000Z')
  const later = (ms: number) => new Date(NOW.getTime() + ms)
  type Sent = { to: string; from: { email: string; name: string }; subject: string; text: string }

  function world(over: Partial<Env> = {}) {
    const { db, sql } = d1Db()
    const sent: Sent[] = []
    const e = {
      ...env,
      DB: db,
      EMAIL: {
        send: async (message: Sent) => {
          sent.push(message)
          return { messageId: 'm1' }
        },
      },
      ...over,
    } satisfies Env
    const start = (address: unknown, now = NOW, headers: Record<string, string> = {}) =>
      sessionRequest(
        new Request('https://chordless.test/session/email/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ address }),
        }),
        e,
        now
      )
    const verify = (address: unknown, code: unknown, now = NOW) =>
      sessionRequest(post('/session/email/verify', { address, code }), e, now)
    const codeSent = () => /(\d{6})/.exec(sent.at(-1)?.subject ?? '')?.[1] ?? ''
    return { e, sql, sent, start, verify, codeSent }
  }

  test('mails a six-digit code, from Chordless, and says only that it did', async () => {
    const w = world()
    const response = await w.start('Ann@Example.com ')
    assert.equal(response.status, 200)
    assert.deepEqual(await bodyOf(response), { ok: true })
    assert.equal(w.sent.length, 1)
    assert.equal(w.sent[0].to, 'ann@example.com')
    assert.equal(w.sent[0].from.email, 'signin@mail.chordless.app')
    assert.match(w.codeSent(), /^\d{6}$/)
    assert.ok(w.sent[0].text.includes(w.codeSent()))
    assert.equal(loginEmail('123456', 'https://x/').subject, 'Your Chordless sign-in code: 123456')
  })

  /** The link id in an email's text */
  const idIn = (text: string) =>
    /https:\/\/chordless\.test\/sign-in\/([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? ''

  test('puts the link and the code in the one email, and the link is a path with an id that means nothing', async () => {
    const w = world()
    await w.start('Ann@Example.com')
    const text = w.sent[0].text
    const id = idIn(text)
    assert.match(id, /^[A-Za-z0-9_-]{20,}$/)
    assert.ok(!text.includes('#'), 'nothing is in a fragment')
    assert.ok(
      !text.split('/sign-in/')[1].split('\n')[0].includes('ann@example.com'),
      'nor is the address in the link'
    )
    assert.ok(text.includes(`\n${w.codeSent()}\n`), 'and the code, to type')
    assert.ok(text.includes('3 days'))
    assert.equal(CODE_TTL_MS, 3 * 24 * 60 * 60 * 1000)
    assert.notEqual(idIn(w.sent[0].text), '')
  })

  test('has the link sign in, once, as the address it was sent to, and go on to the page it was asked from', async () => {
    const w = world()
    const asked = (next: unknown) =>
      sessionRequest(
        new Request('https://chordless.test/session/email/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: 'ann@example.com', next }),
        }),
        w.e,
        NOW
      )
    await asked('/join/space-aaaa1111/abcdefghijklmnopqrstuv')
    const id = idIn(w.sent[0].text)
    const signIn = (given: unknown, now = later(60_000)) =>
      sessionRequest(post('/session/email/link', { id: given }), w.e, now)
    const answer = await signIn(id)
    assert.equal(answer.status, 200)
    const body = (await bodyOf(answer)) as { access_token: string; email: string; next: string }
    assert.equal(body.email, 'ann@example.com')
    assert.equal(body.next, '/join/space-aaaa1111/abcdefghijklmnopqrstuv')
    assert.ok(await verifyAccessToken(body.access_token, w.e, later(60_000)))
    // (used: the code is gone with it, and the link does not work twice)
    assert.equal((await signIn(id)).status, 401)
    assert.equal((await w.verify('ann@example.com', w.codeSent(), later(61_000))).status, 401)
  })

  test('has no link used once the code is, or a newer code is asked for, or three days have passed', async () => {
    const w = world()
    await w.start('ann@example.com')
    const first = idIn(w.sent[0].text)
    await w.verify('ann@example.com', w.codeSent(), later(1000))
    assert.equal(
      (await sessionRequest(post('/session/email/link', { id: first }), w.e, later(2000))).status,
      401
    )

    await w.start('ann@example.com', later(3000))
    const old = idIn(w.sent[1].text)
    await w.start('ann@example.com', later(4000))
    assert.equal(
      (await sessionRequest(post('/session/email/link', { id: old }), w.e, later(5000))).status,
      401
    )
    const current = idIn(w.sent[2].text)
    assert.equal(
      (
        await sessionRequest(
          post('/session/email/link', { id: current }),
          w.e,
          later(4000 + CODE_TTL_MS + 1)
        )
      ).status,
      401
    )
  })

  test('refuses an id that is not one, or is not there, or was never asked for, without a query for the shape', async () => {
    const w = world()
    for (const id of [
      '',
      'short',
      'has space and is long enough',
      5,
      null,
      `${'a'.repeat(65)}`,
      'a'.repeat(22),
    ]) {
      assert.equal(
        (await sessionRequest(post('/session/email/link', { id }), w.e, NOW)).status,
        401,
        String(id)
      )
      assert.equal(
        (await sessionRequest(post('/session/email/link/peek', { id }), w.e, NOW)).status,
        401,
        String(id)
      )
    }
    const { DB: _db, ...noDb } = w.e
    assert.equal(
      (await sessionRequest(post('/session/email/link', { id: 'a'.repeat(22) }), noDb, NOW)).status,
      503
    )
    assert.equal(
      (await sessionRequest(post('/session/email/link/peek', { id: 'a'.repeat(22) }), noDb, NOW))
        .status,
      503
    )
  })

  test('lets only the request that uses the link up in, when another got there between the lookup and the use', async () => {
    const w = world()
    await w.start('ann@example.com')
    const id = idIn(w.sent[0].text)
    const racing = {
      ...w.e,
      DB: {
        ...w.e.DB,
        batch: w.e.DB.batch.bind(w.e.DB),
        prepare(sql: string) {
          // (the other request's use of it, just before this one's)
          if (sql.startsWith('DELETE FROM login_codes WHERE address_hash = ? AND code = ?')) {
            w.sql.exec('DELETE FROM login_codes')
          }
          return w.e.DB.prepare(sql)
        },
      },
    }
    const answer = await sessionRequest(post('/session/email/link', { id }), racing, later(1000))
    assert.equal(answer.status, 401)
  })

  test('shows what a link is for without using it up, for a browser that is not the app', async () => {
    const w = world()
    await w.start('ann@example.com')
    const id = idIn(w.sent[0].text)
    const peek = await sessionRequest(post('/session/email/link/peek', { id }), w.e, later(1000))
    assert.deepEqual(await bodyOf(peek), {
      address: 'ann@example.com',
      code: w.codeSent(),
      next: '/',
    })
    // (still good, for the app to use the code, or for this browser to use the link)
    assert.equal(
      (await sessionRequest(post('/session/email/link', { id }), w.e, later(2000))).status,
      200
    )
    assert.equal(
      (await sessionRequest(post('/session/email/link/peek', { id }), w.e, later(3000))).status,
      401
    )
  })

  test('keeps the address only until it is used or has run out, and a new request clears what has', async () => {
    const w = world()
    await w.start('ann@example.com')
    const rows = () =>
      w.sql
        .prepare('SELECT address FROM login_codes')
        .all()
        .map(row => ({ ...row }))
    assert.deepEqual(rows(), [{ address: 'ann@example.com' }])
    await w.start('bob@example.com', later(CODE_TTL_MS + 1000))
    assert.deepEqual(rows(), [{ address: 'bob@example.com' }])
    await w.verify('bob@example.com', w.codeSent(), later(CODE_TTL_MS + 2000))
    assert.deepEqual(rows(), [])
  })

  test('refuses a link when the next page is not a path of the app', async () => {
    const w = world()
    const asked = (next: unknown, now: Date) =>
      sessionRequest(
        new Request('https://chordless.test/session/email/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: 'ann@example.com', next }),
        }),
        w.e,
        now
      )
    let at = 0
    for (const bad of [
      'https://evil.example/',
      '//evil.example',
      '/\\evil',
      'join',
      '/a b',
      `/${'a'.repeat(300)}`,
      5,
      null,
    ]) {
      at += 1000
      await asked(bad, later(at))
      const answer = await sessionRequest(
        post('/session/email/link', { id: idIn(w.sent.at(-1)?.text ?? '') }),
        w.e,
        later(at + 1)
      )
      assert.equal(((await bodyOf(answer)) as { next: string }).next, '/', String(bad))
    }
    assert.equal(cleanNext('/songs?q=a'), '/songs?q=a')
  })

  test('looks a row up by keyed hashes, which are not the address, the code or the link id', async () => {
    const w = world()
    await w.start('ann@example.com')
    const [row] = w.sql
      .prepare('SELECT address_hash, code_hash, link_hash FROM login_codes')
      .all() as { address_hash: string; code_hash: string; link_hash: string }[]
    const hashes = JSON.stringify(row)
    assert.ok(!hashes.includes('ann@example.com'))
    assert.ok(!hashes.includes(w.codeSent()))
    assert.ok(!hashes.includes(idIn(w.sent[0].text)))
  })

  test('refuses what is not an address, and a Worker that cannot send', async () => {
    const w = world()
    for (const bad of ['', 'nope', 'a@b', 'a b@c.d', 5, null, `${'a'.repeat(250)}@x.example`]) {
      assert.equal((await w.start(bad)).status, 400, String(bad))
    }
    const { DB: _db, ...noDb } = w.e
    assert.equal(
      (await sessionRequest(post('/session/email/start', { address: 'a@b.co' }), noDb)).status,
      503
    )
    assert.equal(
      (
        await sessionRequest(
          post('/session/email/verify', { address: 'a@b.co', code: '123456' }),
          noDb
        )
      ).status,
      503
    )
    assert.equal(w.sent.length, 0)
  })

  test('sends no more than five codes an hour to an address, and says the same', async () => {
    const w = world()
    for (let n = 0; n < 7; n++) {
      const response = await w.start('ann@example.com', later(n * 1000))
      assert.deepEqual(await bodyOf(response), { ok: true })
    }
    assert.equal(w.sent.length, 5)
    await w.start('ann@example.com', later(61 * 60 * 1000))
    assert.equal(w.sent.length, 6, 'an hour later it is allowed again')
  })

  test('limits a sender, by its address, and carries on if the limit cannot be asked', async () => {
    const limited = world({ EMAIL_LOGIN: { limit: async () => ({ success: false }) } })
    assert.equal((await limited.start('ann@example.com')).status, 429)
    assert.equal(limited.sent.length, 0)
    const broken = world({
      EMAIL_LOGIN: {
        limit: async () => {
          throw new Error('down')
        },
      },
    })
    assert.equal(
      (await broken.start('ann@example.com', NOW, { 'CF-Connecting-IP': '1.2.3.4' })).status,
      200
    )
  })

  test('limits all senders together, and each sender, before anything is sent', async () => {
    const everyone = world({ EMAIL_LOGIN_OVERALL: { limit: async () => ({ success: false }) } })
    assert.equal((await everyone.start('ann@example.com')).status, 429)
    assert.equal(everyone.sent.length, 0)
    const keys: string[] = []
    const both = world({
      EMAIL_LOGIN: { limit: async ({ key }) => (keys.push(key), { success: true }) },
      EMAIL_LOGIN_OVERALL: { limit: async ({ key }) => (keys.push(key), { success: true }) },
    })
    assert.equal(
      (await both.start('ann@example.com', NOW, { 'CF-Connecting-IP': '9.9.9.9' })).status,
      200
    )
    assert.deepEqual(keys, ['9.9.9.9', 'all'])
  })

  test('says when the mail could not be handed over', async () => {
    const w = world({
      EMAIL: {
        send: async () => {
          throw Object.assign(new Error('no'), { code: 'E_DELIVERY_FAILED' })
        },
      },
    })
    assert.equal((await w.start('ann@example.com')).status, 502)
    const odd = world({
      EMAIL: {
        send: async () => {
          throw new Error('no code')
        },
      },
    })
    assert.equal((await odd.start('ann@example.com')).status, 502)
  })

  test('signs in with the code, once, as a new account', async () => {
    const w = world()
    await w.start('ann@example.com')
    const response = await w.verify('ANN@example.com', ` ${w.codeSent()} `, later(60_000))
    assert.equal(response.status, 200)
    const session = (await bodyOf(response)) as { access_token: string; email: string }
    assert.equal(session.email, 'ann@example.com')
    const claims = await verifyAccessToken(session.access_token, w.e, later(60_000))
    const [login] = w.sql
      .prepare(
        "SELECT account_id FROM account_identities WHERE provider = 'email' AND sub = 'ann@example.com'"
      )
      .all() as { account_id: string }[]
    assert.equal(claims?.accountId, login.account_id)
    const again = await w.verify('ann@example.com', w.codeSent(), later(61_000))
    assert.equal(again.status, 401)
    assert.equal((await bodyOf(again)).reason, 'expired')
    // (the same address, later: the same account)
    await w.start('ann@example.com', later(3_600_000))
    const second = (await bodyOf(
      await w.verify('ann@example.com', w.codeSent(), later(3_601_000))
    )) as { access_token: string }
    assert.equal(
      (await verifyAccessToken(second.access_token, w.e, later(3_601_000)))?.accountId,
      login.account_id
    )
  })

  test('is the account of a Google login with the same address, and of no other', async () => {
    const w = world()
    const ann = await accountOf(
      w.e.DB,
      { provider: 'google', sub: 'g-ann', email: 'ann@example.com' },
      true
    )
    const bob = await accountOf(
      w.e.DB,
      { provider: 'google', sub: 'g-bob', email: 'bob@example.com' },
      true
    )
    await w.start('ann@example.com')
    const session = (await bodyOf(await w.verify('ann@example.com', w.codeSent()))) as {
      access_token: string
    }
    assert.equal((await verifyAccessToken(session.access_token, w.e, NOW))?.accountId, ann)
    assert.notEqual(ann, bob)
    // (a different address is a different account, even for a similar one)
    await w.start('ann+x@example.com')
    const other = (await bodyOf(await w.verify('ann+x@example.com', w.codeSent()))) as {
      access_token: string
    }
    assert.notEqual((await verifyAccessToken(other.access_token, w.e, NOW))?.accountId, ann)
  })

  test('refuses a wrong code, counts the tries, and stops after five', async () => {
    const w = world()
    await w.start('ann@example.com')
    const right = w.codeSent()
    const wrong = right === '000000' ? '111111' : '000000'
    for (let n = 1; n <= 5; n++) {
      const response = await w.verify('ann@example.com', wrong)
      assert.equal(response.status, 401)
      assert.equal((await bodyOf(response)).reason, n < 5 ? 'wrong' : 'too_many')
    }
    const late = await w.verify('ann@example.com', right)
    assert.equal(
      (await bodyOf(late)).reason,
      'too_many',
      'the right one is no good once tries are spent'
    )
    await w.start('ann@example.com', later(1000))
    assert.equal(
      (await w.verify('ann@example.com', w.codeSent(), later(2000))).status,
      200,
      'a new code starts afresh'
    )
  })

  test('refuses a code that has ended, was never asked for, or is not six digits', async () => {
    const w = world()
    await w.start('ann@example.com')
    const code = w.codeSent()
    assert.equal(
      (await bodyOf(await w.verify('ann@example.com', code, later(CODE_TTL_MS + 1)))).reason,
      'expired'
    )
    assert.equal((await bodyOf(await w.verify('nobody@example.com', '123456'))).reason, 'expired')
    for (const bad of ['', '12345', '1234567', 'abcdef', 123456, null]) {
      assert.equal((await w.verify('ann@example.com', bad)).status, 401, String(bad))
    }
    assert.equal((await w.verify('nope', '123456')).status, 401)
  })

  test('refuses a code used by another request between the lookup and the use', async () => {
    const w = world()
    await w.start('ann@example.com')
    const racing = {
      ...w.e,
      DB: {
        ...w.e.DB,
        batch: w.e.DB.batch.bind(w.e.DB),
        prepare(sql: string) {
          if (sql.startsWith('DELETE FROM login_codes WHERE address_hash = ? AND code_hash = ?')) {
            w.sql.exec('DELETE FROM login_codes')
          }
          return w.e.DB.prepare(sql)
        },
      },
    }
    const answer = await sessionRequest(
      post('/session/email/verify', { address: 'ann@example.com', code: w.codeSent() }),
      racing,
      NOW
    )
    assert.equal(answer.status, 401)
    assert.deepEqual(await bodyOf(answer), { error: 'invalid_code', reason: 'expired' })
    assert.equal(w.sql.prepare('SELECT * FROM accounts').all().length, 0)
    assert.equal(w.sql.prepare('SELECT * FROM sessions').all().length, 0)
  })

  test('lets one of two requests with the right code in, at the same moment', async () => {
    const w = world()
    await w.start('ann@example.com')
    const code = w.codeSent()
    const answers = await Promise.all([
      w.verify('ann@example.com', code),
      w.verify('ann@example.com', code),
    ])
    assert.deepEqual(answers.map(each => each.status).sort(), [200, 401])
  })
})

describe('connecting Google to an account', () => {
  const NOW = new Date('2026-11-16T12:00:00.000Z')
  const withDb = () => {
    const { db, sql } = d1Db()
    return { sql, e: { ...env, DB: db } satisfies Env }
  }
  const googleAs = (claims: Record<string, unknown>) =>
    fakeGoogle({
      exchangeCode: async () => ({
        refresh_token: REFRESH_TOKEN,
        access_token: 'access-1',
        expires_in: 3600,
        scope: `openid email ${DRIVE_SCOPE}`,
        id_token: 'id-token',
        claims: { name: 'Ann', ...claims },
      }),
    } as never).google
  const callback = async (
    e: Env,
    google: GoogleApi,
    bearer?: string
  ): Promise<{ status: number; session?: { access_token: string }; error?: string }> => {
    const request = new Request(
      bearer ? 'https://chordless.test/oauth/link' : 'https://chordless.test/oauth/callback',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify({ code: 'c', redirect_uri: 'https://chordless.test' }),
      }
    )
    const response = await googleRequest(request, e, google, NOW)
    return { status: response.status, ...((await response.json()) as object) }
  }
  const accountOfToken = async (e: Env, token?: string) =>
    token ? (await verifyAccessToken(token, e, NOW))?.accountId : undefined
  /** An account that signed in by an emailed code, with a session */
  const emailAccount = async (e: Env, sql: ReturnType<typeof withDb>['sql'], address: string) => {
    const id = `acct-${address}`
    const at = NOW.toISOString()
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(id, at)
    sql
      .prepare(
        "INSERT INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at) VALUES ('email', ?, ?, ?, ?, ?)"
      )
      .run(address, id, address, at, at)
    sql
      .prepare('INSERT INTO account_emails (email, account_id, created_at) VALUES (?, ?, ?)')
      .run(address, id, at)
    return {
      id,
      token: await signAccessToken({ accountId: id, sessionId: 's1', email: address }, e, NOW),
    }
  }

  test('adds the Google login to the account of the session it is made from, whatever its address', async () => {
    const { e, sql } = withDb()
    const mine = await emailAccount(e, sql, 'ann@hotmail.example')
    const answer = await callback(
      e,
      googleAs({ sub: 'g-1', email: 'ann@gmail.example', email_verified: true }),
      mine.token
    )
    assert.equal(answer.status, 200)
    assert.equal(await accountOfToken(e, answer.session?.access_token), mine.id)
    const logins = sql
      .prepare('SELECT provider FROM account_identities WHERE account_id = ? ORDER BY provider')
      .all(mine.id)
      .map(row => row.provider)
    assert.deepEqual(logins, ['email', 'google'])
    // (and again: nothing more is made)
    const again = await callback(
      e,
      googleAs({ sub: 'g-1', email: 'ann@gmail.example' }),
      mine.token
    )
    assert.equal(await accountOfToken(e, again.session?.access_token), mine.id)
  })

  test('is refused when that Google login is already on another account', async () => {
    const { e, sql } = withDb()
    const first = await callback(e, googleAs({ sub: 'g-1', email: 'ann@gmail.example' }))
    const theirs = await accountOfToken(e, first.session?.access_token)
    const mine = await emailAccount(e, sql, 'bob@hotmail.example')
    const answer = await callback(
      e,
      googleAs({ sub: 'g-1', email: 'ann@gmail.example' }),
      mine.token
    )
    assert.equal(answer.status, 409)
    assert.equal(answer.error, 'google_in_use')
    assert.notEqual(theirs, mine.id)
    const row = sql
      .prepare("SELECT account_id FROM account_identities WHERE provider = 'google'")
      .get()
    assert.equal(row?.account_id, theirs, 'it stays where it was')
  })

  test('refuses an explicit link with no credentials, or a bearer without a signing key', async () => {
    const { e } = withDb()
    const google = googleAs({ sub: 'g-1', email: 'ann@example.com' })
    const noCredentials = await googleRequest(
      post('/oauth/link', { code: 'c', redirect_uri: 'https://chordless.test' }),
      e,
      google,
      NOW
    )
    assert.equal(noCredentials.status, 401)
    assert.equal((await callback({ ...e, SESSION_SIGNING_KEY: '' }, google, 'unused')).status, 401)
  })

  test('requires a current session to link Google', async () => {
    const { e } = withDb()
    const answer = await callback(
      e,
      googleAs({ sub: 'g-2', email: 'cat@gmail.example' }),
      'garbage'
    )
    assert.equal(answer.status, 401)
  })

  test('is the account of an emailed sign-in of the same address, if Google says it has verified it', async () => {
    const { e, sql } = withDb()
    const mine = await emailAccount(e, sql, 'ann@example.com')
    const answer = await callback(
      e,
      googleAs({ sub: 'g-3', email: 'Ann@Example.com', email_verified: true })
    )
    assert.equal(await accountOfToken(e, answer.session?.access_token), mine.id)
    // (not when Google has not verified it, or the address is another)
    const unverified = await callback(e, googleAs({ sub: 'g-4', email: 'ann@example.com' }))
    assert.notEqual(await accountOfToken(e, unverified.session?.access_token), mine.id)
    const other = await callback(
      e,
      googleAs({ sub: 'g-5', email: 'ann+x@example.com', email_verified: true })
    )
    assert.notEqual(await accountOfToken(e, other.session?.access_token), mine.id)
  })
})

const handleAccount = (request: Request, env: Env) =>
  handleRequest(request, env, { waitUntil() {} })

describe('the account', () => {
  const NOW = new Date('2026-11-18T12:00:00.000Z')
  const withDb = () => {
    const { db, sql } = d1Db()
    return { sql, e: { ...env, DB: db } satisfies Env }
  }
  const emailAccount = async (
    e: Env,
    sql: ReturnType<typeof withDb>['sql'],
    address: string,
    name: string | null = null
  ) => {
    const id = `acct-${address}`
    const at = NOW.toISOString()
    sql
      .prepare('INSERT INTO accounts (account_id, created_at, name) VALUES (?, ?, ?)')
      .run(id, at, name)
    sql
      .prepare(
        "INSERT INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at) VALUES ('email', ?, ?, ?, ?, ?)"
      )
      .run(address, id, address, at, at)
    return {
      id,
      token: await signAccessToken({ accountId: id, sessionId: 's1', email: address }, e),
    }
  }
  const ask = async (e: Env, method: string, token?: string, body?: unknown) => {
    const response = await handleAccount(
      new Request('https://chordless.test/api/account', {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      e
    )
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  }

  test('says the name and every address of the person asking, and nothing of anyone else', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example', 'Ann Lee')
    await emailAccount(e, sql, 'bob@hotmail.example', 'Bob')
    sql
      .prepare(
        "INSERT INTO account_identities (provider, sub, account_id, email, created_at, last_seen_at) VALUES ('google', 'g-1', ?, 'ann@gmail.example', ?, ?)"
      )
      .run(ann.id, NOW.toISOString(), NOW.toISOString())
    const answer = await ask(e, 'GET', ann.token)
    assert.equal(answer.status, 200)
    assert.deepEqual(answer.body, {
      name: 'Ann Lee',
      emails: [
        { email: 'ann@hotmail.example', provider: 'email' },
        { email: 'ann@gmail.example', provider: 'google' },
      ],
      googleEmail: 'ann@gmail.example',
    })
  })

  test('has no name until one is given, and no Google address until one is joined', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example')
    const answer = await ask(e, 'GET', ann.token)
    assert.equal(answer.body.name, null)
    assert.equal(answer.body.googleEmail, null)
  })

  test('passes on a refusal from session middleware for an old client', async () => {
    const { e } = withDb()
    const old = new jose.UnsecuredJWT({}).setIssuer('https://accounts.google.com').encode()
    assert.deepEqual(await ask(e, 'GET', old), { status: 401, body: { error: UPDATE_REQUIRED } })
  })

  test('keeps the Worker error response when the Cloudflare D1 database is unavailable', async t => {
    const { db, sql, fail } = d1Db()
    const e = { ...env, DB: db }
    const ann = await emailAccount(e, sql, 'ann@hotmail.example')
    fail(true)
    const log = t.mock.method(console, 'error', () => {})
    assert.deepEqual(await ask(e, 'GET', ann.token), {
      status: 500,
      body: { error: 'Internal server error', message: 'Internal server error' },
    })
    assert.equal(log.mock.callCount(), 1)
    assert.equal(log.mock.calls[0].arguments[1], 'D1 is down')
  })

  test('checks the session before reading JSON and preserves the account error bodies', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example')
    const put = (body: string, token?: string) =>
      handleAccount(
        new Request('https://chordless.test/api/account', {
          method: 'PUT',
          body,
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }),
        e
      )
    const denied = await put('{')
    assert.equal(denied.status, 401)
    assert.deepEqual(await denied.json(), { error: 'Sign in first' })
    for (const [body, error] of [
      ['{', 'The body is not JSON'],
      ['null', 'The body is not an object'],
      ['{}', 'A name is needed'],
    ]) {
      const answer = await put(body, ann.token)
      assert.equal(answer.status, 400)
      assert.deepEqual(await answer.json(), { error })
    }
    assert.equal((await put('{"name":"Ann"}', ann.token)).status, 200)
  })

  test('retiring v1 mid-session refuses a valid write before reading it, and rollback accepts it', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example', 'Ann')
    const request = new Request('https://chordless.test/api/account', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ann.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ann Lee' }),
    })
    const retired = await handleRequest(
      request,
      {
        ...e,
        apiVersions: { supported: [2], retired: [1] },
      },
      { waitUntil() {} }
    )
    assert.equal(retired.status, 410)
    assert.deepEqual(await retired.json(), { error: 'CLIENT_UPDATE_REQUIRED' })
    assert.equal(request.bodyUsed, false)
    assert.equal((await ask(e, 'GET', ann.token)).body.name, 'Ann')
    assert.equal((await handleAccount(request, e)).status, 200)
    assert.equal((await ask(e, 'GET', ann.token)).body.name, 'Ann Lee')
  })

  test('account names round trip with whitespace normalized, leaving other accounts unchanged', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example')
    const bob = await emailAccount(e, sql, 'bob@hotmail.example', 'Bob')
    const words = fc.array(
      fc.string({ unit: fc.constantFrom('A', '𠮷', '野', 'é'), minLength: 1, maxLength: 12 }),
      { minLength: 1, maxLength: 7 }
    )
    await fc.assert(
      fc.asyncProperty(
        words,
        fc.constantFrom('  ', '\t', '\n', ' \u00a0 '),
        async (parts, space) => {
          const expected = parts.join(' ')
          const name = space + parts.join(space) + space
          const updated = await ask(e, 'PUT', ann.token, { name })
          assert.equal(updated.status, 200)
          assert.equal(accountSchema.parse(updated.body).name, expected)
          assert.deepEqual(await ask(e, 'GET', ann.token), updated)
          const other = await ask(e, 'GET', bob.token)
          assert.equal(accountSchema.parse(other.body).name, 'Bob')
        }
      ),
      {
        seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
        numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 100),
      }
    )
  })

  test('account names allow 100 Unicode code points after normalizing whitespace', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example')
    const name = `${'𠮷'.repeat(98)} 野`
    const saved = await ask(e, 'PUT', ann.token, { name: `  ${name.replace(' ', '  ')}  ` })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.name, name)
    assert.equal((await ask(e, 'PUT', ann.token, { name: `${name}𠮷` })).status, 400)
    assert.equal((await ask(e, 'GET', ann.token)).body.name, name)
  })

  test('sets the name, tidied, and says the account as it is now', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example')
    const answer = await ask(e, 'PUT', ann.token, { name: '  Ann   Lee ' })
    assert.equal(answer.status, 200)
    assert.equal(answer.body.name, 'Ann Lee')
    const row = sql.prepare('SELECT name FROM accounts WHERE account_id = ?').get(ann.id)
    assert.equal(row?.name, 'Ann Lee')
  })

  test('refuses a name that is not one: empty, too long, or not text', async () => {
    const { e, sql } = withDb()
    const ann = await emailAccount(e, sql, 'ann@hotmail.example', 'Ann')
    for (const name of ['', '   ', 'x'.repeat(101), 'Ann\0Lee', 'Ann\ud800', 5, null, undefined]) {
      assert.equal((await ask(e, 'PUT', ann.token, { name })).status, 400, String(name))
    }
    assert.equal((await ask(e, 'GET', ann.token)).body.name, 'Ann')
  })

  test('is for a signed-in person only, and not set up without a database', async () => {
    const { e } = withDb()
    assert.equal((await ask(e, 'GET')).status, 401)
    assert.equal((await ask(e, 'GET', 'garbage')).status, 401)
    const { DB: _db, ...noDb } = e
    assert.equal((await ask(noDb, 'GET')).status, 503)
  })

  test('is given the name Google gave at a first sign-in, which a name given later replaces and Google never does', async () => {
    const { e } = withDb()
    const { google } = fakeGoogle({
      exchangeCode: async () => ({
        refresh_token: REFRESH_TOKEN,
        access_token: 'a',
        expires_in: 3600,
        scope: 'openid email',
        id_token: 'id',
        claims: {
          email: 'ann@gmail.example',
          sub: 'g-9',
          name: 'Ann From Google',
          email_verified: true,
        },
      }),
    } as never)
    const signIn = async () => {
      const response = await googleRequest(
        post('/oauth/callback', { code: 'c', redirect_uri: 'https://chordless.test' }),
        e,
        google
      )
      return ((await response.json()) as { session: { access_token: string } }).session.access_token
    }
    const token = await signIn()
    assert.equal((await ask(e, 'GET', token)).body.name, 'Ann From Google')
    await ask(e, 'PUT', token, { name: 'Annie' })
    await signIn()
    assert.equal(
      (await ask(e, 'GET', token)).body.name,
      'Annie',
      'a later sign-in does not undo it'
    )
  })

  test('takes Google’s name for an emailed account that has none, when Google is joined to it', async () => {
    const { e, sql } = withDb()
    const mine = await emailAccount(e, sql, 'ann@hotmail.example')
    const { google } = fakeGoogle({
      exchangeCode: async () => ({
        refresh_token: REFRESH_TOKEN,
        access_token: 'a',
        expires_in: 3600,
        scope: 'openid email',
        id_token: 'id',
        claims: { email: 'ann@gmail.example', sub: 'g-10', name: 'Ann G', email_verified: true },
      }),
    } as never)
    await googleRequest(
      new Request('https://chordless.test/oauth/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mine.token}` },
        body: JSON.stringify({ code: 'c', redirect_uri: 'https://chordless.test' }),
      }),
      e,
      google,
      NOW
    )
    assert.equal((await ask(e, 'GET', mine.token)).body.name, 'Ann G')
  })
})

describe('the session cookie', () => {
  const NOW = new Date('2026-11-16T12:00:00.000Z')
  const day = 24 * 60 * 60 * 1000
  const later = (ms: number) => new Date(NOW.getTime() + ms)
  const withDb = () => {
    const { db, sql } = d1Db()
    return { sql, env: { ...env, DB: db } satisfies Env }
  }
  type Tokens = { access_token: string; refresh_token: string; expires_in: number }
  const NAME = '__Host-chordless_session'
  const cookieOf = (response: Response) => response.headers.get('Set-Cookie') ?? ''
  const cookieValue = (response: Response) =>
    new RegExp(`^${NAME}=([^;]*)`).exec(cookieOf(response))?.[1]
  const withCookie = (path: string, value: string, body: unknown = {}, method = 'POST') =>
    new Request(`https://chordless.test${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: `other=1; ${NAME}=${value}` },
      body: method === 'GET' ? undefined : JSON.stringify(body),
    })
  const signedIn = async (e: Env) => {
    const { google } = fakeGoogle()
    const response = await googleRequest(
      post('/oauth/callback', { code: 'c', redirect_uri: 'https://chordless.test' }),
      e,
      google,
      NOW
    )
    return { response, session: (await bodyOf(response)).session as Tokens }
  }

  test('is set at sign-in: the refresh token, for the whole origin, HttpOnly, SameSite=Strict, 400 days', async () => {
    const { env: e } = withDb()
    const { response, session } = await signedIn(e)
    assert.equal(
      cookieOf(response),
      `${NAME}=${session.refresh_token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=34560000`
    )
  })

  test('has no prefix and is not Secure over plain http (development on localhost)', async () => {
    const { env: e } = withDb()
    const { session } = await signedIn(e)
    const answer = await sessionRequest(
      new Request('http://localhost:5173/session/cookie', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      }),
      e,
      NOW
    )
    assert.equal(
      cookieOf(answer),
      `chordless_session=${session.refresh_token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000`
    )
  })

  test('is set by every way of signing in, and by renewing a token from before', async () => {
    const { env: e } = withDb()
    const blob = await encryptBlob(blobData(), e)
    const upgraded = await sessionRequest(post('/session/upgrade', { blob }), e, NOW)
    const tokens = (await bodyOf(upgraded.clone())) as Tokens
    assert.equal(cookieValue(upgraded), tokens.refresh_token)
    const renewed = await sessionRequest(
      post('/session/token', { refresh_token: tokens.refresh_token }),
      e,
      later(1000)
    )
    assert.equal(cookieValue(renewed), tokens.refresh_token)
  })

  test('says who is asking, with no Authorization header', async () => {
    const { env: e } = withDb()
    const { session } = await signedIn(e)
    const answer = await handleAccount(
      withCookie('/api/account', session.refresh_token, {}, 'GET'),
      e
    )
    assert.equal(answer.status, 200)
    const nobody = await handleAccount(withCookie('/api/account', 'garbage', {}, 'GET'), e)
    assert.equal(nobody.status, 401)
  })

  test('is set again by /session/cookie, and a refresh token from before is swapped for it, as often as asked', async () => {
    const { env: e } = withDb()
    const { session } = await signedIn(e)
    const again = await sessionRequest(withCookie('/session/cookie', session.refresh_token), e, NOW)
    assert.equal(again.status, 200)
    assert.equal(cookieValue(again), session.refresh_token)
    for (const at of [1000, 2000]) {
      const swapped = await sessionRequest(
        post('/session/cookie', { refresh_token: session.refresh_token }),
        e,
        later(at)
      )
      assert.equal(swapped.status, 200)
      assert.equal(cookieValue(swapped), session.refresh_token)
    }
  })

  test('is removed, and the page told it is signed out, when neither the cookie nor a token is good', async () => {
    const { env: e } = withDb()
    const { session } = await signedIn(e)
    await revokeSession(e.DB, session.refresh_token, NOW)
    for (const request of [
      withCookie('/session/cookie', session.refresh_token),
      post('/session/cookie', { refresh_token: session.refresh_token }),
      post('/session/cookie', {}),
    ]) {
      const answer = await sessionRequest(request, e, later(1000))
      assert.equal(answer.status, 401)
      assert.equal((await bodyOf(answer)).error, 'signed_out')
      assert.match(cookieOf(answer), /^__Host-chordless_session=; .*Max-Age=0$/)
    }
  })

  test('ends at sign-out, by the cookie alone, and is removed', async () => {
    const { env: e } = withDb()
    const { session } = await signedIn(e)
    const out = await sessionRequest(withCookie('/session/logout', session.refresh_token), e)
    assert.equal(out.status, 200)
    assert.match(cookieOf(out), /Max-Age=0$/)
    assert.equal(await lookupSession(e.DB, session.refresh_token, later(1000)), null)
  })

  test('costs one read a request: its last use is written at most once a day, and moves its end on', async () => {
    const { env: e, sql } = withDb()
    const { session } = await signedIn(e)
    const row = () =>
      sql.prepare('SELECT last_used_at, expires_at FROM sessions').get() as {
        last_used_at: string
        expires_at: string
      }
    assert.ok(await lookupSession(e.DB, session.refresh_token, later(day / 2)))
    assert.equal(row().last_used_at, NOW.toISOString())
    assert.ok(await lookupSession(e.DB, session.refresh_token, later(day)))
    assert.equal(row().last_used_at, later(day).toISOString())
    assert.equal(row().expires_at, later(day + 400 * day).toISOString())
  })

  test('is looked up only for its own secret, or the one before it of a session from when tokens were replaced', async () => {
    const { env: e, sql } = withDb()
    const { session } = await signedIn(e)
    const [id, secret] = session.refresh_token.split('.')
    assert.equal(await lookupSession(e.DB, `${id}.${'x'.repeat(43)}`, NOW), null)
    sql
      .prepare(
        'UPDATE sessions SET previous_hash = token_hash, token_hash = ? WHERE session_id = ?'
      )
      .run(await sha256Hex('w'.repeat(43)), id)
    assert.equal((await lookupSession(e.DB, `${id}.${secret}`, NOW))?.sessionId, id)
  })

  test('is set again with no body, and ended with none, through the router', async () => {
    const { env: e } = withDb()
    const { session } = await signedIn(e)
    const bare = (path: string) =>
      new Request(`https://chordless.test${path}`, {
        method: 'POST',
        headers: { Cookie: `${NAME}=${session.refresh_token}` },
      })
    const again = await handleRequest(bare('/session/cookie'), e, { waitUntil() {} })
    assert.equal(again.status, 200)
    assert.equal(cookieValue(again), session.refresh_token)
    const out = await handleRequest(bare('/session/logout'), e, { waitUntil() {} })
    assert.equal(out.status, 200)
    assert.equal(await lookupSession(e.DB, session.refresh_token, NOW), null)
  })

  test('links Google to the account it is the session of', async () => {
    const { env: e, sql } = withDb()
    const { session } = await signedIn(e)
    const { google } = fakeGoogle({
      exchangeCode: async () => ({
        refresh_token: REFRESH_TOKEN,
        access_token: 'access-1',
        expires_in: 3600,
        scope: 'openid email',
        id_token: 'id-token',
        claims: { email: 'second@example.com', sub: 'sub-2', email_verified: true },
      }),
    } as never)
    const linked = await googleRequest(
      withCookie('/oauth/link', session.refresh_token, {
        code: 'c',
        redirect_uri: 'https://chordless.test',
      }),
      e,
      google,
      NOW
    )
    assert.equal(linked.status, 200)
    const accounts = sql.prepare('SELECT DISTINCT account_id FROM account_identities').all()
    assert.equal(accounts.length, 1)
    const ordinary = await googleRequest(
      withCookie('/oauth/callback', session.refresh_token, {
        code: 'c',
        redirect_uri: 'https://chordless.test',
      }),
      e,
      fakeGoogle({
        exchangeCode: async () => ({
          refresh_token: REFRESH_TOKEN,
          access_token: 'access-3',
          expires_in: 3600,
          scope: 'openid email',
          id_token: 'id-token',
          claims: { email: 'third@example.com', sub: 'sub-3', email_verified: true },
        }),
      } as never).google,
      NOW
    )
    assert.equal(ordinary.status, 200)
    assert.equal(sql.prepare('SELECT DISTINCT account_id FROM account_identities').all().length, 2)
  })
})

test('OAuth login and explicit linking use the Google client supplied to that request', async () => {
  const { db, sql } = d1Db()
  try {
    const bindings = { ...env, DB: db, GOOGLE_REDIRECT_URI: 'https://chordless.test' }
    const { google, calls } = fakeGoogle()
    const send = (path: string, cookie?: string) => {
      const request = post(path, { code: 'c' })
      if (cookie) request.headers.set('Cookie', cookie)
      return handleRequest(request, bindings, { waitUntil() {} }, google)
    }
    assert.equal((await send('/oauth/link')).status, 401)
    assert.equal(calls.length, 0)
    const login = await send('/oauth/callback')
    assert.equal(login.status, 200)
    const cookie = login.headers.get('Set-Cookie')?.split(';')[0]
    assert.ok(cookie)
    const linked = await send('/oauth/link', cookie)
    assert.equal(linked.status, 200)
    assert.equal(calls.length, 2)
    assert.ok(linked.headers.has('Set-Cookie'))
  } finally {
    sql.close()
  }
})

test('a session issued by any sign-in method survives renewal and ends at logout', async () => {
  const renew = fc.constantFrom('cookie', 'swap', 'refresh')
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('google', 'upgrade', 'code', 'link'),
      fc.array(renew, { minLength: 1, maxLength: 5 }),
      fc.boolean(),
      async (method, steps, logoutByCookie) => {
        const { db, sql } = d1Db()
        try {
          let mail = ''
          const e: Env = {
            ...env,
            DB: db,
            EMAIL: {
              send: async message => {
                mail = message.text
                return { messageId: 'test' }
              },
            },
          }
          const { google } = fakeGoogle()
          const send = async (path: string, status: number, body?: unknown, cookie?: string) => {
            const route = internalRoutes.find(r => r.path === path && r.method === 'post')
            assert.ok(route, path)
            checkInput(route, body)
            const request = post(path, body)
            if (cookie) request.headers.set('Cookie', cookie)
            const response = await handleRequest(request, e, { waitUntil() {} }, google)
            assert.equal(response.status, status, path)
            return checkAnswer(route, response)
          }
          const address = 'ann@example.com'
          const next = '/songs'
          async function login() {
            if (method === 'google') {
              const { data, headers } = await send('/oauth/callback', 200, {
                code: 'c',
                redirect_uri: 'https://chordless.test',
              })
              return { data: data.session as Record<string, unknown>, headers }
            }
            if (method === 'upgrade')
              return send('/session/upgrade', 200, { blob: await encryptBlob(blobData(), e) })
            await send('/session/email/start', 200, { address, next })
            const id = /\/sign-in\/([A-Za-z0-9_-]+)/.exec(mail)?.[1]
            assert.ok(id)
            const peek = await send('/session/email/link/peek', 200, { id })
            assert.equal(peek.data.address, address)
            assert.equal(peek.data.next, next)
            const result =
              method === 'link'
                ? await send('/session/email/link', 200, { id })
                : await send('/session/email/verify', 200, { address, code: peek.data.code })
            assert.equal(result.data.email, address)
            if (method === 'link') assert.equal(result.data.next, next)
            await send('/session/email/link/peek', 401, { id })
            return result
          }
          const { data, headers } = await login()
          const refresh_token = data.refresh_token
          assert.equal(typeof refresh_token, 'string')
          const cookie = `__Host-chordless_session=${refresh_token}`
          const checkCookie = (headers: Headers) =>
            assert.equal(headers.get('Set-Cookie')?.split(';')[0], cookie)
          checkCookie(headers)
          for (const step of steps) {
            const result =
              step === 'refresh'
                ? await send('/session/token', 200, { refresh_token })
                : step === 'swap'
                  ? await send('/session/cookie', 200, { refresh_token })
                  : await send('/session/cookie', 200, undefined, cookie)
            checkCookie(result.headers)
            if (step === 'refresh') assert.equal(result.data.refresh_token, refresh_token)
            else assert.equal(result.data.signed_in, true)
          }
          const out = logoutByCookie
            ? await send('/session/logout', 200, undefined, cookie)
            : await send('/session/logout', 200, { refresh_token })
          assert.match(out.headers.get('Set-Cookie') ?? '', /Max-Age=0$/)
          const after = await send('/session/cookie', 401, undefined, cookie)
          assert.equal(after.data.error, 'signed_out')
          await send('/session/token', 401, { refresh_token })
        } finally {
          sql.close()
        }
      }
    ),
    {
      seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261221),
      numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 40),
    }
  )
})
