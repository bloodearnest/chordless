/**
 * The in-memory pad library the pad sets' model runs against (`tests/pad-server-fake.ts`), checked against the Worker's
 * own handler (`worker/src/library-pads.ts`) over the real migrations on SQLite and an in-memory bucket, for a church's
 * library with an admin, a writer and a reader. The same random calls go to both through the page's own client
 * (`src/js/storage/library-pads.ts`): listing the sets, publishing a whole set (as `replaceSet` does: stage every key,
 * then publish from the version it listed), staging audio, publishing from a version that is current, stale or none, a
 * name that is not one, a set's files, a file's audio, and the audio of a file listed before (a version since replaced). Every answer must be the same. Where they differ, the fake is
 * wrong.
 *
 * Ids and times are each side's own (a ULID and the clock, a counter in the fake), so they are compared by the order in
 * which they first appear.
 *
 * Seeded; `CHORDLESS_FUZZ_RUNS` and `CHORDLESS_FUZZ_SEED` look further:
 *   CHORDLESS_FUZZ_RUNS=1000 CHORDLESS_FUZZ_SEED=$RANDOM just test-node tests/pad-server-contract.node.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { callWorker, type WorkerConnection } from '../src/js/account/worker-call.ts'
import { PAD_FILE_KEYS } from '../src/js/media/pad-keys.ts'
import { LibraryPads } from '../src/js/storage/library-pads.ts'
import type { Env } from '../worker/src/env.ts'
import { signAccessToken } from '../worker/src/session-tokens.ts'
import { contractRequest } from './contract-request.ts'
import { d1Db } from './d1-db.ts'
import { FakePads, type PadRole } from './pad-server-fake.ts'

const params = {
  numRuns: Number(process.env.CHORDLESS_FUZZ_RUNS ?? 100),
  seed: Number(process.env.CHORDLESS_FUZZ_SEED ?? 20261212),
}
const LIBRARY = 'lib-church'
const BASE = `/api/v2/libraries/${LIBRARY}/pads`
const ROLES: PadRole[] = ['admin', 'writer', 'reader']
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')

/** The Worker, with a church whose library has a member of each role, and an R2 bucket in memory */
async function realPads(): Promise<(role: PadRole) => WorkerConnection> {
  const { db, sql } = d1Db()
  const now = new Date().toISOString()
  sql
    .prepare(
      "INSERT INTO churches (church_id, name, country, city, created_at, updated_at) VALUES ('c', 'Church', 'GB', 'York', ?, ?)"
    )
    .run(now, now)
  sql
    .prepare("INSERT INTO libraries (library_id, church_id, created_at) VALUES (?, 'c', ?)")
    .run(LIBRARY, now)
  for (const role of ROLES) {
    sql.prepare('INSERT INTO accounts (account_id, created_at) VALUES (?, ?)').run(role, now)
    sql
      .prepare(
        "INSERT INTO church_members (church_id, account_id, role, joined_at) VALUES ('c', ?, ?, ?)"
      )
      .run(role, role, now)
  }
  const objects = new Map<string, Uint8Array>()
  const env = {
    DB: db,
    SONG_BUCKET: {
      async list({ prefix, limit }: { prefix?: string; limit?: number }) {
        const found = [...objects]
          .filter(([name]) => name.startsWith(prefix ?? ''))
          .map(([name, bytes]) => ({ key: name, size: bytes.length }))
        return { objects: limit ? found.slice(0, limit) : found }
      },
      async delete(names: string | string[]) {
        for (const name of [names].flat()) objects.delete(name)
      },
      async get(name: string) {
        const bytes = objects.get(name)
        return bytes ? { body: new Blob([bytes as Uint8Array<ArrayBuffer>]).stream() } : null
      },
      async put(name: string, value: string | ArrayBuffer | Blob) {
        objects.set(name, new Uint8Array(await new Blob([value]).arrayBuffer()))
      },
    },
    SESSION_SIGNING_KEY: key(),
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ASSETS: { fetch: async () => new Response() },
  } as unknown as Env
  const tokens = new Map<PadRole, string>()
  for (const role of ROLES)
    tokens.set(
      role,
      await signAccessToken({ accountId: role, sessionId: role, email: `${role}@example.com` }, env)
    )
  return role => ({
    origin: 'https://example.test',
    fetch: async (input, init) => {
      const request = new Request(input, init)
      request.headers.set('Authorization', `Bearer ${tokens.get(role)}`)
      return contractRequest(request, env)
    },
  })
}

// ---- the calls ----

/** A key's audio: one of a few, so that the same audio comes up again (and has the same hash) */
const audioArb = fc.constantFrom('warm', 'bright', 'low').map(tone => tone)
/** A set's audio: mostly one tone for every key (so that any key of an old version differs from the new), sometimes mixed */
const setAudio = fc.oneof(
  { weight: 3, arbitrary: audioArb.map(tone => PAD_FILE_KEYS.map(() => tone)) },
  {
    weight: 1,
    arbitrary: fc.array(audioArb, {
      minLength: PAD_FILE_KEYS.length,
      maxLength: PAD_FILE_KEYS.length,
    }),
  }
)
const roleArb = fc.constantFrom(...ROLES)
const nameArb = fc.constantFrom('Warm', 'Bright', ' Warm ', 'Air')

type Call =
  | { do: 'list'; role: PadRole }
  | { do: 'upload'; role: PadRole; name: string; audio: string[] }
  | { do: 'stage'; role: PadRole; audio: string; type: string }
  | {
      do: 'publish'
      role: PadRole
      name: string
      /** Which audio was staged for each key (the first `staged` of them were), or a hash that is not one */
      audio: string[]
      staged: number
      /** The version it publishes from: none, or the n-th time either side has given (a stale one, or current) */
      expected: number | null
    }
  | { do: 'files'; role: PadRole; set: number }
  | { do: 'read'; role: PadRole; set: number; key: string }
  /** A file ref listed before, which may be of a version since replaced */
  | { do: 'read-listed'; role: PadRole; ref: number }

