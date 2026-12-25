/**
 * The in-memory server the sync model test runs against (`space-server-fake.ts`) is checked here
 * against the Worker's own handler for a person's setlists (`worker/src/personal-setlists.ts`), over the
 * real migrations on SQLite (`d1-db.ts`). The same random changes go to both, and every answer
 * (made, at what version, refused as stale, missing, or a conflict with what record) and what each then
 * holds must be the same. Where they differ, the fake is wrong, and a test run against it proves nothing.
 *
 * Also checked: that the records the model test makes are ones the Worker accepts, as the fake
 * does not validate.
 *
 * Seeded; `CHORDLESS_FUZZ_RUNS` and `CHORDLESS_FUZZ_SEED` look further.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import type { SpaceOp, SpaceOpResult, SpaceSetlist } from '../src/js/space-data-types.ts'
import type { Env } from '../worker/src/env.ts'
import {
  libraryCreated,
  personalChanges,
  personalList,
  personalResults,
} from '../worker/src/personal-contract.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { parseSetlist } from '../worker/src/space-data.ts'
import { contractRequest, modelRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'
import { entryFor, FakeServer, initialSetlist, MODEL } from './space-server-fake.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 200),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261207),
}

const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

const PERSONAL_LEADERS: Leaders = [
  { leaderId: null, leaderName: null },
  { leaderId: 'me', leaderName: null },
  { leaderId: null, leaderName: 'Sam' },
]
// (a team's leader is always a person: the Worker keeps no name for it, so a name is not sent to it)
const CHURCH_LEADERS: Leaders = [{ leaderId: null, leaderName: null }]

type Leaders = { leaderId: string | null; leaderName: string | null }[]

/** A server to compare with: what it writes, and what it holds */
interface RealServer {
  close(): void
  snapshot(etag?: string): Promise<Response>
  background(ops: SpaceOp[], account?: string): Promise<Response>
  postBatch(body: unknown): Promise<Response>
  write(ops: SpaceOp[]): Promise<SpaceOpResult[]>
  list(): Promise<SpaceSetlist[]>
}

const accountHeader = 'X-Chordless-Account'

function backgroundRoutes(env: Env, token: string, path: string, read: string) {
  const headers = { Authorization: `Bearer ${token}` }
  return {
    snapshot: (etag?: string) =>
      contractRequest(
        new Request(`https://example.test${path}${read}`, {
          headers: etag ? { ...headers, 'If-None-Match': etag } : headers,
        }),
        env
      ),
    background: (ops: SpaceOp[], account?: string) =>
      modelRequest(
        new Request(`https://example.test${path}/background-batch`, {
          method: 'POST',
          headers: {
            ...headers,
            'Content-Type': 'application/json',
            ...(account === undefined ? {} : { [accountHeader]: account }),
          },
          body: JSON.stringify({ ops }),
        }),
        env
      ),
  }
}

