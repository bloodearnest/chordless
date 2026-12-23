/** Exercise the published client's wire format and conflict handling against today's Worker. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { personalDataTransport, type SpaceDataTransport } from '../src/js/space-data.ts'
import type { SpaceOp, SpaceSetlist } from '../src/js/space-data-types.ts'
import type { WorkerConnection } from '../src/js/worker-call.ts'
import { modelRequest } from '../tests/contract-request.ts'
import { d1Db } from '../tests/d1-db.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { protectedReleases } from './released-api.ts'

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

async function exercise(dir: string) {
  const released: typeof import('../src/js/space-data.ts') = await import(
    pathToFileURL(`${dir}/src/js/space-data.ts`).href
  )
  const { mergeSpaceRecord }: typeof import('../src/js/space-data-merge.ts') = await import(
    pathToFileURL(`${dir}/src/js/space-data-merge.ts`).href
  )
  const { db, sql } = d1Db()
  try {
    const env = {
      DB: db,
      SESSION_SIGNING_KEY: key(),
      GOOGLE_CLIENT_ID: 'test',
      GOOGLE_CLIENT_SECRET: 'test',
      JWE_ENCRYPTION_KEY: key(),
      ASSETS: { fetch: async () => new Response() },
    }
    const now = new Date().toISOString()
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('me', now)
    const token = await signAccessToken(
      { accountId: 'me', sessionId: 's', email: 'me@example.com' },
      env
    )
    const connection: WorkerConnection = {
      origin: 'https://example.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        request.headers.set('Authorization', `Bearer ${token}`)
        return modelRequest(request, env)
      },
    }
    const leaders = {
      names: async () => new Map([['leader', 'Sam']]),
      idFor: async (name: string) => {
        assert.equal(name, 'Sam')
        return 'leader'
      },
    }
    const old = released.personalDataTransport(connection, leaders)
    const current = personalDataTransport(connection, leaders)
    const id = 'sunday'
    const put = (record: SpaceSetlist, baseVersion: number | null): SpaceOp => ({
      id,
      kind: 'setlist',
      op: 'put',
      record,
      baseVersion,
    })
    const read = async (client: SpaceDataTransport, etag: string | null = null) => {
      const result = await client.read({ all: true, etag })
      assert.ok('data' in result && result.etag)
      return result
    }
    const first = {
      setlistId: id,
      date: '2026-12-20',
      time: '',
      type: '',
      name: 'Sunday',
      leaderId: null,
      createdBy: 'me@example.com',
      createdAt: now,
      body: {},
      songs: [],
      version: 0,
      modifiedAt: now,
    }
    assert.deepEqual(await old.write([put(first, null)]), [{ status: 'ok', version: 1 }])
    const { data, etag } = await read(old)
    const [base] = data.setlists
    assert.equal(base.version, 1)
    assert.deepEqual(await old.read({ all: true, etag }), { unchanged: true })

    // The published client edits offline while a newer client adds metadata and a leader.
    const offline = { ...base, name: 'Evening' }
    const newer = { ...base, leaderId: 'leader', body: { future: { value: 42 } } }
    assert.deepEqual(await current.write([put(newer, 1)]), [{ status: 'ok', version: 2 }])
    const [stale] = await old.write([put(offline, 1)])
    assert.ok(stale.status === 'conflict')
    const remote = stale.current as SpaceSetlist
    assert.equal(remote.version, 2)
    assert.equal(remote.leaderId, 'leader')
    const merged = mergeSpaceRecord('setlist', base, offline, remote)
    assert.equal(merged.conflict, false)
    assert.deepEqual(await old.write([put(merged.record as SpaceSetlist, remote.version)]), [
      { status: 'ok', version: 3 },
    ])
    const [saved] = (await read(current, etag)).data.setlists
    assert.equal(saved.version, 3)
    assert.equal(saved.name, offline.name)
    assert.equal(saved.leaderId, newer.leaderId)
    assert.deepEqual(saved.body, newer.body)

    // An outstanding edit must not recreate a deleted setlist.
    assert.deepEqual(await current.write([{ id, kind: 'setlist', op: 'delete', baseVersion: 3 }]), [
      { status: 'ok', version: 0 },
    ])
    assert.deepEqual(await old.write([put(offline, 1)]), [{ status: 'missing' }])
    assert.deepEqual((await read(old)).data.setlists, [])
  } finally {
    sql.close()
  }
}

for (const { version } of protectedReleases()) {
  console.log(`Testing personal setlist sync from client ${version}`)
  // Keep relative imports in the released tree. Bare package imports resolve to the checkout's dependencies.
  const dir = mkdtempSync('.released-sync-')
  try {
    const source = execFileSync(
      'git',
      ['archive', `refs/tags/published/${version}`, 'src/js', 'src/text'],
      { maxBuffer: 32 * 1024 * 1024 }
    )
    execFileSync('tar', ['-xf', '-', '-C', dir], { input: source })
    await exercise(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
