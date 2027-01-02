import { answerOf } from '../account/api-answer.ts'
import type { Person, SongRecord, Space, SpaceOutboxRecord } from '../data-types.ts'
import { DB_VERSION } from '../release-versions.ts'
import { BackgroundStats } from '../telemetry/background.ts'
import { requestResult } from '../utils/idb.ts'
import { refreshUpcoming } from './background-refresh.ts'
import { type Delivery, deliveryFor, libraryName } from './background-setlists.ts'
import { DATA_VERSION, DATA_VERSION_HEADER } from './data-version.ts'
import { existing } from './existing-library.ts'
import { SpaceDataStore } from './space-data-store.ts'
import type { SpaceOp, SpaceSetlist } from './space-data-types.ts'
import { pushSpaceBatch } from './space-push.ts'

type Open = (name: string) => IDBOpenDBRequest

async function readExisting(open: Open, name: string, store: string, key: string) {
  const db = await existing(open, name, 1)
  if (!db) return
  try {
    return await requestResult(db.transaction(store).objectStore(store).get(key))
  } finally {
    db.close()
  }
}

/** Only reference songs already known to the library. Leave new imports for song sync. */
async function ready(db: IDBDatabase, entry: SpaceOutboxRecord) {
  if (entry.change.op === 'delete') return true
  const list = entry.change.record as SpaceSetlist
  const known = new Set((entry.base as SpaceSetlist | null)?.songs.map(song => song.songUuid))
  const added = list.songs.filter(song => !known.has(song.songUuid))
  if (!added.length) return true
  const songs = db.transaction('songs').objectStore('songs')
  const records = await Promise.all(
    added.map(song => requestResult<SongRecord | undefined>(songs.get(song.songUuid)))
  )
  return records.every(song => song?.version && !song.deletedAt)
}

async function wireChanges(db: IDBDatabase, ops: SpaceOp[], team: boolean) {
  const people = db.transaction('people').objectStore('people')
  return Promise.all(
    ops.map(async op => {
      const record = op.record as SpaceSetlist | undefined
      if (!record?.leaderId) return op
      const leader = await requestResult<Person | undefined>(people.get(record.leaderId))
      if (team && leader?.leaderEligible && !leader.deleted) return op
      const leaderName = leader?.name.trim() || record.leaderName || null
      return { ...op, record: { ...record, leaderId: null, leaderName } }
    })
  )
}

/** A rejection is a transient failure for the browser to retry. Other replies that need a
 * decision stay queued for the foreground, which can show conflicts and refusals. */
export async function sendBackgroundBatch(
  db: IDBDatabase,
  delivery: Delivery,
  send: typeof fetch,
  stats = new BackgroundStats()
) {
  const { spaceId, teamId, account } = delivery
  const store = new SpaceDataStore(
    { db, spaceId, teamId: teamId ?? undefined },
    { writeKinds: ['setlist'] }
  )
  const state = await store.state()
  if (!state.enabled || !state.complete || state.probing) return stats.skip('initial_sync')
  const path = teamId ? `/api/v2/teams/${encodeURIComponent(teamId)}` : '/api/v2/account/setlists'
  await pushSpaceBatch(
    {
      pending: async () => {
        const entries = (await store.pending()).filter(entry => !entry.refusal).slice(0, 100)
        const eligible = await Promise.all(entries.map(entry => ready(db, entry)))
        if (!entries.length) stats.skip('empty')
        else if (eligible.includes(false)) stats.skip('dependency')
        return entries.filter((_, i) => eligible[i])
      },
      markSent: entries => store.markSent(entries),
      settle: async (entry, result) => {
        if (
          result.status === 'ok' ||
          (entry.change.op === 'delete' && result.status === 'missing')
        ) {
          const settled = await store.settle(entry, result)
          stats.accepted++
          return settled
        }
        if (result.status === 'conflict') stats.conflicts++
        else stats.refused++
        return { conflict: false }
      },
    },
    {
      async write(ops) {
        stats.sent = ops.length
        const response = await send(`${path}/background-batch`, {
          method: 'POST',
          credentials: 'same-origin',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            'X-Chordless-Account': account,
            [DATA_VERSION_HEADER]: String(DATA_VERSION),
          },
          body: JSON.stringify({ ops: await wireChanges(db, ops, Boolean(teamId)) }),
          signal: AbortSignal.timeout(15000),
        })
        stats.status = response.status
        if (response.status >= 500 || response.status === 429 || response.status === 408)
          throw new Error('Background upload unavailable')
        if (!response.ok) {
          stats.skip('http')
          return null
        }
        const { results } = await answerOf('POST /api/v2/teams/{teamId}/background-batch', response)
        if (
          !Array.isArray(results) ||
          results.some(
            (r, i) =>
              r.status === 'ok' &&
              (!Number.isSafeInteger(r.version) || r.version < (ops[i]?.op === 'put' ? 1 : 0))
          )
        )
          throw new Error('Invalid background upload response')
        return results
      },
    }
  )
}

/** Recheck the sign-in and space under the same locks as foreground sync and sign-out. */
export async function deliverSetlists(
  delivery: Delivery,
  send: typeof fetch,
  open: Open,
  mode: 'upload' | 'refresh' = 'upload',
  stats = new BackgroundStats()
) {
  const { spaceId, account, authUpdatedAt } = delivery
  await navigator.locks.request(`chordless-space-data-${spaceId}`, () =>
    // Sign-in can itself start a foreground sync. Never wait on it while holding the space lock.
    navigator.locks.request(
      'chordless-session',
      { mode: 'shared', ifAvailable: true },
      async lock => {
        if (!lock) return stats.skip('session_busy')
        const auth = await readExisting(open, 'auth', 'auth-blob', 'current')
        if (auth?.updated_at !== authUpdatedAt) return stats.skip('sign_in_changed')
        const space: Space | undefined = await readExisting(open, 'spaces', 'spaces', spaceId)
        const current = space && deliveryFor(space, account, authUpdatedAt, mode)
        if (
          !current ||
          current.teamId !== delivery.teamId ||
          current.libraryId !== delivery.libraryId
        )
          return stats.skip('space_changed')
        const db = await existing(open, libraryName(current), DB_VERSION)
        if (!db) return stats.skip('library_missing')
        try {
          if (mode === 'refresh') await refreshUpcoming(db, current, send, undefined, stats)
          else await sendBackgroundBatch(db, current, send, stats)
        } finally {
          db.close()
        }
      }
    )
  )
}