/** The Worker, with a person who has a library holding the model's songs */
async function personalServer(): Promise<RealServer> {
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
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('me', now)
  const token = await signAccessToken(
    { accountId: 'me', sessionId: 's', email: 'me@example.com' },
    env
  )
  const send = (method: string, path: string, body?: unknown) =>
    contractRequest(
      new Request(`https://example.test${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env
    )
  const library = libraryCreated.parse(await (await send('PUT', '/api/account/library')).json())
  for (const song of MODEL.songs)
    sql
      .prepare(
        `INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, ?, ?, 'S', 1, ?)`
      )
      .run(library.libraryId, `uuid-${song}`, song, now)
  const postBatch = (body: unknown) => send('POST', '/api/account/setlists/batch', body)
  return {
    close: () => sql.close(),
    ...backgroundRoutes(env, token, '/api/account/setlists', ''),
    postBatch,
    async write(ops: SpaceOp[]): Promise<SpaceOpResult[]> {
      personalChanges.parse({ ops })
      const response = await postBatch({ ops })
      assert.equal(response.status, 200)
      return personalResults.parse(await response.json()).results
    },
    async list(): Promise<SpaceSetlist[]> {
      const response = await send('GET', '/api/account/setlists')
      assert.equal(response.status, 200)
      return personalList.parse(await response.json()).setlists
    },
  }
}

/** The Worker, for a church's team: an administrator writing to its setlists, in a library holding the model's songs */
async function churchServer(): Promise<RealServer> {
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
  sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run('admin', now)
  const token = await signAccessToken(
    { accountId: 'admin', sessionId: 's', email: 'admin@example.com' },
    env
  )
  const request = (method: string, path: string, body?: unknown) =>
    new Request(`https://example.test${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const made = await modelRequest(
    request('POST', '/api/churches', { name: 'Church', country: 'GB', city: 'York' }),
    env
  )
  const { id } = (await made.json()) as { id: string }
  const team = sql.prepare('SELECT space_id FROM teams WHERE church_id = ?').get(id)
    ?.space_id as string
  const library = sql.prepare('SELECT library_id FROM libraries WHERE church_id = ?').get(id)
    ?.library_id as string
  for (const song of MODEL.songs)
    sql
      .prepare(
        `INSERT INTO library_songs (library_id, song_uuid, song_id, title, is_default, modified_at) VALUES (?, ?, ?, 'S', 1, ?)`
      )
      .run(library, `uuid-${song}`, song, now)
  return {
    close: () => sql.close(),
    ...backgroundRoutes(env, token, `/api/teams/${team}`, '/data'),
    postBatch: body => contractRequest(request('POST', `/api/teams/${team}/batch`, body), env),
    async write(ops) {
      const response = await modelRequest(request('POST', `/api/teams/${team}/batch`, { ops }), env)
      assert.equal(response.status, 200)
      return ((await response.json()) as { results: SpaceOpResult[] }).results
    },
    async list() {
      const response = await modelRequest(request('GET', `/api/teams/${team}/data?all=1`), env)
      assert.equal(response.status, 200)
      return ((await response.json()) as { setlists: SpaceSetlist[] }).setlists
    },
  }
}

// ---- what is sent ----

const word = fc.constantFrom(...MODEL.words)
const recordArb = (id: string, leaders: Leaders) =>
  fc
    .record({
      date: fc.constantFrom(...MODEL.dates),
      time: fc.constantFrom('', '10:30'),
      type: word,
      name: word,
      leader: fc.constantFrom(...leaders),
      body: fc.record({ k1: fc.nat(9), k2: fc.nat(9) }, { requiredKeys: [] }),
      songs: fc.uniqueArray(
        fc.record({
          id: fc.constantFrom(...MODEL.songs),
          key: fc.constantFrom(null, 'D', 'G'),
          tempo: fc.constantFrom(null, 90, 120),
          notes: fc.constantFrom('', 'n'),
        }),
        { selector: song => song.id, maxLength: 4 }
      ),
    })
    .map(r => ({
      setlistId: id,
      date: r.date,
      time: r.time,
      type: r.type,
      name: r.name,
      ...r.leader,
      createdBy: 'me@example.com',
      createdAt: '2026-12-01T00:00:00.000Z',
      body: { ...r.body },
      songs: r.songs.map(song =>
        entryFor(song.id, { key: song.key, tempo: song.tempo, notes: song.notes })
      ),
      version: 0,
      modifiedAt: '',
    }))

/** How a change names the version it is based on, relative to what is held when it is sent */
const baseArb = fc.constantFrom('none', 'current', 'stale', 'ahead', 'first')
type Base = typeof baseArb extends fc.Arbitrary<infer T> ? T : never

const opArb = (leaders: Leaders) =>
  fc
    .record({
      id: fc.constantFrom(...MODEL.setlists),
      op: fc.constantFrom('put', 'put', 'put', 'delete'),
      base: baseArb,
    })
    .chain(op => recordArb(op.id, leaders).map(record => ({ ...op, record })))

