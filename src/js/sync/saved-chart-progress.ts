import { getBlob } from '../account/auth-db.ts'
import { spacePlaces } from '../library/library-spaces.ts'
import { DB_VERSION } from '../release-versions.ts'
import { databaseNameOf } from '../spaces/library-scope.ts'
import { listSpaces } from '../spaces/space.ts'
import { requestResult } from '../utils/idb.ts'
import { progressChannel, progressLock } from './chart-progress.ts'
import { existing } from './existing-library.ts'
import { type SpaceDataState, stateKey } from './space-data-store.ts'

export interface SavedProgress {
  spaceIds: string[]
  name: string
  done: number
  total: number
  status: 'running' | 'paused' | 'queued'
}

async function readSaved() {
  const result: SavedProgress[] = []
  const auth = await getBlob()
  if (!auth) return result
  const spaces = (await listSpaces()).filter(s => s.server || (s.team?.churchId && s.team.followed))
  const libraries = new Map<string, { spaceIds: string[]; name: string }>()
  for (const [id, place] of spacePlaces(spaces)) {
    const key = await databaseNameOf(id)
    const group = libraries.get(key) ?? { spaceIds: [], name: place.label }
    group.spaceIds.push(id)
    libraries.set(key, group)
  }
  for (const [key, { spaceIds, name }] of libraries) {
    const db = await existing(name => indexedDB.open(name), key, DB_VERSION)
    if (!db) continue
    try {
      const state = await requestResult<SpaceDataState | undefined>(
        db.transaction('space_data').objectStore('space_data').get(stateKey())
      )
      const item = state?.chartProgress
      if (!item || item.authUpdatedAt !== auth.updated_at) continue
      const { runId, done, total } = item
      if (!Number.isSafeInteger(done) || !Number.isSafeInteger(total) || done < 0 || done >= total)
        continue
      const held =
        runId &&
        (await navigator.locks.query()).held?.some(lock => lock.name === progressLock(runId))
      result.push({
        spaceIds,
        name,
        done,
        total,
        status: runId === null ? 'queued' : held ? 'running' : 'paused',
      })
    } finally {
      db.close()
    }
  }
  return result
}

// All cards on the page share one read. Coalesce bursts of commits and check for a
// terminated worker even when it never sent a final message.
type Listener = (items: SavedProgress[]) => void
const listeners = new Set<Listener>()
let observer: ReturnType<typeof observe> | undefined
function observe() {
  const channel = new BroadcastChannel(progressChannel)
  let timer: number
  let stopped = false
  let pending = false
  let reading = false
  function schedule() {
    if (pending) return
    pending = true
    clearTimeout(timer)
    if (!reading) timer = window.setTimeout(refresh, 250)
  }
  async function refresh() {
    pending = false
    reading = true
    const items = await readSaved().catch(() => [])
    reading = false
    if (stopped) return
    for (const listener of listeners) listener(items)
    if (pending || items.some(item => item.status === 'running'))
      timer = window.setTimeout(refresh, pending ? 250 : 1500)
  }
  channel.onmessage = schedule
  window.addEventListener('pageshow', schedule)
  document.addEventListener('visibilitychange', schedule)
  void refresh()
  return {
    schedule,
    stop: () => {
      stopped = true
      clearTimeout(timer)
      channel.close()
      window.removeEventListener('pageshow', schedule)
      document.removeEventListener('visibilitychange', schedule)
    },
  }
}

export function watchSaved(listener: Listener) {
  listeners.add(listener)
  if (!observer) observer = observe()
  else observer.schedule()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      observer?.stop()
      observer = undefined
    }
  }
}
