import type { SongRecord } from '../data-types.ts'
import { requestResult, transactionDone } from '../utils/idb.ts'
import { emptyState, type SpaceDataState, stateKey } from './space-data-store.ts'
import type { SpaceSong } from './space-data-types.ts'

/** Counts for the last manifest, shared by every team using this library. */
export interface ChartProgress {
  done: number
  total: number
  authUpdatedAt: string
  /** Null between batches. A run ID with no lock means the downloader stopped. */
  runId: string | null
}

export const progressChannel = 'chordless-chart-progress'
export const progressLock = (id: string) => `chordless-chart-progress-${id}`
const active = new WeakMap<IDBDatabase, { runId: string; waiting: Set<string> }>()

// No space name, sign-in or song information is sent. Readers consult the committed row.
function changed() {
  const channel = new BroadcastChannel(progressChannel)
  channel.postMessage(null)
  channel.close()
}

/** A library reset clears its count in the same transaction as the songs. */
export async function setChartProgress(
  tx: IDBTransaction,
  progress?: ChartProgress,
  expectedRun?: string
) {
  const store = tx.objectStore('space_data')
  const state: SpaceDataState = (await requestResult(store.get(stateKey()))) ?? emptyState()
  if (expectedRun && state.chartProgress?.runId !== expectedRun) return
  if (!progress && !state.chartProgress) return
  if (progress) state.chartProgress = progress
  else delete state.chartProgress
  store.put(state)
  tx.addEventListener('complete', changed, { once: true })
}

async function change(db: IDBDatabase, progress?: ChartProgress, expectedRun?: string) {
  const tx = db.transaction('space_data', 'readwrite')
  await setChartProgress(tx, progress, expectedRun)
  await transactionDone(tx)
}

/** Included in the same transaction as the verified chart and its optional score. */
export async function chartSaved(tx: IDBTransaction, id: string) {
  const run = active.get(tx.db)
  if (!run?.waiting.has(id)) return
  const store = tx.objectStore('space_data')
  const state = await requestResult<SpaceDataState | undefined>(store.get(stateKey()))
  if (state?.chartProgress?.runId !== run.runId) return
  if (++state.chartProgress.done === state.chartProgress.total) delete state.chartProgress
  store.put(state)
  tx.addEventListener(
    'complete',
    () => {
      run.waiting.delete(id)
      changed()
    },
    { once: true }
  )
}

/** Run under the library sync lock. Recount from hashes after every new manifest, including
 * after a crash. The extra lock identifies this particular run even if another takes over. */
export async function trackDownloads(
  db: IDBDatabase,
  authUpdatedAt: string,
  remote: Iterable<SpaceSong>,
  local: ReadonlyMap<string, SongRecord>,
  work: () => Promise<boolean>,
  batchSize?: number
) {
  const waiting = new Set<string>()
  let total = 0
  for (const row of remote) {
    if (row.deletedAt || !row.contentHash) continue
    total++
    if (local.get(row.songUuid)?.libraryHash !== row.contentHash) waiting.add(row.songUuid)
  }
  if (!waiting.size) {
    await change(db)
    return work()
  }
  const runId = crypto.randomUUID()
  const done = total - waiting.size
  await navigator.locks
    .request(progressLock(runId), async () => {
      await change(db, { done, total, authUpdatedAt, runId })
      active.set(db, { runId, waiting })
      try {
        const finished = await work()
        // A completed foreground reconciliation may also resolve changes by upload.
        if (waiting.size && finished) await change(db, undefined, runId)
        else if (
          waiting.size &&
          batchSize !== undefined &&
          total - waiting.size === done + batchSize
        )
          await change(db, { done: total - waiting.size, total, authUpdatedAt, runId: null }, runId)
      } finally {
        active.delete(db)
      }
    })
    .finally(changed)
}