const batchesArb = (leaders: Leaders) =>
  fc.array(fc.array(opArb(leaders), { minLength: 1, maxLength: 3 }), { maxLength: 10 })

function resolve(base: Base, held: SpaceSetlist | undefined): number | null {
  const current = held?.version ?? 0
  switch (base) {
    case 'none':
      return null
    case 'current':
      return current || null
    case 'stale':
      return current > 1 ? current - 1 : 1
    case 'ahead':
      return current + 1
    case 'first':
      return 1
  }
}

/** A setlist as content, without when it was written */
const content = (list: SpaceSetlist) => {
  const { modifiedAt: _modified, ...rest } = list
  return JSON.parse(JSON.stringify(rest))
}
const sameResult = (a: SpaceOpResult, b: SpaceOpResult) => {
  assert.equal(a.status, b.status, `${JSON.stringify(a)} / ${JSON.stringify(b)}`)
  if (a.status === 'ok' && b.status === 'ok') assert.equal(a.version, b.version)
  if (a.status === 'conflict' && b.status === 'conflict')
    assert.deepEqual(a.current ? content(a.current as SpaceSetlist) : null, b.current ? content(b.current as SpaceSetlist) : null) // biome-ignore format: one line
}

// Deliberately bypass request-schema checks for these bodies. The Worker still
// owes the caller one result per change, including malformed entries.
function brokenChange(id: string, record: SpaceSetlist) {
  const put = { kind: 'setlist', op: 'put', id, baseVersion: 1, record }
  return fc.constantFrom(
    null,
    [],
    'setlist',
    {},
    { ...put, kind: 'other' },
    { ...put, op: 'other' },
    { ...put, id: '' },
    { ...put, baseVersion: undefined },
    { ...put, baseVersion: '1' },
    { kind: 'setlist', op: 'delete', id, baseVersion: 0 },
    { ...put, record: { ...record, setlistId: 'other' } },
    { ...put, record: { ...record, date: 'Sunday' } },
    { ...put, record: { ...record, songs: [entryFor('a', { tempo: -1 })] } },
    { ...put, record: { ...record, songs: [null] } }
  )
}

const mixedBatch = (leaders: Leaders) =>
  fc
    .constantFrom(...MODEL.setlists)
    .chain(id =>
      fc
        .tuple(recordArb(id, leaders), recordArb(id, leaders))
        .chain(([first, last]) =>
          fc
            .array(brokenChange(id, last), { minLength: 1, maxLength: 8 })
            .map(bad => ({ id, first, last, bad }))
        )
    )