const callArb: fc.Arbitrary<Call> = fc.oneof(
  { weight: 2, arbitrary: fc.record({ do: fc.constant('list' as const), role: roleArb }) },
  {
    weight: 4,
    arbitrary: fc.record({
      do: fc.constant('upload' as const),
      role: roleArb,
      name: nameArb,
      audio: setAudio,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      do: fc.constant('stage' as const),
      role: roleArb,
      audio: fc.constantFrom('warm', ''),
      type: fc.constantFrom('audio/mpeg', 'audio/mpeg', 'audio/wav'),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant('publish' as const),
      role: roleArb,
      name: fc.oneof(nameArb, fc.constantFrom('', 'x'.repeat(101), 'a\nb')),
      audio: setAudio,
      staged: fc.constantFrom(PAD_FILE_KEYS.length, PAD_FILE_KEYS.length, 0, 3),
      expected: fc.option(fc.nat(6), { nil: null }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant('files' as const),
      role: roleArb,
      set: fc.constantFrom(0, 0, 1, 3),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant('read' as const),
      role: roleArb,
      set: fc.constantFrom(0, 0, 1, 3),
      key: fc.constantFrom(...PAD_FILE_KEYS.slice(0, 3), 'H'),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant('read-listed' as const),
      role: roleArb,
      ref: fc.nat(30),
    }),
  }
)

/** One side: its client, and the ids and times it has given, in the order they first came */
class Side {
  readonly ids: string[] = []
  readonly times: string[] = []
  /** The file refs it has listed, in order */
  readonly refs: string[] = []
  readonly connect: (role: PadRole) => WorkerConnection
  constructor(connect: (role: PadRole) => WorkerConnection) {
    this.connect = connect
  }
  id(value: string) {
    if (!this.ids.includes(value)) this.ids.push(value)
    return `set#${this.ids.indexOf(value)}`
  }
  time(value: string) {
    if (!this.times.includes(value)) this.times.push(value)
    return `time#${this.times.indexOf(value)}`
  }
  client(role: PadRole) {
    return new LibraryPads(this.connect(role), { library: LIBRARY })
  }
}

const bytes = (audio: string) => new TextEncoder().encode(audio) as Uint8Array<ArrayBuffer>

/** What a call answers on one side, with the side's own ids and times as their places in its order */
async function run(side: Side, call: Call): Promise<unknown> {
  try {
    const client = side.client(call.role)
    if (call.do === 'list') {
      return (await client.listSets()).map(set => ({
        ref: side.id(set.ref),
        name: set.name,
        modified: side.time(set.modified as string),
      }))
    }
    if (call.do === 'upload') {
      const read = async (padKey: string) =>
        bytes(call.audio[PAD_FILE_KEYS.findIndex(each => each === padKey)] as string)
      return { ref: side.id(await client.replaceSet(call.name, read)) }
    }
    const connection = side.connect(call.role)
    if (call.do === 'stage') {
      const response = await callWorker(
        {
          method: 'POST',
          path: `${BASE}/stage`,
          body: new Blob([call.audio], { type: call.type }),
        },
        connection
      )
      return await response.json()
    }
    if (call.do === 'publish') {
      const hashes: string[] = []
      for (const [index, audio] of call.audio.entries()) {
        if (index >= call.staged) {
          hashes.push('0'.repeat(64))
          continue
        }
        const response = await callWorker(
          {
            method: 'POST',
            path: `${BASE}/stage`,
            body: new Blob([audio], { type: 'audio/mpeg' }),
          },
          connection
        )
        hashes.push(((await response.json()) as { hash: string }).hash)
      }
      const expected = call.expected === null ? null : (side.times[call.expected] ?? 'never')
      const response = await callWorker(
        {
          method: 'POST',
          path: `${BASE}/publish`,
          body: { name: call.name, files: hashes, expected },
        },
        connection
      )
      return { ref: side.id(((await response.json()) as { ref: string }).ref) }
    }
    if (call.do === 'read-listed') {
      const ref = side.refs[call.ref % Math.max(1, side.refs.length)] ?? 'no-such-set:A'
      return new TextDecoder().decode(await client.read(ref))
    }
    const set = side.ids[call.set] ?? 'no-such-set'
    if (call.do === 'files') {
      const files = await client.listFiles(set)
      side.refs.push(...files.map(file => file.ref))
      // (a ref is the set's, a key, and the audio's hash: the set's id is the side's own)
      return files.map(file => ({
        ...file,
        ref: [side.id(set), ...file.ref.split(':').slice(1)].join(':'),
      }))
    }
    return new TextDecoder().decode(await client.read(`${set}:${call.key}`))
  } catch (error) {
    return { refused: (error as { status?: number }).status ?? String(error) }
  }
}

test('the fake pad library answers every call as the Worker does', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(callArb, { minLength: 1, maxLength: 14 }), async calls => {
      const fake = new FakePads()
      const sides = [new Side(role => fake.connection(role)), new Side(await realPads())]
      for (const [step, call] of calls.entries()) {
        const [fromFake, fromWorker] = [
          await run(sides[0] as Side, call),
          await run(sides[1] as Side, call),
        ]
        assert.deepEqual(fromFake, fromWorker, `step ${step}: ${JSON.stringify(call)}`)
      }
    }),
    params
  )
})