for (const [name, make, leaders] of [
  ["a person's setlists", personalServer, PERSONAL_LEADERS],
  ["a church team's setlists", churchServer, CHURCH_LEADERS],
] as const) {
  test(`background batches for ${name} require the account that read the snapshot`, async () => {
    const real = await make()
    try {
      const snapshot = await real.snapshot()
      const account = snapshot.headers.get(accountHeader)
      const etag = snapshot.headers.get('ETag')
      assert.ok(account && etag)
      const unchanged = await real.snapshot(etag)
      assert.equal(unchanged.status, 304)
      assert.equal(unchanged.headers.get(accountHeader), account)
      await fc.assert(
        fc.asyncProperty(recordArb('L1', leaders), fc.boolean(), async (record, mismatch) => {
          const ops: SpaceOp[] = [
            { kind: 'setlist', op: 'delete', id: 'L1' },
            { kind: 'setlist', op: 'put', id: 'L1', baseVersion: null, record },
          ]
          const previous = await real.list()
          const rejected = await real.background(ops, mismatch ? 'another-account' : undefined)
          assert.equal(rejected.status, 412)
          assert.deepEqual(await real.list(), previous)
          const accepted = await real.background(ops, account)
          assert.equal(accepted.status, 200)
          assert.deepEqual((await real.list()).map(content), [content({ ...record, version: 1 })])
          const stale = await real.background(ops.slice(1), account)
          assert.equal(
            ((await stale.json()) as { results: SpaceOpResult[] }).results[0].status,
            'conflict'
          )
        }),
        params
      )
    } finally {
      real.close()
    }
  })

  test(`a bad change leaves its neighbours intact in ${name}`, async () => {
    await fc.assert(
      fc.asyncProperty(
        mixedBatch(leaders),
        fc.boolean(),
        async ({ id, first, last, bad }, full) => {
          const real = await make()
          try {
            const create = { kind: 'setlist', op: 'put', id, baseVersion: null, record: first }
            const update = { ...create, baseVersion: 1, record: last }
            const stale = { ...update, record: first }
            // Three valid changes, with a variable number of invalid entries between
            // the first two. Exercise the 100-change boundary without 97 writes.
            const invalid = full ? Array.from({ length: 97 }, (_, i) => bad[i % bad.length]) : bad
            const ops = [create, ...invalid, update, stale]
            const response = await real.postBatch({ ops })
            assert.equal(response.status, 200)
            const { results } = (await response.json()) as { results: SpaceOpResult[] }
            assert.deepEqual(
              results.map(result => result.status),
              ['ok', ...invalid.map(() => 'invalid'), 'ok', 'conflict']
            )
            assert.deepEqual(results[0], { status: 'ok', version: 1 })
            assert.deepEqual(results.at(-2), { status: 'ok', version: 2 })
            const expected = { ...last, version: 2 }
            sameResult(results[results.length - 1], { status: 'conflict', current: expected })
            assert.deepEqual((await real.list()).map(content), [content(expected)])

            // An oversized batch must reject all changes before applying the first delete.
            const remove = { kind: 'setlist', op: 'delete', id, baseVersion: 2 }
            const tooMany = await real.postBatch({ ops: Array(101).fill(remove) })
            assert.equal(tooMany.status, 400)
            assert.deepEqual((await real.list()).map(content), [content(expected)])
          } finally {
            real.close()
          }
        }
      ),
      params
    )
  })

  test(`the fake server answers every change, and holds what results, as the Worker does for ${name}`, async () => {
    await fc.assert(
      fc.asyncProperty(batchesArb(leaders), async batches => {
        const real = await make()
        try {
          const fake = new FakeServer()
          for (const batch of batches) {
            // (the base versions are resolved against what the fake holds: if the two ever differ, the lists below say so)
            const ops: SpaceOp[] = batch.map(op => {
              const base = resolve(op.base, fake.setlists.get(op.id))
              return op.op === 'delete'
                ? {
                    kind: 'setlist',
                    op: 'delete',
                    id: op.id,
                    baseVersion: op.base === 'none' ? undefined : base,
                  }
                : { kind: 'setlist', op: 'put', id: op.id, baseVersion: base, record: op.record }
            }) as SpaceOp[]
            const fromReal = await real.write(ops)
            const fromFake = fake.write(structuredClone(ops))
            assert.equal(fromReal.length, fromFake.length)
            fromReal.forEach((result, i) => {
              sameResult(result, fromFake[i])
            })
            const held = (await real.list())
              .map(content)
              .sort((a, b) => a.setlistId.localeCompare(b.setlistId))
            const model = [...fake.setlists.values()]
              .map(content)
              .sort((a, b) => a.setlistId.localeCompare(b.setlistId))
            assert.deepEqual(held, model)
          }
        } finally {
          real.close()
        }
      }),
      params
    )
  })
}

test('the records the sync model makes are ones the Worker accepts', () => {
  for (const id of MODEL.setlists) {
    const start = initialSetlist(id)
    parseSetlist(start, id)
    for (const date of [...MODEL.dates, MODEL.oldDate]) parseSetlist({ ...start, date }, id)
    for (const value of MODEL.words)
      parseSetlist({ ...start, name: value, time: value, type: value }, id)
    for (const song of MODEL.songs)
      for (const w of MODEL.words)
        parseSetlist({ ...start, songs: [entryFor(song, { key: w, notes: w })] }, id)
  }
})
